// Server-side permission checks. The front end hiding a button is never the security control: these are.
import { prisma } from './db.js';
import { badRequest, forbidden, notFound } from './errors.js';
import type { AuthUser } from './auth.js';

export const isOwnerLevel = (u: AuthUser) => u.role === 'OWNER' || u.role === 'SYSTEM_ADMIN';

export function orgId(u: AuthUser): string {
  if (!u.organizationId) throw forbidden('Choose an organisation first');
  return u.organizationId;
}

/** Farm ids this user may see, or null meaning "every farm in the organisation". */
export async function visibleFarmIds(u: AuthUser): Promise<string[] | null> {
  if (isOwnerLevel(u)) return null;
  const rows = await prisma.farmAccess.findMany({ where: { userId: u.id }, select: { farmId: true } });
  return rows.map((r) => r.farmId);
}

/** Prisma filter limiting a query to the user's organisation and farms. */
export async function farmScope(u: AuthUser, farmId?: string) {
  const ids = await visibleFarmIds(u);
  if (farmId) {
    if (ids && !ids.includes(farmId)) throw forbidden('You do not have access to that farm');
    return { organizationId: orgId(u), farmId };
  }
  return ids ? { organizationId: orgId(u), farmId: { in: ids } } : { organizationId: orgId(u) };
}

/** Throws unless the farm exists in the user's organisation and the user may use it. */
export async function assertFarm(u: AuthUser, farmId: string) {
  const farm = await prisma.farm.findFirst({ where: { id: farmId, organizationId: orgId(u) } });
  if (!farm) throw notFound('Farm not found');
  const ids = await visibleFarmIds(u);
  if (ids && !ids.includes(farmId)) throw forbidden('You do not have access to that farm');
  return farm;
}

/** For saving a record: either a farm the user may use, or no farm yet, which only an owner may choose. */
export async function assertFarmOrNone(u: AuthUser, farmId?: string | null) {
  if (farmId) await assertFarm(u, farmId);
  else if (!isOwnerLevel(u)) throw badRequest('Choose a farm');
}

/** Loads a farm-owned record and checks the user may see it. Returns 404 rather than 403 for other organisations. */
export async function assertRecordFarm(u: AuthUser, rec: { organizationId: string; farmId: string | null } | null, what: string) {
  if (!rec || rec.organizationId !== orgId(u)) throw notFound(`${what} not found`);
  if (rec.farmId) await assertFarm(u, rec.farmId);
  else if (!isOwnerLevel(u)) throw notFound(`${what} not found`);
  return rec;
}
