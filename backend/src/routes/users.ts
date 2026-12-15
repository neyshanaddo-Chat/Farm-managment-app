import { Router } from 'express';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireRole } from '../auth.js';
import { h, forbidden, notFound, badRequest } from '../errors.js';
import { isOwnerLevel, orgId, visibleFarmIds } from '../access.js';
import { audit } from '../audit.js';
import { publicUser } from './auth.js';

export const usersRouter = Router();
usersRouter.use(requireRole('SYSTEM_ADMIN', 'OWNER', 'MANAGER'));

const perms = { canRecordBirths: z.boolean().optional(), canRecordDeaths: z.boolean().optional(), canEditAnimals: z.boolean().optional(), canManageTasks: z.boolean().optional() };

usersRouter.get('/', h(async (req, res) => {
  const farmIds = await visibleFarmIds(req.user);
  const users = await prisma.user.findMany({
    where: { organizationId: orgId(req.user), ...(farmIds ? { farmAccess: { some: { farmId: { in: farmIds } } } } : {}), ...(req.query.includeArchived ? {} : { archivedAt: null }) },
    include: { farmAccess: true }, orderBy: { name: 'asc' },
  });
  res.json(users.map((u) => ({ ...publicUser(u), farmIds: u.farmAccess.map((a) => a.farmId) })));
}));

usersRouter.post('/', h(async (req, res) => {
  const body = z.object({
    name: z.string().min(1), username: z.string().min(3), password: z.string().min(8), phone: z.string().optional(), email: z.string().email().optional(),
    role: z.enum(['MANAGER', 'FARM_HAND']), farmIds: z.array(z.string()).default([]), ...perms,
  }).parse(req.body);
  const oid = orgId(req.user);
  if (!isOwnerLevel(req.user)) {
    // Managers may only add farm hands, and only to their own farms.
    if (body.role !== 'FARM_HAND') throw forbidden('Only the owner can add managers');
    const mine = (await visibleFarmIds(req.user)) ?? [];
    if (body.farmIds.some((f) => !mine.includes(f))) throw forbidden('You can only add people to your own farms');
  }
  const farms = await prisma.farm.count({ where: { id: { in: body.farmIds }, organizationId: oid } });
  if (farms !== body.farmIds.length) throw badRequest('Unknown farm');
  const { farmIds, password, ...rest } = body;
  const user = await prisma.user.create({ data: {
    ...rest, username: rest.username.toLowerCase(), organizationId: oid, passwordHash: await bcrypt.hash(password, 10),
    farmAccess: { create: farmIds.map((farmId) => ({ farmId })) },
  } });
  await audit(req.user, 'user.create', 'User', user.id, { role: user.role, farmIds });
  res.status(201).json({ ...publicUser(user), farmIds });
}));

usersRouter.patch('/:id', h(async (req, res) => {
  if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can change people and permissions');
  const body = z.object({
    name: z.string().min(1).optional(), phone: z.string().nullable().optional(), email: z.string().email().nullable().optional(),
    role: z.enum(['MANAGER', 'FARM_HAND']).optional(), farmIds: z.array(z.string()).optional(), password: z.string().min(8).optional(), ...perms,
  }).parse(req.body);
  const target = await prisma.user.findFirst({ where: { id: req.params.id, organizationId: orgId(req.user) } });
  if (!target) throw notFound('Person not found');
  if (target.role === 'OWNER' || target.role === 'SYSTEM_ADMIN') throw forbidden('The owner account cannot be changed here');
  const { farmIds, password, ...rest } = body;
  if (farmIds) {
    const n = await prisma.farm.count({ where: { id: { in: farmIds }, organizationId: target.organizationId! } });
    if (n !== farmIds.length) throw badRequest('Unknown farm');
  }
  const user = await prisma.$transaction(async (tx) => {
    if (farmIds) {
      await tx.farmAccess.deleteMany({ where: { userId: target.id } });
      await tx.farmAccess.createMany({ data: farmIds.map((farmId) => ({ userId: target.id, farmId })) });
    }
    return tx.user.update({ where: { id: target.id }, data: { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) }, include: { farmAccess: true } });
  });
  await audit(req.user, 'user.update', 'User', user.id, { ...rest, farmIds, passwordChanged: !!password });
  res.json({ ...publicUser(user), farmIds: user.farmAccess.map((a) => a.farmId) });
}));

// No 0/O, 1/I/L: the code is meant to be read out over the phone.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Makes a one-time code so the person can choose a new password themselves. Only its hash is kept, and it is returned once.
// The system administrator may do this for anyone but an administrator; an owner for their own managers and farm hands.
usersRouter.post('/:id/reset-code', h(async (req, res) => {
  if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can reset passwords');
  const admin = req.user.role === 'SYSTEM_ADMIN';
  const target = await prisma.user.findFirst({ where: { id: req.params.id, archivedAt: null, ...(admin ? {} : { organizationId: orgId(req.user) }) } });
  if (!target || target.role === 'SYSTEM_ADMIN') throw notFound('Person not found');
  if (target.role === 'OWNER' && !admin) throw forbidden('Change your own password in Settings');
  const code = Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await prisma.user.update({ where: { id: target.id }, data: { resetCodeHash: await bcrypt.hash(code, 10), resetCodeExpiresAt: expiresAt } });
  await audit(req.user, 'user.resetCode', 'User', target.id);
  res.json({ code, expiresAt });
}));

usersRouter.post('/:id/archive', h(async (req, res) => {
  if (!isOwnerLevel(req.user)) throw forbidden('Only the owner can remove people');
  const target = await prisma.user.findFirst({ where: { id: req.params.id, organizationId: orgId(req.user) } });
  if (!target || target.role === 'OWNER' || target.role === 'SYSTEM_ADMIN') throw notFound('Person not found');
  await prisma.user.update({ where: { id: target.id }, data: { archivedAt: new Date() } });
  await audit(req.user, 'user.archive', 'User', target.id);
  res.json({ ok: true });
}));
