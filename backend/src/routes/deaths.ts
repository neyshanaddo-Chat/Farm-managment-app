import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { h, forbidden, badRequest } from '../errors.js';
import { assertRecordFarm, farmScope, isOwnerLevel, orgId } from '../access.js';
import { audit } from '../audit.js';
import { dateOnly, qDate, qInt, qStr } from '../util.js';

export const deathsRouter = Router();

deathsRouter.get('/', h(async (req, res) => {
  const from = qDate(req.query.from, 'from'), to = qDate(req.query.to, 'to');
  const where: Prisma.DeathRecordWhereInput = {
    ...(await farmScope(req.user, qStr(req.query.farmId))),
    ...(qStr(req.query.speciesId) ? { speciesId: qStr(req.query.speciesId) } : {}),
    ...(qStr(req.query.litterId) ? { litterId: qStr(req.query.litterId) } : {}),
    ...(from || to ? { diedOn: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };
  res.json(await prisma.deathRecord.findMany({
    where, orderBy: { diedOn: 'desc' }, take: qInt(req.query.limit, 100, 1, 500),
    include: { animal: { select: { id: true, tag: true, name: true } }, litter: { select: { id: true, bornOn: true, motherId: true, fatherId: true } }, batch: { select: { id: true, name: true } } },
  }));
}));

// Record a death of one tagged animal (animalId), of untagged young from a birth (litterId + count), or from a batch (batchId + count).
deathsRouter.post('/', h(async (req, res) => {
  const u = req.user;
  if (!(isOwnerLevel(u) || u.role === 'MANAGER' || u.canRecordDeaths)) throw forbidden('You cannot record deaths');
  const b = z.object({
    animalId: z.string().optional(), litterId: z.string().optional(), batchId: z.string().optional(),
    count: z.number().int().min(1).max(10000).default(1), diedOn: dateOnly, cause: z.string().max(200).optional(), notes: z.string().optional(), clientId: z.string().optional(),
  }).refine((x) => [x.animalId, x.batchId].filter(Boolean).length <= 1 && (x.animalId || x.litterId || x.batchId), 'Give animalId, litterId or batchId').parse(req.body);
  if (b.clientId) { const dup = await prisma.deathRecord.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(u)) return res.status(200).json(dup); }

  let farmId: string | null, speciesId: string, litterId = b.litterId ?? null, count = b.count;
  if (b.animalId) {
    const a = await prisma.animal.findUnique({ where: { id: b.animalId } });
    await assertRecordFarm(u, a, 'Animal');
    if (a!.status === 'DEAD') throw badRequest('That animal is already recorded as dead');
    farmId = a!.farmId; speciesId = a!.speciesId; litterId = a!.litterId; count = 1;
  } else if (b.batchId) {
    const bt = await prisma.batch.findUnique({ where: { id: b.batchId }, include: { deaths: true } });
    await assertRecordFarm(u, bt, 'Batch');
    const left = bt!.startCount - bt!.deaths.reduce((n, d) => n + d.count, 0);
    if (count > left) throw badRequest(`Only ${left} left in that batch`);
    farmId = bt!.farmId; speciesId = bt!.speciesId;
  } else {
    const l = await prisma.litter.findUnique({ where: { id: litterId! }, include: { deaths: true } });
    await assertRecordFarm(u, l, 'Birth record');
    const left = l!.bornAlive - l!.deaths.reduce((n, d) => n + d.count, 0);
    if (count > left) throw badRequest(`Only ${left} still alive from that birth`);
    farmId = l!.farmId; speciesId = l!.speciesId;
  }
  // The record it came from was checked above, so the death simply follows it, farm or no farm.
  // The checks are made again inside the transaction, with the parent row locked, so two phones syncing at the
  // same moment cannot both record the same animal's death or take a batch below zero.
  let rec;
  try {
    rec = await prisma.$transaction(async (tx) => {
      if (b.animalId) {
        const marked = await tx.animal.updateMany({ where: { id: b.animalId, status: { not: 'DEAD' } }, data: { status: 'DEAD' } });
        if (!marked.count) throw badRequest('That animal is already recorded as dead');
      } else {
        if (b.batchId) await tx.$queryRaw`SELECT id FROM Batch WHERE id = ${b.batchId} FOR UPDATE`;
        else await tx.$queryRaw`SELECT id FROM Litter WHERE id = ${litterId} FOR UPDATE`;
        const start = b.batchId ? (await tx.batch.findUniqueOrThrow({ where: { id: b.batchId } })).startCount : (await tx.litter.findUniqueOrThrow({ where: { id: litterId! } })).bornAlive;
        const died = (await tx.deathRecord.aggregate({ where: b.batchId ? { batchId: b.batchId } : { litterId: litterId! }, _sum: { count: true } }))._sum.count ?? 0;
        if (count > start - died) throw badRequest(b.batchId ? `Only ${start - died} left in that batch` : `Only ${start - died} still alive from that birth`);
      }
      return tx.deathRecord.create({ data: {
        organizationId: orgId(u), farmId, speciesId, animalId: b.animalId ?? null, litterId, batchId: b.batchId ?? null,
        count, diedOn: b.diedOn, cause: b.cause, notes: b.notes, clientId: b.clientId, recordedById: u.id,
      } });
    });
  } catch (e) {
    // Two retries of the same offline upload raced: the first one saved it, so this one is not an error.
    const dup = b.clientId ? await prisma.deathRecord.findUnique({ where: { clientId: b.clientId } }) : null;
    if (dup && dup.organizationId === orgId(u)) return res.status(200).json(dup);
    throw e;
  }
  await audit(u, 'death.create', 'DeathRecord', rec.id);
  res.status(201).json(rec);
}));
