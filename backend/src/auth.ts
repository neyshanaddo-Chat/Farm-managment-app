import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Role, User } from '@prisma/client';
import { prisma } from './db.js';
import { env } from './env.js';
import { HttpError } from './errors.js';

export type AuthUser = Pick<User, 'id' | 'organizationId' | 'role' | 'name' | 'canRecordBirths' | 'canRecordDeaths' | 'canEditAnimals' | 'canManageTasks'>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express { interface Request { user: AuthUser } }
}

export function signToken(userId: string) {
  return jwt.sign({ sub: userId }, env.jwtSecret, { expiresIn: '30d' });
}

// Loads the user on every request, so an archived user or a role change takes effect at once.
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new HttpError(401, 'Please sign in');
    let sub: string;
    try { sub = (jwt.verify(token, env.jwtSecret) as { sub: string }).sub; } catch { throw new HttpError(401, 'Please sign in again'); }
    const user = await prisma.user.findUnique({ where: { id: sub } });
    if (!user || user.archivedAt) throw new HttpError(401, 'Please sign in again');
    req.user = user;
    next();
  } catch (e) { next(e); }
}

export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) =>
  roles.includes(req.user.role) ? next() : next(new HttpError(403, 'You do not have access to this'));
