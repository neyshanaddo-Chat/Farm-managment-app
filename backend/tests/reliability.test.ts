// Speed and reliability: offline retries that race, two phones at once, junk input, and long job lists.
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, as, login, world } from './helpers.js';
import { prisma } from '../src/db.js';

let w: Awaited<ReturnType<typeof world>>;
let owner: ReturnType<typeof as>, manager: ReturnType<typeof as>, hand: ReturnType<typeof as>;

beforeAll(async () => {
  w = await world();
  owner = as(await login('owner'));
  manager = as(await login('manager'));
  hand = as(await login('hand'));
});

describe('offline retries arriving at the same moment', () => {
  it('saves an animal once when the same upload arrives twice together', async () => {
    const body = { farmId: w.ash.id, speciesId: w.pigs.id, tag: 'R-001', sex: 'FEMALE', clientId: 'race-animal-1' };
    const [a, b] = await Promise.all([owner.post('/api/animals', body), owner.post('/api/animals', body)]);
    expect([200, 201]).toContain(a.status);
    expect([200, 201]).toContain(b.status);
    expect(a.body.id).toBe(b.body.id);
    expect(await prisma.animal.count({ where: { clientId: 'race-animal-1' } })).toBe(1);
  });
  it('records a death once when the same upload arrives twice together', async () => {
    const pig = (await owner.post('/api/animals', { farmId: w.ash.id, speciesId: w.pigs.id, tag: 'R-002' })).body;
    const body = { animalId: pig.id, diedOn: '2026-12-01', clientId: 'race-death-1' };
    const [a, b] = await Promise.all([hand.post('/api/deaths', body), hand.post('/api/deaths', body)]);
    expect([200, 201]).toContain(a.status);
    expect([200, 201]).toContain(b.status);
    expect(await prisma.deathRecord.count({ where: { animalId: pig.id } })).toBe(1);
  });
  it('two phones cannot record the same animal dead twice', async () => {
    const pig = (await owner.post('/api/animals', { farmId: w.ash.id, speciesId: w.pigs.id, tag: 'R-003' })).body;
    const r = await Promise.all([1, 2, 3].map((n) => hand.post('/api/deaths', { animalId: pig.id, diedOn: '2026-12-01', clientId: `phone-${n}` })));
    expect(r.filter((x) => x.status === 201)).toHaveLength(1);
    expect(await prisma.deathRecord.count({ where: { animalId: pig.id } })).toBe(1);
  });
  it('deaths from a batch cannot go below zero when phones sync together', async () => {
    const bt = (await manager.post('/api/batches', { farmId: w.ash.id, speciesId: w.chickens.id, name: 'Layers', startCount: 10, arrivedOn: '2026-12-01' })).body;
    const r = await Promise.all([1, 2, 3].map(() => hand.post('/api/deaths', { batchId: bt.id, count: 4, diedOn: '2026-12-02' })));
    expect(r.filter((x) => x.status === 201)).toHaveLength(2);
    const left = (await owner.get('/api/batches')).body.find((b: { id: string }) => b.id === bt.id);
    expect(left.current).toBe(2);
  });
});

