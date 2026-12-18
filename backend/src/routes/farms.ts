import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, badRequest, forbidden } from '../errors.js';
import { assertFarm, isOwnerLevel, orgId, visibleFarmIds } from '../access.js';
import { audit } from '../audit.js';
import { checkAssignee } from './tasks.js';
import { createOnce } from '../util.js';

export const farmsRouter = Router();
const farmBody = z.object({ name: z.string().min(1), location: z.string().nullable().optional(), latitude: z.number().nullable().optional(), longitude: z.number().nullable().optional(), notes: z.string().nullable().optional() });
const ownerOnly = (u: Parameters<typeof isOwnerLevel>[0]) => { if (!isOwnerLevel(u)) throw forbidden('Only the owner can change farms'); };

farmsRouter.get('/', h(async (req, res) => {
  const ids = await visibleFarmIds(req.user);
  const farms = await prisma.farm.findMany({
    where: { organizationId: orgId(req.user), ...(ids ? { id: { in: ids } } : {}), ...(req.query.includeArchived ? {} : { archivedAt: null }) },
    include: { _count: { select: { access: true, animals: { where: { status: 'ALIVE', archivedAt: null } } } } },
    orderBy: { name: 'asc' },
  });
  res.json(farms.map(({ _count, ...f }) => ({ ...f, workerCount: _count.access, animalCount: _count.animals })));
}));

const OPEN_JOBS = ['ASSIGNED', 'STARTED', 'PAUSED', 'REJECTED', 'SUBMITTED_FOR_APPROVAL'] as const;
/**
 * Everything in use that has no farm yet, for the owner to sort out. Left out: deaths, which follow their animal,
 * births whose mother (or father, if no mother) is listed herself, and the daily copies of a repeating job that is listed.
 */
farmsRouter.get('/unassigned', h(async (req, res) => {
  if (!isOwnerLevel(req.user)) return res.json([]);
  const none = { organizationId: orgId(req.user), farmId: null }, species = { archivedAt: null }, type = { select: { id: true, name: true } } as const, parent = { select: { farmId: true, status: true, archivedAt: true } } as const;
  const [animals, batches, litters, fields, tasks, people] = await Promise.all([
    prisma.animal.findMany({ where: { ...none, species, archivedAt: null, status: 'ALIVE' }, include: { species: type }, orderBy: { tag: 'asc' }, take: 500 }),
    prisma.batch.findMany({ where: { ...none, species, closedAt: null }, include: { species: type }, take: 500 }),
    prisma.litter.findMany({ where: { ...none, species }, include: { species: type, mother: parent, father: parent }, take: 500 }),
    prisma.field.findMany({ where: { ...none, archivedAt: null }, take: 500 }),
    prisma.task.findMany({ where: { ...none, parentId: null, OR: [{ repeat: { not: null }, status: { not: 'CANCELLED' } }, { repeat: null, templateId: null, status: { in: [...OPEN_JOBS] } }] }, take: 500 }),
    prisma.user.findMany({ where: { organizationId: orgId(req.user), archivedAt: null, role: { in: ['MANAGER', 'FARM_HAND'] }, farmAccess: { none: { farm: { archivedAt: null } } } }, take: 500 }),
  ]);
  res.json([
    ...animals.map((a) => ({ kind: 'animal', id: a.id, name: [a.tag, a.name].filter(Boolean).join(' · '), type: a.species.name })),
    ...batches.map((b) => ({ kind: 'batch', id: b.id, name: b.name, type: b.species.name })),
    ...litters.filter((l) => { const p = l.mother ?? l.father; return !p || p.farmId || p.status !== 'ALIVE' || p.archivedAt; }).map((l) => ({ kind: 'litter', id: l.id, name: `Birth on ${l.bornOn.toISOString().slice(0, 10)}`, type: l.species.name })),
    ...fields.map((f) => ({ kind: 'field', id: f.id, name: f.name })),
    ...tasks.map((t) => ({ kind: 'task', id: t.id, name: t.title })),
    ...people.map((p) => ({ kind: 'person', id: p.id, name: p.name })),
  ]);
}));

farmsRouter.get('/:id', h(async (req, res) => { res.json(await assertFarm(req.user, req.params.id)); }));

