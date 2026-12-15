import { Prisma } from '@prisma/client';
import { prisma } from './db.js';
import type { AuthUser } from './auth.js';

export function audit(u: AuthUser, action: string, entity: string, entityId: string, details?: unknown) {
  return prisma.auditLog.create({
    data: { organizationId: u.organizationId, userId: u.id, action, entity, entityId, details: (details ?? Prisma.JsonNull) as Prisma.InputJsonValue },
  });
}
