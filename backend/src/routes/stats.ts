import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { h, notFound } from '../errors.js';
import { farmScope, orgId, visibleFarmIds } from '../access.js';
import type { AuthUser } from '../auth.js';
import { qDate, qStr } from '../util.js';

export const statsRouter = Router();

type Scope = Awaited<ReturnType<typeof farmScope>>;

/**
 * How many animals of a type are alive now. Counts tagged animals, untagged young from births
 * (born alive, minus those later tagged from that birth, minus untagged deaths), and open batches.
 */
export async function population(scope: Scope, speciesId: string) {
  return (await populations(scope, [speciesId])).get(speciesId)!;
}

/** The same counts for many animal types at once: three queries in all, however many types there are. */
export async function populations(scope: Scope, speciesIds: string[]) {
  const speciesId = { in: speciesIds };
  const [tagged, litters, batches] = await Promise.all([
    prisma.animal.groupBy({ by: ['speciesId'], where: { ...scope, speciesId, status: 'ALIVE', archivedAt: null }, _count: true }),
    prisma.litter.findMany({ where: { ...scope, speciesId }, select: { speciesId: true, bornAlive: true, _count: { select: { offspring: true } }, deaths: { where: { animalId: null }, select: { count: true } } } }),
    prisma.batch.findMany({ where: { ...scope, speciesId, closedAt: null }, select: { speciesId: true, startCount: true, deaths: { select: { count: true } } } }),
  ]);
  const out = new Map(speciesIds.map((id) => [id, { total: 0, tagged: 0, untaggedYoung: 0, inBatches: 0, openBatches: 0 }]));
  for (const t of tagged) out.get(t.speciesId)!.tagged = t._count;
  for (const l of litters) out.get(l.speciesId)!.untaggedYoung += Math.max(0, l.bornAlive - l._count.offspring - l.deaths.reduce((m, d) => m + d.count, 0));
  for (const b of batches) { const p = out.get(b.speciesId)!; p.inBatches += b.startCount - b.deaths.reduce((m, d) => m + d.count, 0); p.openBatches++; }
  for (const p of out.values()) p.total = p.tagged + p.untaggedYoung + p.inBatches;
  return out;
}

const monthStart = () => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)); };
const range = (q: Record<string, unknown>) => { const to = qDate(q.to, 'to'); return { gte: qDate(q.from, 'from') ?? monthStart(), ...(to ? { lte: to } : {}) }; };

statsRouter.get('/overview', h(async (req, res) => {
  const u: AuthUser = req.user;
  const scope = await farmScope(u, qStr(req.query.farmId));
  const ids = await visibleFarmIds(u);
  const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())), end = new Date(start.getTime() + 86400000);
  const [farms, workers, todays, overdue, species] = await Promise.all([
    prisma.farm.count({ where: { organizationId: orgId(u), archivedAt: null, ...(qStr(req.query.farmId) ? { id: qStr(req.query.farmId) } : ids ? { id: { in: ids } } : {}) } }),
    prisma.user.count({ where: { organizationId: orgId(u), archivedAt: null, role: { in: ['MANAGER', 'FARM_HAND'] }, ...(scope.farmId ? { farmAccess: { some: { farmId: scope.farmId } } } : {}) } }),
    prisma.task.groupBy({ by: ['status'], where: { ...scope, repeat: null, dueAt: { gte: start, lt: end } }, _count: true }),
    prisma.task.count({ where: { ...scope, repeat: null, dueAt: { lt: now }, status: { in: ['ASSIGNED', 'STARTED', 'PAUSED', 'REJECTED'] } } }),
    prisma.species.findMany({ where: { organizationId: orgId(u), archivedAt: null }, orderBy: { name: 'asc' } }),
  ]);
  const pops = await populations(scope, species.map((s) => s.id));
  const livestock = species.map((s) => ({ speciesId: s.id, name: s.name, ...pops.get(s.id)! }));
  const byStatus = Object.fromEntries(todays.map((t) => [t.status, t._count]));
  const total = todays.reduce((n, t) => n + t._count, 0);
  const done = (byStatus.COMPLETED ?? 0) + (byStatus.APPROVED ?? 0) + (byStatus.SUBMITTED_FOR_APPROVAL ?? 0);
  res.json({ farms, workers, tasksToday: { total, done, inProgress: (byStatus.STARTED ?? 0) + (byStatus.PAUSED ?? 0), byStatus, completionRate: total ? done / total : null }, overdueTasks: overdue, livestock });
}));

// Totals for one animal type, for one farm (farmId) or every farm the user can see.
statsRouter.get('/species/:speciesId', h(async (req, res) => {
  const sp = await prisma.species.findFirst({ where: { id: req.params.speciesId, organizationId: orgId(req.user) } });
  if (!sp) throw notFound('Animal type not found');
  const scope = await farmScope(req.user, qStr(req.query.farmId));
  const r = range(req.query);
  const [pop, births, deaths] = await Promise.all([
    population(scope, sp.id),
    prisma.litter.aggregate({ where: { ...scope, speciesId: sp.id, bornOn: r }, _sum: { bornAlive: true }, _count: true }),
    prisma.deathRecord.aggregate({ where: { ...scope, speciesId: sp.id, diedOn: r }, _sum: { count: true } }),
  ]);
  res.json({ species: sp, period: r, ...pop, births: births._sum.bornAlive ?? 0, litters: births._count, deaths: deaths._sum.count ?? 0 });
}));

// Which mothers and fathers lose the most young. Default: last 12 months.
statsRouter.get('/deaths-by-parent', h(async (req, res) => {
  const q = z.object({ speciesId: z.string().optional(), months: z.coerce.number().int().min(1).max(120).default(12) }).parse(req.query);
  const scope = await farmScope(req.user, qStr(req.query.farmId));
  const since = new Date(); since.setUTCMonth(since.getUTCMonth() - q.months);
  const litters = await prisma.litter.findMany({
    where: { ...scope, ...(q.speciesId ? { speciesId: q.speciesId } : {}), bornOn: { gte: since } },
    include: { mother: { select: { id: true, tag: true, name: true } }, father: { select: { id: true, tag: true, name: true } }, deaths: { select: { count: true } }, species: { select: { id: true, name: true } } },
  });
  type Row = { species: { id: string; name: string }; parent: { id: string; tag: string; name: string | null }; role: 'MOTHER' | 'FATHER'; litters: number; bornAlive: number; died: number };
  const rows = new Map<string, Row>();
  let allBorn = 0, allDied = 0;
  for (const l of litters) {
    const died = l.deaths.reduce((n, d) => n + d.count, 0);
    allBorn += l.bornAlive; allDied += died;
    for (const [p, role] of [[l.mother, 'MOTHER'], [l.father, 'FATHER']] as const) {
      if (!p) continue;
      const row = rows.get(p.id) ?? { species: l.species, parent: p, role, litters: 0, bornAlive: 0, died: 0 };
      row.litters++; row.bornAlive += l.bornAlive; row.died += died;
      rows.set(p.id, row);
    }
  }
  const average = allBorn ? allDied / allBorn : null;
  const parents = [...rows.values()].map((r) => {
    const rate = r.bornAlive ? r.died / r.bornAlive : null;
    return { ...r, deathRate: rate, aboveAverage: rate !== null && average !== null && rate > average };
  }).sort((a, b) => (b.deathRate ?? 0) - (a.deathRate ?? 0));
  res.json({ since, averageDeathRate: average, totalBornAlive: allBorn, totalDied: allDied, parents });
}));