farmsRouter.post('/', h(async (req, res) => {
  ownerOnly(req.user);
  const b = farmBody.extend({ clientId: z.string().optional() }).parse(req.body);
  if (b.clientId) { const dup = await prisma.farm.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(req.user)) return res.status(200).json(dup); }
  const farm = await createOnce(orgId(req.user), b.clientId, () => prisma.farm.create({ data: { ...b, organizationId: orgId(req.user) } }), () => prisma.farm.findUnique({ where: { clientId: b.clientId } }));
  await audit(req.user, 'farm.create', 'Farm', farm.id);
  res.status(201).json(farm);
}));

farmsRouter.patch('/:id', h(async (req, res) => {
  ownerOnly(req.user);
  await assertFarm(req.user, req.params.id);
  const farm = await prisma.farm.update({ where: { id: req.params.id }, data: farmBody.partial().parse(req.body) });
  await audit(req.user, 'farm.update', 'Farm', farm.id, req.body);
  res.json(farm);
}));

// Gives this farm records that have none. What belongs with them comes too: an animal's births, young and deaths, and a job's copies.
farmsRouter.post('/:id/assign', h(async (req, res) => {
  ownerOnly(req.user);
  const farm = await assertFarm(req.user, req.params.id);
  if (farm.archivedAt) throw badRequest('That farm has been removed');
  const { items } = z.object({ items: z.array(z.object({ kind: z.enum(['animal', 'batch', 'litter', 'field', 'task', 'person']), id: z.string() })).min(1).max(500) }).parse(req.body);
  const of = (kind: string) => items.filter((x) => x.kind === kind).map((x) => x.id);
  const none = { organizationId: orgId(req.user), farmId: null }, data = { farmId: farm.id }, ids = (l: { id: string }[]) => l.map((x) => x.id);
  const people = ids(await prisma.user.findMany({ where: { id: { in: of('person') }, organizationId: orgId(req.user), archivedAt: null, role: { in: ['MANAGER', 'FARM_HAND'] } }, select: { id: true } }));
  const tasks = await prisma.task.findMany({ where: { ...none, id: { in: of('task') } } });
  for (const t of tasks) if (t.assigneeId && !people.includes(t.assigneeId)) await checkAssignee(req.user, farm.id, t.assigneeId);
  await prisma.$transaction(async (tx) => {
    const animals = new Set(ids(await tx.animal.findMany({ where: { ...none, id: { in: of('animal') } }, select: { id: true } })));
    const litters = new Set(ids(await tx.litter.findMany({ where: { ...none, id: { in: of('litter') } }, select: { id: true } })));
    for (let size = -1; size !== animals.size + litters.size;) {
      size = animals.size + litters.size;
      const a = [...animals];
      ids(await tx.litter.findMany({ where: { ...none, OR: [{ motherId: { in: a } }, { motherId: null, fatherId: { in: a } }] }, select: { id: true } })).forEach((x) => litters.add(x));
      ids(await tx.animal.findMany({ where: { ...none, litterId: { in: [...litters] } }, select: { id: true } })).forEach((x) => animals.add(x));
    }
    const a = [...animals], l = [...litters], b = of('batch'), t = ids(tasks);
    await tx.animal.updateMany({ where: { ...none, id: { in: a } }, data });
    await tx.litter.updateMany({ where: { ...none, id: { in: l } }, data });
    await tx.batch.updateMany({ where: { ...none, id: { in: b } }, data });
    await tx.deathRecord.updateMany({ where: { ...none, OR: [{ animalId: { in: a } }, { litterId: { in: l } }, { batchId: { in: b } }] }, data });
    await tx.field.updateMany({ where: { ...none, id: { in: of('field') } }, data });
    await tx.task.updateMany({ where: { ...none, OR: [{ id: { in: t } }, { templateId: { in: t } }, { parentId: { in: t } }] }, data });
    await tx.farmAccess.createMany({ data: people.map((userId) => ({ userId, farmId: farm.id })), skipDuplicates: true });
  });
  await audit(req.user, 'farm.assign', 'Farm', farm.id, { items });
  res.json({ ok: true });
}));

// Archive instead of delete: the farm leaves daily screens but its history stays.
for (const [path, archivedAt] of [['archive', () => new Date()], ['restore', () => null]] as const) {
  farmsRouter.post(`/:id/${path}`, h(async (req, res) => {
    ownerOnly(req.user);
    await assertFarm(req.user, req.params.id);
    const farm = await prisma.farm.update({ where: { id: req.params.id }, data: { archivedAt: archivedAt() } });
    await audit(req.user, `farm.${path}`, 'Farm', farm.id);
    res.json(farm);
  }));
}
