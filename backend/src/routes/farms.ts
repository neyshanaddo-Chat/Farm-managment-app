import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, forbidden } from '../errors.js';
import { assertFarm, isOwnerLevel, orgId, visibleFarmIds } from '../access.js';
import { audit } from '../audit.js';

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

farmsRouter.get('/:id', h(async (req, res) => { res.json(await assertFarm(req.user, req.params.id)); }));

farmsRouter.post('/', h(async (req, res) => {
  ownerOnly(req.user);
  const b = farmBody.extend({ clientId: z.string().optional() }).parse(req.body);
  if (b.clientId) { const dup = await prisma.farm.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(req.user)) return res.status(200).json(dup); }
  const farm = await prisma.farm.create({ data: { ...b, organizationId: orgId(req.user) } });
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
