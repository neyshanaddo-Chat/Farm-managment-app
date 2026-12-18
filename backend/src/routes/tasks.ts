import { Router } from 'express';
import { z } from 'zod';
import type { Prisma, TaskStatus } from '@prisma/client';
import { prisma } from '../db.js';
import { h, forbidden, badRequest, conflict } from '../errors.js';
import { assertFarmOrNone, visibleFarmIds, assertRecordFarm, farmScope, isOwnerLevel, orgId } from '../access.js';
import type { AuthUser } from '../auth.js';
import { audit } from '../audit.js';
import { createOnce, qStr } from '../util.js';

export const tasksRouter = Router();
const canManage = (u: AuthUser) => isOwnerLevel(u) || u.role === 'MANAGER' || u.canManageTasks;
/** Jobs this person may see: their farms', plus any given to them that has no farm yet. */
async function taskScope(u: AuthUser, farmId?: string): Promise<Prisma.TaskWhereInput> {
  const ids = farmId ? null : await visibleFarmIds(u);
  return ids ? { organizationId: orgId(u), OR: [{ farmId: { in: ids } }, { farmId: null, assigneeId: u.id }] } : farmScope(u, farmId);
}
const person = { select: { id: true, name: true } } as const;

/** Which status changes each kind of person may make. Workers move their own jobs; managers approve. */
const WORKER_MOVES: Record<string, TaskStatus[]> = {
  ASSIGNED: ['STARTED'], STARTED: ['PAUSED', 'COMPLETED'], PAUSED: ['STARTED', 'COMPLETED'], REJECTED: ['STARTED'],
};
const MANAGER_MOVES: Record<string, TaskStatus[]> = {
  ...WORKER_MOVES, SUBMITTED_FOR_APPROVAL: ['APPROVED', 'REJECTED'], COMPLETED: ['APPROVED', 'REJECTED'],
};

const dayRange = (d: string) => { const s = new Date(d + 'T00:00:00.000Z'); const e = new Date(s); e.setUTCDate(e.getUTCDate() + 1); return { gte: s, lt: e }; };

async function loadTask(u: AuthUser, id: string) {
  const t = await prisma.task.findUnique({ where: { id } });
  // A job with no farm yet is still seen by the person it was given to.
  if (!(t && !t.farmId && t.assigneeId === u.id && t.organizationId === orgId(u))) await assertRecordFarm(u, t, 'Task');
  if (u.role === 'FARM_HAND' && !u.canManageTasks && t!.assigneeId !== u.id) throw forbidden('That job is not yours');
  return t!;
}

tasksRouter.get('/', h(async (req, res) => {
  const u = req.user;
  const date = qStr(req.query.date);
  const where: Prisma.TaskWhereInput = {
    ...(await taskScope(u, qStr(req.query.farmId))),
    ...(u.role === 'FARM_HAND' && !u.canManageTasks ? { assigneeId: u.id } : qStr(req.query.assigneeId) ? { assigneeId: qStr(req.query.assigneeId) } : {}),
    ...(qStr(req.query.status) ? { status: qStr(req.query.status) as TaskStatus } : {}),
    ...(date ? { dueAt: dayRange(date) } : {}),
    ...(req.query.templates ? { repeat: { not: null } } : { repeat: null }),
    ...(req.query.topLevel ? { parentId: null } : {}),
  };
  const include = { assignee: person, subtasks: { select: { status: true } }, farm: { select: { id: true, name: true } } } as const;
  const LIMIT = 500;
  let tasks;
  if (date || qStr(req.query.status)) {
    tasks = await prisma.task.findMany({ where, orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }], take: LIMIT, include });
  } else {
    // Without a date, a plain "first 500 by due date" would fill up with old finished jobs as daily copies pile up,
    // and today's jobs would drop off the list. So: every job still to do, then the most recent finished ones.
    const FINISHED: TaskStatus[] = ['COMPLETED', 'APPROVED', 'CANCELLED'];
    const open = await prisma.task.findMany({ where: { AND: [where, { status: { notIn: FINISHED } }] }, orderBy: [{ dueAt: 'asc' }, { createdAt: 'asc' }], take: LIMIT, include });
    const finished = open.length < LIMIT
      ? await prisma.task.findMany({ where: { AND: [where, { status: { in: FINISHED } }] }, orderBy: [{ dueAt: 'desc' }, { createdAt: 'desc' }], take: LIMIT - open.length, include })
      : [];
    const t = (d: Date | null) => d?.getTime() ?? -Infinity;
    tasks = [...open, ...finished].sort((x, y) => t(x.dueAt) - t(y.dueAt) || x.createdAt.getTime() - y.createdAt.getTime());
  }
  res.json(tasks.map(({ subtasks, ...t }) => ({ ...t, progress: subtasks.length ? { total: subtasks.length, done: subtasks.filter((s) => ['COMPLETED', 'APPROVED'].includes(s.status)).length } : null })));
}));

