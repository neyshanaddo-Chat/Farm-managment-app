import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, forbidden, badRequest } from '../errors.js';
import { assertFarmOrNone, assertRecordFarm, farmScope, isOwnerLevel, orgId } from '../access.js';
import { createOnce, dateOnly, qStr } from '../util.js';

export const batchesRouter = Router();

batchesRouter.get('/', h(async (req, res) => {
  const batches = await prisma.batch.findMany({
    where: { ...(await farmScope(req.user, qStr(req.query.farmId))), ...(qStr(req.query.speciesId) ? { speciesId: qStr(req.query.speciesId) } : {}), ...(req.query.includeClosed ? {} : { closedAt: null }) },
    include: { deaths: { select: { count: true } } }, orderBy: { arrivedOn: 'desc' },
  });
  res.json(batches.map(({ deaths, ...b }) => { const died = deaths.reduce((n, d) => n + d.count, 0); return { ...b, died, current: b.startCount - died }; }));
}));

batchesRouter.post('/', h(async (req, res) => {
  const u = req.user;
  if (!(isOwnerLevel(u) || u.role === 'MANAGER' || u.canEditAnimals)) throw forbidden('You cannot add batches');
  const b = z.object({ farmId: z.string().nullable().optional(), speciesId: z.string(), name: z.string().min(1), startCount: z.number().int().min(1), arrivedOn: dateOnly, notes: z.string().optional(), clientId: z.string().optional() }).parse(req.body);
  if (b.clientId) { const dup = await prisma.batch.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(u)) return res.json(dup); }
  await assertFarmOrNone(u, b.farmId);
  if (!(await prisma.species.findFirst({ where: { id: b.speciesId, organizationId: orgId(u) } }))) throw badRequest('Unknown animal type');
  res.status(201).json(await createOnce(orgId(u), b.clientId, () => prisma.batch.create({ data: { ...b, organizationId: orgId(u) } }), () => prisma.batch.findUnique({ where: { clientId: b.clientId } })));
}));

batchesRouter.post('/:id/close', h(async (req, res) => {
  const u = req.user;
  if (!(isOwnerLevel(u) || u.role === 'MANAGER')) throw forbidden('You cannot close batches');
  const bt = await prisma.batch.findUnique({ where: { id: req.params.id } });
  await assertRecordFarm(u, bt, 'Batch');
  res.json(await prisma.batch.update({ where: { id: bt!.id }, data: { closedAt: new Date() } }));
}));
