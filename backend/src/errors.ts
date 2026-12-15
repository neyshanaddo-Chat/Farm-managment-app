import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const notFound = (what = 'Not found') => new HttpError(404, what);
export const forbidden = (why = 'You do not have access to this') => new HttpError(403, why);
export const badRequest = (why: string) => new HttpError(400, why);

// Wraps async route handlers so thrown errors reach the error middleware.
export const h = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return res.status(400).json({ error: 'Invalid input', issues: err.issues });
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
    return res.status(409).json({ error: 'That already exists', fields: err.meta?.target });
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
}