tasksRouter.get('/:id', h(async (req, res) => {
  await loadTask(req.user, req.params.id);
  res.json(await prisma.task.findUniqueOrThrow({ where: { id: req.params.id }, include: {
    assignee: person, createdBy: person, parent: { select: { id: true, title: true } },
    subtasks: { include: { assignee: person } }, events: { include: { user: person }, orderBy: { happenedAt: 'asc' } },
  } }));
}));

const taskBody = z.object({
  farmId: z.string().nullable().optional(), title: z.string().min(1), description: z.string().nullable().optional(), location: z.string().nullable().optional(),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'), needsApproval: z.boolean().default(false),
  assigneeId: z.string().nullable().optional(), dueAt: z.coerce.date().nullable().optional(),
  repeat: z.string().regex(/^(DAILY|WEEKLY:(MON|TUE|WED|THU|FRI|SAT|SUN)(,(MON|TUE|WED|THU|FRI|SAT|SUN))*)$/).nullable().optional(),
  parentId: z.string().nullable().optional(), clientId: z.string().optional(),
});

export async function checkAssignee(u: AuthUser, farmId?: string | null, assigneeId?: string | null) {
  if (!assigneeId) return;
  const a = await prisma.user.findFirst({ where: { id: assigneeId, organizationId: orgId(u), archivedAt: null }, include: { farmAccess: true } });
  if (!a) throw badRequest('Unknown worker');
  if (farmId && a.role !== 'OWNER' && !a.farmAccess.some((f) => f.farmId === farmId)) throw badRequest('That worker is not on this farm');
}

tasksRouter.post('/', h(async (req, res) => {
  const u = req.user;
  if (!canManage(u)) throw forbidden('You cannot create jobs');
  const b = taskBody.parse(req.body);
  if (b.clientId) { const dup = await prisma.task.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.organizationId === orgId(u)) return res.json(dup); }
  await assertFarmOrNone(u, b.farmId);
  if (b.parentId) {
    const p = await loadTask(u, b.parentId);
    if (p.farmId !== (b.farmId ?? null)) throw badRequest('A sub-job must be on the same farm');
  }
  await checkAssignee(u, b.farmId, b.assigneeId);
  const t = await createOnce(orgId(u), b.clientId, () => prisma.task.create({ data: { ...b, organizationId: orgId(u), createdById: u.id, events: { create: { userId: u.id, toStatus: 'ASSIGNED', happenedAt: new Date() } } } }), () => prisma.task.findUnique({ where: { clientId: b.clientId } }));
  await audit(u, 'task.create', 'Task', t.id);
  res.status(201).json(t);
}));

tasksRouter.patch('/:id', h(async (req, res) => {
  const u = req.user;
  if (!canManage(u)) throw forbidden('You cannot change jobs');
  const cur = await loadTask(u, req.params.id);
  const b = taskBody.omit({ farmId: true, parentId: true, clientId: true }).partial().extend({ reason: z.string().optional() }).parse(req.body);
  const { reason, ...data } = b;
  await checkAssignee(u, cur.farmId, data.assigneeId);
  const t = await prisma.task.update({ where: { id: cur.id }, data });
  if (data.assigneeId !== undefined && data.assigneeId !== cur.assigneeId) {
    await prisma.taskEvent.create({ data: { taskId: cur.id, userId: u.id, fromStatus: cur.status, toStatus: cur.status, note: `Reassigned${reason ? `: ${reason}` : ''}`, happenedAt: new Date() } });
  }
  await audit(u, 'task.update', 'Task', t.id, { changes: data, reason });
  res.json(t);
}));

