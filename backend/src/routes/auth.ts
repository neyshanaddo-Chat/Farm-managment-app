import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { prisma } from '../db.js';
import { requireAuth, signToken } from '../auth.js';
import { h, HttpError } from '../errors.js';

export const authRouter = Router();
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

export const publicUser = (u: { id: string; name: string; username: string; role: string; organizationId: string | null; phone?: string | null; email?: string | null; canRecordBirths: boolean; canRecordDeaths: boolean; canEditAnimals: boolean; canManageTasks: boolean; archivedAt?: Date | null }) => ({
  id: u.id, name: u.name, username: u.username, role: u.role, organizationId: u.organizationId, phone: u.phone ?? null, email: u.email ?? null,
  permissions: { canRecordBirths: u.canRecordBirths, canRecordDeaths: u.canRecordDeaths, canEditAnimals: u.canEditAnimals, canManageTasks: u.canManageTasks },
  archived: !!u.archivedAt,
});

authRouter.post('/login', loginLimiter, h(async (req, res) => {
  const { username, password } = z.object({ username: z.string().min(1), password: z.string().min(1) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
  if (!user || user.archivedAt || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, 'Wrong username or password');
  res.json({ token: signToken(user.id), user: publicUser(user) });
}));

authRouter.get('/me', requireAuth, h(async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id }, include: { farmAccess: true, organization: true } });
  res.json({ ...publicUser(user), organization: user.organization, farmIds: user.farmAccess.map((a) => a.farmId) });
}));

authRouter.post('/change-password', requireAuth, h(async (req, res) => {
  const { currentPassword, newPassword } = z.object({ currentPassword: z.string(), newPassword: z.string().min(8) }).parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw new HttpError(400, 'Current password is wrong');
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(newPassword, 10) } });
  res.json({ ok: true });
}));
