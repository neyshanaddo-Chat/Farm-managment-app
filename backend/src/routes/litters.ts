import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { h, forbidden, badRequest } from '../errors.js';
import { assertFarmOrNone, assertRecordFarm, farmScope, isOwnerLevel, orgId } from '../access.js';
import { audit } from '../audit.js';
import { createOnce, dateOnly, optionalId, qDate, qInt, qStr } from '../util.js';
import { checkParents } from './animals.js';

export const littersRouter = Router();
const brief = { select: { id: true, tag: true, name: true } } as const;

littersRouter.get('/', h(async (req, res) => {
  const from = qDate(req.query.from, 'from'), to = qDate(req.query.to, 'to'), parentId = qStr(req.query.parentId);
  const where: Prisma.LitterWhereInput = {
    ...(await farmScope(req.user, qStr(req.query.farmId))),
    ...(qStr(req.query.speciesId) ? { speciesId: qStr(req.query.speciesId) } : {}),
    ...(parentId ? { OR: [{ motherId: parentId }, { fatherId: parentId }] } : {}),
    ...(from || to ? { bornOn: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };
  const litters = await prisma.litter.findMany({
    where, orderBy: { bornOn: 'desc' }, take: qInt(req.query.limit, 100, 1, 500),
    include: { mother: brief, father: brief, farm: { select: { id: true, name: true } }, species: { select: { id: true, name: true } }, deaths: { select: { count: true } }, _count: { select: { offspring: true } } },
  });
  res.json(litters.map(({ deaths, _count, ...l }) => {
    const died = deaths.reduce((n, d) => n + d.count, 0);
    return { ...l, died, stillAlive: l.bornAlive - died, taggedOffspring: _count.offspring };
  }));
}));

// Record a birth. Optionally tag each newborn now; their parents and birth date are filled in for you.
littersRouter.post('/', h(async (req, res) => {
  const u = req.user;
  if (!(isOwnerLevel(u) || u.role === 'MANAGER' || u.canRecordBirths)) throw forbidden('You cannot record births');
  const b = z.object({
    farmId: z.string().nullable().optional(), speciesId: z.string(), motherId: optionalId, fatherId: optionalId, bornOn: dateOnly,
    bornAlive: z.number().int().min(0).max(100), stillborn: z.number().int().min(0).max(100).default(0), notes: z.string().nullable().optional(),
    offspring: z.array(z.object({ tag: z.string().min(1), name: z.string().optional(), sex: z.enum(['FEMALE', 'MALE', 'UNKNOWN']).default('UNKNOWN') })).default([]),
    clientId: z.string().optional(),
  }).parse(req.body);
  if (b.clientId) { const dup = await prisma.litter.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(u)) return res.status(200).json(dup); }
  await assertFarmOrNone(u, b.farmId);
  const sp = await prisma.species.findFirst({ where: { id: b.speciesId, organizationId: orgId(u) } });
  if (!sp) throw badRequest('Unknown animal type');
  if (b.offspring.length > b.bornAlive) throw badRequest('More newborns tagged than were born alive');
  await checkParents(u, b.speciesId, b.motherId, b.fatherId);
  const { offspring, ...data } = b;
  const litter = await createOnce(orgId(u), b.clientId, () => prisma.$transaction(async (tx) => {
    const l = await tx.litter.create({ data: { ...data, organizationId: orgId(u), recordedById: u.id } });
    if (offspring.length) {
      await tx.animal.createMany({ data: offspring.map((o) => ({ ...o, organizationId: orgId(u), farmId: b.farmId, speciesId: b.speciesId, birthDate: b.bornOn, motherId: b.motherId, fatherId: b.fatherId, litterId: l.id })) });
    }
    return tx.litter.findUniqueOrThrow({ where: { id: l.id }, include: { offspring: true } });
  }), () => prisma.litter.findUnique({ where: { clientId: b.clientId }, include: { offspring: true } }));
  await audit(u, 'litter.create', 'Litter', litter.id);
  res.status(201).json(litter);
}));

littersRouter.get('/:id', h(async (req, res) => {
  const l = await prisma.litter.findUnique({ where: { id: req.params.id }, include: { mother: brief, father: brief, offspring: true, deaths: true } });
  await assertRecordFarm(req.user, l, 'Birth record');
  res.json(l);
}));
