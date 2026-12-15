// Platform administration (system administrator only). Owners cannot reach these routes.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { h } from '../errors.js';
import { publicUser } from './auth.js';

export const adminRouter = Router();
adminRouter.use(requireRole('SYSTEM_ADMIN'));

adminRouter.get('/organizations', h(async (_req, res) => {
  res.json(await prisma.organization.findMany({ orderBy: { createdAt: 'asc' }, include: { users: { where: { role: 'OWNER', archivedAt: null }, select: { id: true, name: true, username: true } } } }));
}));

adminRouter.post('/organizations', h(async (req, res) => {
  const body = z.object({
    name: z.string().min(1), currency: z.string().length(3).default('GHS'),
    owner: z.object({ name: z.string().min(1), username: z.string().min(3), password: z.string().min(8), phone: z.string().optional() }),
  }).parse(req.body);
  const org = await prisma.organization.create({ data: { name: body.name, currency: body.currency } });
  const owner = await prisma.user.create({ data: {
    organizationId: org.id, role: 'OWNER', name: body.owner.name, username: body.owner.username.toLowerCase(), phone: body.owner.phone,
    passwordHash: await bcrypt.hash(body.owner.password, 10), canEditAnimals: true, canManageTasks: true,
  } });
  res.status(201).json({ organization: org, owner: publicUser(owner) });
}));

// Lets the system administrator act inside one organisation for support.
adminRouter.post('/organizations/:id/enter', h(async (req, res) => {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: req.params.id } });
  await prisma.user.update({ where: { id: req.user.id }, data: { organizationId: org.id } });
  res.json({ ok: true, organizationId: org.id });
}));
