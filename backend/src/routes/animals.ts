import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { h, forbidden, badRequest, notFound } from '../errors.js';
import { assertFarmOrNone, assertRecordFarm, farmScope, isOwnerLevel, orgId } from '../access.js';
import type { AuthUser } from '../auth.js';
import { audit } from '../audit.js';
import { createOnce, dateOnly, optionalId, qInt, qStr } from '../util.js';

export const animalsRouter = Router();

const canEdit = (u: AuthUser) => isOwnerLevel(u) || u.role === 'MANAGER' || u.canEditAnimals;
const body = z.object({
  farmId: z.string().nullable().optional(), speciesId: z.string(), tag: z.string().min(1), name: z.string().nullable().optional(),
  sex: z.enum(['FEMALE', 'MALE', 'UNKNOWN']).default('UNKNOWN'), breed: z.string().nullable().optional(),
  birthDate: dateOnly.nullable().optional(), motherId: optionalId, fatherId: optionalId, notes: z.string().nullable().optional(),
  clientId: z.string().optional(),
});

/** Checks the parents belong to the same organisation and species, and have a sex that fits. */
export async function checkParents(u: AuthUser, speciesId: string, motherId?: string | null, fatherId?: string | null, selfId?: string) {
  for (const [id, sex, label] of [[motherId, 'MALE', 'Mother'], [fatherId, 'FEMALE', 'Father']] as const) {
    if (!id) continue;
    if (id === selfId) throw badRequest(`${label} cannot be the same animal`);
    const p = await prisma.animal.findFirst({ where: { id, organizationId: orgId(u) } });
    if (!p) throw badRequest(`${label} not found`);
    if (p.speciesId !== speciesId) throw badRequest(`${label} must be the same type of animal`);
    if (p.sex === sex) throw badRequest(`${label} has the wrong sex`);
  }
}

async function loadAnimal(u: AuthUser, id: string) {
  const a = await prisma.animal.findUnique({ where: { id } });
  await assertRecordFarm(u, a, 'Animal');
  return a!;
}

const brief = { select: { id: true, tag: true, name: true, sex: true, status: true, birthDate: true, farmId: true } } as const;

animalsRouter.get('/', h(async (req, res) => {
  const search = qStr(req.query.search);
  const where: Prisma.AnimalWhereInput = {
    ...(await farmScope(req.user, qStr(req.query.farmId))),
    ...(qStr(req.query.speciesId) ? { speciesId: qStr(req.query.speciesId) } : {}),
    ...(qStr(req.query.status) ? { status: qStr(req.query.status) as Prisma.EnumAnimalStatusFilter['equals'] } : {}),
    ...(qStr(req.query.sex) ? { sex: qStr(req.query.sex) as 'FEMALE' } : {}),
    ...(search ? { OR: [{ tag: { contains: search } }, { name: { contains: search } }] } : {}),
    ...(req.query.includeArchived ? {} : { archivedAt: null }),
  };
  const take = qInt(req.query.limit, 200, 1, 500);
  const skip = qInt(req.query.offset, 0, 0, 1_000_000);
  const [items, total] = await Promise.all([
    prisma.animal.findMany({ where, take, skip, orderBy: [{ tag: 'asc' }], include: { mother: brief, father: brief, species: { select: { id: true, name: true } }, farm: { select: { id: true, name: true } } } }),
    prisma.animal.count({ where }),
  ]);
  res.json({ items, total });
}));

// One animal with its family: parents, grandparents, offspring, litters it parented, and death records.
animalsRouter.get('/:id', h(async (req, res) => {
  await loadAnimal(req.user, req.params.id);
  const a = await prisma.animal.findUniqueOrThrow({
    where: { id: req.params.id },
    include: {
      species: true, farm: { select: { id: true, name: true } },
      mother: { include: { mother: brief, father: brief } }, father: { include: { mother: brief, father: brief } },
      childrenAsMother: brief, childrenAsFather: brief, deaths: true,
      littersAsMother: { include: { father: brief, deaths: true, _count: { select: { offspring: true } } }, orderBy: { bornOn: 'desc' } },
      littersAsFather: { include: { mother: brief, deaths: true, _count: { select: { offspring: true } } }, orderBy: { bornOn: 'desc' } },
    },
  });
  const litters = [...a.littersAsMother, ...a.littersAsFather];
  const born = litters.reduce((n, l) => n + l.bornAlive, 0);
  const died = litters.reduce((n, l) => n + l.deaths.reduce((m, d) => m + d.count, 0), 0);
  const { childrenAsMother, childrenAsFather, ...rest } = a;
  res.json({ ...rest, offspring: [...childrenAsMother, ...childrenAsFather], offspringSummary: { litters: litters.length, bornAlive: born, died, deathRate: born ? died / born : null } });
}));

animalsRouter.post('/', h(async (req, res) => {
  if (!canEdit(req.user)) throw forbidden('You cannot add animals');
  const b = body.parse(req.body);
  if (b.clientId) { const dup = await prisma.animal.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(req.user)) return res.status(200).json(dup); }
  await assertFarmOrNone(req.user, b.farmId);
  const sp = await prisma.species.findFirst({ where: { id: b.speciesId, organizationId: orgId(req.user) } });
  if (!sp) throw badRequest('Unknown animal type');
  await checkParents(req.user, b.speciesId, b.motherId, b.fatherId);
  const a = await createOnce(orgId(req.user), b.clientId, () => prisma.animal.create({ data: { ...b, organizationId: orgId(req.user) } }), () => prisma.animal.findUnique({ where: { clientId: b.clientId } }));
  await audit(req.user, 'animal.create', 'Animal', a.id);
  res.status(201).json(a);
}));

animalsRouter.patch('/:id', h(async (req, res) => {
  if (!canEdit(req.user)) throw forbidden('You cannot change animals');
  const cur = await loadAnimal(req.user, req.params.id);
  const b = body.omit({ speciesId: true, clientId: true }).partial().extend({ status: z.enum(['ALIVE', 'SOLD', 'TRANSFERRED']).optional() }).parse(req.body);
  if (b.farmId !== undefined) await assertFarmOrNone(req.user, b.farmId);
  await checkParents(req.user, cur.speciesId, b.motherId, b.fatherId, cur.id);
  const a = await prisma.animal.update({ where: { id: cur.id }, data: b });
  await audit(req.user, 'animal.update', 'Animal', a.id, { before: cur, changes: b });
  res.json(a);
}));

animalsRouter.post('/:id/archive', h(async (req, res) => {
  if (!canEdit(req.user)) throw forbidden('You cannot remove animals');
  const cur = await loadAnimal(req.user, req.params.id);
  await audit(req.user, 'animal.archive', 'Animal', cur.id);
  res.json(await prisma.animal.update({ where: { id: cur.id }, data: { archivedAt: new Date() } }));
}));

