import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, forbidden, notFound } from '../errors.js';
import { isOwnerLevel, orgId } from '../access.js';
import { audit } from '../audit.js';

export const speciesRouter = Router();
const body = z.object({ name: z.string().min(1), singularName: z.string().min(1), trackingMode: z.enum(['INDIVIDUAL', 'BATCH']).default('INDIVIDUAL'), youngName: z.string().nullable().optional() });

speciesRouter.get('/', h(async (req, res) => {
  res.json(await prisma.species.findMany({ where: { organizationId: orgId(req.user), ...(req.query.includeArchived ? {} : { archivedAt: null }) }, orderBy: { name: 'asc' } }));
}));

speciesRouter.post('/', h(async (req, res) => {
  if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can add animal types');
  const s = await prisma.species.create({ data: { ...body.parse(req.body), organizationId: orgId(req.user) } });
  await audit(req.user, 'species.create', 'Species', s.id);
  res.status(201).json(s);
}));

async function own(req: Parameters<Parameters<typeof h>[0]>[0]) {
  if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can change animal types');
  const s = await prisma.species.findFirst({ where: { id: req.params.id, organizationId: orgId(req.user) } });
  if (!s) throw notFound('Animal type not found');
  return s;
}

speciesRouter.patch('/:id', h(async (req, res) => {
  const s = await own(req);
  res.json(await prisma.species.update({ where: { id: s.id }, data: body.partial().parse(req.body) }));
}));
speciesRouter.post('/:id/archive', h(async (req, res) => {
  const s = await own(req);
  await audit(req.user, 'species.archive', 'Species', s.id);
  res.json(await prisma.species.update({ where: { id: s.id }, data: { archivedAt: new Date() } }));
}));
speciesRouter.post('/:id/restore', h(async (req, res) => {
  const s = await own(req);
  res.json(await prisma.species.update({ where: { id: s.id }, data: { archivedAt: null } }));
}));
