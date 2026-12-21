import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, forbidden, notFound, badRequest } from '../errors.js';
import { assertFarmOrNone, assertRecordFarm, farmScope, isOwnerLevel, orgId } from '../access.js';
import type { AuthUser } from '../auth.js';
import { audit } from '../audit.js';
import { createOnce, dateOnly, qStr } from '../util.js';

export const cropsRouter = Router();
const manager = (u: AuthUser) => { if (!(isOwnerLevel(u) || u.role === 'MANAGER')) throw forbidden('Only owners and managers can change crops'); };

// Crop types (organisation-wide)
cropsRouter.get('/types', h(async (req, res) => {
  res.json(await prisma.cropType.findMany({ where: { organizationId: orgId(req.user), ...(req.query.includeArchived ? {} : { archivedAt: null }) }, orderBy: { name: 'asc' } }));
}));
cropsRouter.post('/types', h(async (req, res) => {
  if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can add crop types');
  const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
  res.status(201).json(await prisma.cropType.create({ data: { name, organizationId: orgId(req.user) } }));
}));
for (const [path, data] of [['', null], ['/archive', () => ({ archivedAt: new Date() })], ['/restore', () => ({ archivedAt: null })]] as const) {
  const handler = h(async (req, res) => {
    if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can change crop types');
    const t = await prisma.cropType.findFirst({ where: { id: req.params.id, organizationId: orgId(req.user) } });
    if (!t) throw notFound('Crop type not found');
    const upd = data ? data() : z.object({ name: z.string().min(1) }).parse(req.body);
    await audit(req.user, `cropType.update${path}`, 'CropType', t.id);
    res.json(await prisma.cropType.update({ where: { id: t.id }, data: upd }));
  });
  if (path) cropsRouter.post(`/types/:id${path}`, handler); else cropsRouter.patch('/types/:id', handler);
}

// Fields (belong to a farm)
const fieldBody = z.object({ farmId: z.string().nullable().optional(), name: z.string().min(1), sizeHectares: z.number().positive().nullable().optional(), soil: z.string().nullable().optional() });
cropsRouter.get('/fields', h(async (req, res) => {
  res.json(await prisma.field.findMany({
    where: { ...(await farmScope(req.user, qStr(req.query.farmId))), ...(req.query.includeArchived ? {} : { archivedAt: null }) },
    include: { plantings: { where: { harvestedOn: null }, include: { cropType: true } } }, orderBy: { name: 'asc' },
  }));
}));
cropsRouter.post('/fields', h(async (req, res) => {
  manager(req.user);
  const b = fieldBody.extend({ clientId: z.string().optional() }).parse(req.body);
  if (b.clientId) { const dup = await prisma.field.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(req.user)) return res.status(200).json(dup); }
  await assertFarmOrNone(req.user, b.farmId);
  res.status(201).json(await createOnce(orgId(req.user), b.clientId, () => prisma.field.create({ data: { ...b, organizationId: orgId(req.user) } }), () => prisma.field.findUnique({ where: { clientId: b.clientId } })));
}));
cropsRouter.patch('/fields/:id', h(async (req, res) => {
  manager(req.user);
  const f = await prisma.field.findUnique({ where: { id: req.params.id } });
  await assertRecordFarm(req.user, f, 'Field');
  const b = fieldBody.omit({ farmId: true }).partial().extend({ archived: z.boolean().optional() }).parse(req.body);
  const { archived, ...rest } = b;
  res.json(await prisma.field.update({ where: { id: f!.id }, data: { ...rest, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) } }));
}));

// Plantings: what is growing in a field, and its harvest
const plantingBody = z.object({
  fieldId: z.string(), cropTypeId: z.string(), plantedOn: dateOnly, expectedHarvest: dateOnly.nullable().optional(),
  harvestedOn: dateOnly.nullable().optional(), harvestQuantity: z.number().nonnegative().nullable().optional(), harvestUnit: z.string().nullable().optional(),
  notes: z.string().nullable().optional(), clientId: z.string().optional(),
});
cropsRouter.get('/plantings', h(async (req, res) => {
  const scope = await farmScope(req.user, qStr(req.query.farmId));
  const { organizationId, ...farmFilter } = scope;
  res.json(await prisma.planting.findMany({
    where: { organizationId, field: farmFilter, ...(qStr(req.query.fieldId) ? { fieldId: qStr(req.query.fieldId) } : {}), ...(qStr(req.query.cropTypeId) ? { cropTypeId: qStr(req.query.cropTypeId) } : {}), ...(req.query.active ? { harvestedOn: null } : {}) },
    include: { cropType: true, field: { select: { id: true, name: true, farmId: true } } }, orderBy: { plantedOn: 'desc' },
  }));
}));
cropsRouter.post('/plantings', h(async (req, res) => {
  manager(req.user);
  const b = plantingBody.parse(req.body);
  if (b.clientId) { const dup = await prisma.planting.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(req.user)) return res.json(dup); }
  const f = await prisma.field.findUnique({ where: { id: b.fieldId } });
  await assertRecordFarm(req.user, f, 'Field');
  if (!(await prisma.cropType.findFirst({ where: { id: b.cropTypeId, organizationId: orgId(req.user) } }))) throw badRequest('Unknown crop type');
  res.status(201).json(await createOnce(orgId(req.user), b.clientId, () => prisma.planting.create({ data: { ...b, organizationId: orgId(req.user) } }), () => prisma.planting.findUnique({ where: { clientId: b.clientId } })));
}));
cropsRouter.patch('/plantings/:id', h(async (req, res) => {
  manager(req.user);
  const p = await prisma.planting.findUnique({ where: { id: req.params.id }, include: { field: true } });
  if (!p) throw notFound('Planting not found');
  await assertRecordFarm(req.user, { organizationId: p.organizationId, farmId: p.field.farmId }, 'Planting');
  res.json(await prisma.planting.update({ where: { id: p.id }, data: plantingBody.omit({ fieldId: true, cropTypeId: true, clientId: true }).partial().parse(req.body) }));
}));