describe('jobs', () => {
  it('a retried status change is not applied twice, and cannot reveal another job', async () => {
    const t = (await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Clean pens', assigneeId: w.hand.id, dueAt: '2026-12-10T08:00:00Z' })).body;
    const other = (await manager.post('/api/tasks', { farmId: w.vol.id, title: 'Volta only', dueAt: '2026-12-10T08:00:00Z' })).body;
    const first = await hand.post(`/api/tasks/${t.id}/status`, { status: 'STARTED', clientId: 'status-1' });
    const again = await hand.post(`/api/tasks/${t.id}/status`, { status: 'STARTED', clientId: 'status-1' });
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(await prisma.taskEvent.count({ where: { taskId: t.id, toStatus: 'STARTED' } })).toBe(1);
    // Same clientId sent against a job on a farm the hand is not on: refused, not leaked.
    expect((await hand.post(`/api/tasks/${other.id}/status`, { status: 'STARTED', clientId: 'status-1' })).status).toBe(403);
  });
  it('two people moving the same job at once: one wins, the other is told to refresh', async () => {
    const t = (await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Fix fence', assigneeId: w.hand.id, dueAt: '2026-12-10T09:00:00Z' })).body;
    const r = await Promise.all([hand.post(`/api/tasks/${t.id}/status`, { status: 'STARTED' }), manager.post(`/api/tasks/${t.id}/status`, { status: 'STARTED' })]);
    // Whichever arrives second is refused: 409 if both read the job together, 400 if the first had already finished.
    expect(r.filter((x) => x.status === 200)).toHaveLength(1);
    expect(r.every((x) => [200, 400, 409].includes(x.status))).toBe(true);
    expect(await prisma.taskEvent.count({ where: { taskId: t.id, toStatus: 'STARTED' } })).toBe(1);
  });
  it('a cancelled repeating job stops making daily copies', async () => {
    const tpl = (await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Water goats', repeat: 'DAILY', dueAt: '2026-01-01T06:00:00Z' })).body;
    expect((await manager.post('/api/tasks/generate', { date: '2026-12-20' })).body.created).toBe(1);
    await manager.post(`/api/tasks/${tpl.id}/status`, { status: 'CANCELLED' });
    expect((await manager.post('/api/tasks/generate', { date: '2026-12-21' })).body.created).toBe(0);
  });
  it('many phones asking for today\'s jobs at once make each copy once', async () => {
    await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Collect eggs', repeat: 'DAILY', dueAt: '2026-01-01T07:30:00Z' });
    const r = await Promise.all([1, 2, 3, 4].map(() => manager.post('/api/tasks/generate', { date: '2026-12-22' })));
    expect(r.reduce((n, x) => n + x.body.created, 0)).toBe(1);
  });
  it("today's open jobs stay in the list after hundreds of old finished ones", async () => {
    const old = Array.from({ length: 520 }, (_, i) => ({
      organizationId: w.orgA.id, farmId: w.ash.id, createdById: w.hand.id, title: `Old job ${i}`, status: 'APPROVED' as const, dueAt: new Date(Date.UTC(2025, 0, 1) + i * 3600_000),
    }));
    await prisma.task.createMany({ data: old });
    const today = (await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Today job', dueAt: '2026-12-18T08:00:00Z' })).body;
    const list = (await owner.get('/api/tasks?topLevel=1')).body as { id: string; dueAt: string }[];
    expect(list.length).toBeLessThanOrEqual(500);
    expect(list.some((t) => t.id === today.id)).toBe(true);
    const due = list.map((t) => t.dueAt);
    expect([...due].sort()).toEqual(due); // still in due-date order
  });
});

describe('bad input gets a clear answer, not a crash', () => {
  it('junk numbers and dates in the address', async () => {
    expect((await owner.get('/api/animals?limit=abc&offset=-5')).status).toBe(200);
    expect((await owner.get('/api/deaths?from=not-a-date')).status).toBe(400);
    expect((await owner.get('/api/litters?to=nope')).status).toBe(400);
    expect((await owner.get(`/api/stats/species/${w.pigs.id}?from=xyz`)).status).toBe(400);
  });
  it('broken JSON is a 400', async () => {
    const r = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"username":');
    expect(r.status).toBe(400);
  });
  it('a missing organisation is a 404', async () => {
    const admin = as(await login('admin'));
    expect((await admin.post('/api/admin/organizations/nope/enter')).status).toBe(404);
  });
  it('health check reaches the database', async () => {
    expect((await request(app).get('/api/health')).body).toEqual({ ok: true });
  });
  it('answers are compressed for slow connections', async () => {
    const r = await owner.get('/api/tasks?topLevel=1').set('Accept-Encoding', 'gzip');
    expect(r.headers['content-encoding']).toBe('gzip');
  });
});
