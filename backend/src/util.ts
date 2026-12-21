import { z } from 'zod';
import { badRequest, isUniqueClash } from './errors.js';

export const dateOnly = z.coerce.date();
export const optionalId = z.string().min(1).optional().nullable();
/** Days ago as a Date at midnight UTC. */
export const daysAgo = (n: number) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - n); return d; };
export const qStr = (v: unknown) => (typeof v === 'string' && v.length ? v : undefined);

/** A whole number from the query string, kept between min and max. Junk falls back to the default instead of crashing. */
export function qInt(v: unknown, def: number, min: number, max: number) {
  const n = Number(qStr(v) ?? def);
  return Number.isFinite(n) ? Math.min(Math.max(Math.trunc(n), min), max) : def;
}

/** A date from the query string, or undefined. A date that cannot be read is a 400, not a crash. */
export function qDate(v: unknown, name: string) {
  const s = qStr(v);
  if (!s) return undefined;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw badRequest(`${name} is not a date`);
  return d;
}

/**
 * Saves a record sent by an offline phone exactly once. If two retries arrive together and both pass the
 * "already saved?" check, the database stops the second (on clientId, or on another unique field such as the tag);
 * when a record with this clientId now exists, the second simply gets the first one's record.
 */
export async function createOnce<T extends { organizationId: string | null }>(orgId: string, clientId: string | undefined, create: () => Promise<T>, find: () => Promise<T | null>): Promise<T> {
  try { return await create(); } catch (e) {
    if (clientId && isUniqueClash(e)) { const dup = await find(); if (dup && dup.organizationId === orgId) return dup; }
    throw e;
  }
}