// Change a job's status. Phones send happenedAt (when it really happened) and a clientId so offline retries are safe.
tasksRouter.post('/:id/status', h(async (req, res) => {
  const u = req.user;
  const b = z.object({ status: z.enum(['STARTED', 'PAUSED', 'COMPLETED', 'APPROVED', 'REJECTED', 'CANCELLED']), note: z.string().optional(), happenedAt: z.coerce.date().optional(), clientId: z.string().optional() }).parse(req.body);
  const cur = await loadTask(u, req.params.id);
  // A retried offline upload that was already saved: answer with the job as it is now. Checked after loadTask so it never shows someone else's job.
  if (b.clientId) { const dup = await prisma.taskEvent.findUnique({ where: { clientId: b.clientId } }); if (dup && dup.taskId === cur.id) return res.json(await prisma.task.findUnique({ where: { id: cur.id } })); }
  let to: TaskStatus = b.status;
  if (to === 'CANCELLED') { if (!canManage(u)) throw forbidden('You cannot cancel jobs'); }
  else {
    const moves = canManage(u) ? MANAGER_MOVES : WORKER_MOVES;
    if (!(moves[cur.status] ?? []).includes(to)) throw badRequest(`Cannot go from ${cur.status} to ${to}`);
    if (['APPROVED', 'REJECTED'].includes(to) && cur.assigneeId === u.id && !isOwnerLevel(u)) throw forbidden('Someone else must approve your own job');
  }
  if (to === 'COMPLETED' && cur.needsApproval) to = 'SUBMITTED_FOR_APPROVAL';
  // Only moves the job if nobody else changed it since it was read, so two phones cannot both start or approve it.
  const t = await prisma.$transaction(async (tx) => {
    const moved = await tx.task.updateMany({ where: { id: cur.id, status: cur.status }, data: { status: to } });
    if (!moved.count) throw conflict('Someone else changed this job just now. Refresh and try again.');
    await tx.taskEvent.create({ data: { taskId: cur.id, userId: u.id, fromStatus: cur.status, toStatus: to, note: b.note, happenedAt: b.happenedAt ?? new Date(), clientId: b.clientId } });
    return tx.task.findUniqueOrThrow({ where: { id: cur.id } });
  }).catch(async (e) => {
    if (b.clientId && (await prisma.taskEvent.findUnique({ where: { clientId: b.clientId } }))?.taskId === cur.id) return prisma.task.findUniqueOrThrow({ where: { id: cur.id } });
    throw e;
  });
  res.json(t);
}));

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
// Several phones open the app each morning and each asks for today's jobs. Runs for the same business wait their
// turn, so two at the same moment cannot both make a copy of the same job.
const generating = new Map<string, Promise<unknown>>();
function oneAtATime<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const run = (generating.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  generating.set(key, run);
  run.finally(() => { if (generating.get(key) === run) generating.delete(key); }).catch(() => undefined);
  return run;
}
/** Makes today's copies of repeating jobs. Safe to call many times a day: each job is made once per date. */
tasksRouter.post('/generate', h(async (req, res) => {
  const u = req.user;
  if (!canManage(u)) throw forbidden('You cannot create jobs');
  const date = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.body).date;
  const day = DAYS[new Date(date + 'T00:00:00Z').getUTCDay()];
  const scope = await farmScope(u);
  const created = await oneAtATime(orgId(u), async () => {
    // A cancelled repeating job stops making copies.
    const templates = (await prisma.task.findMany({ where: { ...scope, repeat: { not: null }, status: { not: 'CANCELLED' } } }))
      .filter((tpl) => tpl.repeat === 'DAILY' || tpl.repeat!.split(':')[1].split(',').includes(day));
    if (!templates.length) return 0;
    // One query for every copy already made today, instead of one per job.
    const done = new Set((await prisma.task.findMany({ where: { templateId: { in: templates.map((t) => t.id) }, dueAt: dayRange(date) }, select: { templateId: true } })).map((t) => t.templateId));
    let made = 0;
    for (const tpl of templates) {
      if (done.has(tpl.id)) continue;
      const time = tpl.dueAt ? tpl.dueAt.toISOString().slice(11) : '08:00:00.000Z';
      await prisma.task.create({ data: {
        organizationId: tpl.organizationId, farmId: tpl.farmId, title: tpl.title, description: tpl.description, location: tpl.location, priority: tpl.priority,
        needsApproval: tpl.needsApproval, assigneeId: tpl.assigneeId, createdById: tpl.createdById, templateId: tpl.id, dueAt: new Date(`${date}T${time}`),
        events: { create: { userId: u.id, toStatus: 'ASSIGNED', happenedAt: new Date() } },
      } });
      made++;
    }
    return made;
  });
  res.json({ created });
}));
