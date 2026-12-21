import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const notFound = (what = 'Not found') => new HttpError(404, what);
export const forbidden = (why = 'You do not have access to this') => new HttpError(403, why);
export const badRequest = (why: string) => new HttpError(400, why);
export const conflict = (why: string) => new HttpError(409, why);

// Wraps async route handlers so thrown errors reach the error middleware.
export const h = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

/** True when a save failed because a unique field (clientId, tag, ...) is already taken. */
export const isUniqueClash = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: 'Invalid input', issues: err.issues });
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'That already exists', fields: err.meta?.target });
    if (err.code === 'P2025') return res.status(404).json({ error: 'Not found' });
    if (err.code === 'P2003') return res.status(400).json({ error: 'That refers to something that does not exist' });
  }
  if (err instanceof Prisma.PrismaClientValidationError) return res.status(400).json({ error: 'Invalid input' });
  // Body parser problems (bad JSON, too large) carry their own 4xx status.
  const status = (err as { status?: number; statusCode?: number })?.status ?? (err as { statusCode?: number })?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    return res.status(status).json({ error: status === 413 ? 'That is too large to send' : 'Invalid request' });
  }
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
}
