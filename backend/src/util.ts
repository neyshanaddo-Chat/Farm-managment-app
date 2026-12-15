import { z } from 'zod';

export const dateOnly = z.coerce.date();
export const optionalId = z.string().min(1).optional().nullable();
/** Days ago as a Date at midnight UTC. */
export const daysAgo = (n: number) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - n); return d; };
export const qStr = (v: unknown) => (typeof v === 'string' && v.length ? v : undefined);
