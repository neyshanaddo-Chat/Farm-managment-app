import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { rateLimit } from 'express-rate-limit';
import { prisma } from '../db.js';
import { requireAuth, signToken } from '../auth.js';
import { h, HttpError } from '../errors.js';
import { audit } from '../audit.js';

export const authRouter = Router();
const limiter = () => rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const loginLimiter = limiter(), resetLimiter = limiter();
// Compared against when the username does not exist, so a wrong username takes as long as a wrong password
// and the answer time does not reveal which usernames exist.
const NO_USER_HASH = bcrypt.hashSync('no-such-user', 10);

export const publicUser = (u: { id: string; name: string; username: string; role: string; organizationId: string | null; phone?: string | null; email?: string | null; canRecordBirths: boolean; canRecordDeaths: boolean; canEditAnimals: boolean; canManageTasks: boolean; archivedAt?: Date | null }) => ({
  id: u.id, name: u.name, username: u.username, role: u.role, organizationId: u.organizationId, phone: u.phone ?? null, email: u.email ?? null,
  permissions: { canRecordBirths: u.canRecordBirths, canRecordDeaths: u.canRecordDeaths, canEditAnimals: u.canEditAnimals, canManageTasks: u.canManageTasks },
  archived: !!u.archivedAt,
});

authRouter.post('/login', loginLimiter, h(async (req, res) => {
  const { username, password } = z.object({ username: z.string().min(1), password: z.string().min(1) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { username: username.toLowerCase() } });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? NO_USER_HASH);
  if (!user || user.archivedAt || !ok) throw new HttpError(401, 'Wrong username or password');
  res.json({ token: signToken(user.id), user: publicUser(user) });
}));

// Choose a new password with a one-time code from the owner or the system administrator. They never see the password.
// Every kind of failure gives the same answer, so this does not reveal which usernames exist.
authRouter.post('/reset-with-code', resetLimiter, h(async (req, res) => {
  const b = z.object({ username: z.string().min(1), code: z.string().min(1), newPassword: z.string().min(8) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { username: b.username.trim().toLowerCase() } });
  const ok = user && !user.archivedAt && user.resetCodeHash && user.resetCodeExpiresAt && user.resetCodeExpiresAt > new Date()
    && (await bcrypt.compare(b.code.toUpperCase().replace(/[^A-Z0-9]/g, ''), user.resetCodeHash));
  const wrong = new HttpError(400, 'That username or code is wrong, or the code has run out. Ask for a new one.');
  if (!user || !ok) throw wrong;
  // Matching on the stored code as well means two people cannot both use it.
  const used = await prisma.user.updateMany({ where: { id: user.id, resetCodeHash: user.resetCodeHash }, data: { passwordHash: await bcrypt.hash(b.newPassword, 10), resetCodeHash: null, resetCodeExpiresAt: null } });
  if (!used.count) throw wrong;
  await audit(user, 'user.passwordReset', 'User', user.id);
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
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(newPassword, 10), resetCodeHash: null, resetCodeExpiresAt: null } });
  res.json({ ok: true });
}));
