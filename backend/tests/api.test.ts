import { beforeAll, describe, expect, it } from 'vitest';
import { as, login, world } from './helpers.js';

let w: Awaited<ReturnType<typeof world>>;
let owner: ReturnType<typeof as>, manager: ReturnType<typeof as>, hand: ReturnType<typeof as>, outsider: ReturnType<typeof as>, admin: ReturnType<typeof as>;

beforeAll(async () => {
  w = await world();
  owner = as(await login('owner'));
  manager = as(await login('manager'));
  hand = as(await login('hand'));
  outsider = as(await login('otherowner'));
  admin = as(await login('admin'));
});

describe('sign in', () => {
  it('rejects a wrong password', async () => {
    const { app } = await import('./helpers.js');
    const { default: request } = await import('supertest');
    expect((await request(app).post('/api/auth/login').send({ username: 'owner', password: 'nope' })).status).toBe(401);
  });
  it('rejects requests without a token', async () => {
    const { app } = await import('./helpers.js');
    const { default: request } = await import('supertest');
    expect((await request(app).get('/api/farms')).status).toBe(401);
  });
  it('returns the signed-in person with their farms', async () => {
    const me = await manager.get('/api/auth/me');
    expect(me.body.role).toBe('MANAGER');
    expect(me.body.farmIds.sort()).toEqual([w.ash.id, w.vol.id].sort());
  });
});

describe('farms and permissions', () => {
  it('owner sees all farms, manager only assigned farms, hand only theirs', async () => {
    expect((await owner.get('/api/farms')).body).toHaveLength(3);
    expect((await manager.get('/api/farms')).body.map((f: { name: string }) => f.name).sort()).toEqual(['Ashanti Farm', 'Volta Farm']);
    expect((await hand.get('/api/farms')).body.map((f: { name: string }) => f.name)).toEqual(['Ashanti Farm']);
  });
  it('manager cannot open a farm they are not on, even by id', async () => {
    expect((await manager.get(`/api/farms/${w.eas.id}`)).status).toBe(403);
  });
  it('another business cannot see this farm at all', async () => {
    expect((await outsider.get(`/api/farms/${w.ash.id}`)).status).toBe(404);
  });
  it('only the owner can add and archive farms; archived farms leave the list but keep history', async () => {
    expect((await manager.post('/api/farms', { name: 'Sneaky' })).status).toBe(403);
    const f = await owner.post('/api/farms', { name: 'Northern Farm', location: 'Tamale' });
    expect(f.status).toBe(201);
    expect((await owner.post(`/api/farms/${f.body.id}/archive`)).body.archivedAt).toBeTruthy();
    expect((await owner.get('/api/farms')).body).toHaveLength(3);
    expect((await owner.get('/api/farms?includeArchived=1')).body).toHaveLength(4);
  });
  it('a retried offline farm or field upload is saved once', async () => {
    const a = await owner.post('/api/farms', { name: 'Retry Farm', clientId: 'off-farm-1' });
    const b = await owner.post('/api/farms', { name: 'Retry Farm', clientId: 'off-farm-1' });
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.id).toBe(a.body.id);
    const f1 = await owner.post('/api/crops/fields', { farmId: a.body.id, name: 'Plot A', clientId: 'off-field-1' });
    const f2 = await owner.post('/api/crops/fields', { farmId: a.body.id, name: 'Plot A', clientId: 'off-field-1' });
    expect([f1.status, f2.status]).toEqual([201, 200]);
    expect(f2.body.id).toBe(f1.body.id);
    await owner.post(`/api/farms/${a.body.id}/archive`, {});
  });
  it('owner can add an animal type without code changes', async () => {
    const r = await owner.post('/api/species', { name: 'Rabbits', singularName: 'Rabbit', youngName: 'Kit' });
    expect(r.status).toBe(201);
    expect((await manager.post('/api/species', { name: 'Ducks', singularName: 'Duck' })).status).toBe(403);
  });
  it('manager can add a farm hand to their own farm but not to others or as a manager', async () => {
    expect((await manager.post('/api/users', { name: 'Ama', username: 'ama', password: 'password123', role: 'FARM_HAND', farmIds: [w.ash.id] })).status).toBe(201);
    expect((await manager.post('/api/users', { name: 'Yaw', username: 'yaw', password: 'password123', role: 'FARM_HAND', farmIds: [w.eas.id] })).status).toBe(403);
    expect((await manager.post('/api/users', { name: 'Efua', username: 'efua', password: 'password123', role: 'MANAGER', farmIds: [w.ash.id] })).status).toBe(403);
  });
  it('owner cannot reach platform administration', async () => {
    expect((await owner.get('/api/admin/organizations')).status).toBe(403);
    expect((await admin.get('/api/admin/organizations')).body).toHaveLength(2);
  });
});

describe('animals, births, family and deaths', () => {
  let sow: string, boar: string, litterId: string;
  it('adds parents and checks their sex and type', async () => {
    sow = (await owner.post('/api/animals', { farmId: w.ash.id, speciesId: w.pigs.id, tag: 'S-014', name: 'Ama', sex: 'FEMALE', birthDate: '2024-02-04' })).body.id;
    boar = (await owner.post('/api/animals', { farmId: w.ash.id, speciesId: w.pigs.id, tag: 'B-003', name: 'Kofi', sex: 'MALE' })).body.id;
    expect(sow && boar).toBeTruthy();
    const bad = await owner.post('/api/animals', { farmId: w.ash.id, speciesId: w.pigs.id, tag: 'X-1', motherId: boar });
    expect(bad.status).toBe(400);
  });
  it('records a litter, tags two piglets, and links them to both parents', async () => {
    const r = await hand.post('/api/litters', { farmId: w.ash.id, speciesId: w.pigs.id, motherId: sow, fatherId: boar, bornOn: '2026-11-12', bornAlive: 11, stillborn: 1, offspring: [{ tag: 'P-0412', sex: 'MALE' }, { tag: 'P-0413', sex: 'FEMALE' }] });
    expect(r.status).toBe(201);
    litterId = r.body.id;
    expect(r.body.offspring).toHaveLength(2);
    const piglet = (await owner.get(`/api/animals/${r.body.offspring[0].id}`)).body;
    expect(piglet.mother.tag).toBe('S-014');
    expect(piglet.father.tag).toBe('B-003');
  });
  it('does not save the same offline birth twice', async () => {
    const body = { farmId: w.ash.id, speciesId: w.pigs.id, motherId: sow, bornOn: '2026-06-03', bornAlive: 10, clientId: 'phone-1-litter-7' };
    const a = await hand.post('/api/litters', body);
    const b = await hand.post('/api/litters', body);
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.id).toBe(a.body.id);
  });
  it('records deaths of a tagged piglet and of untagged piglets from the litter', async () => {
    const lit = (await owner.get(`/api/litters/${litterId}`)).body;
    expect((await hand.post('/api/deaths', { animalId: lit.offspring[0].id, diedOn: '2026-11-13', cause: 'Crushed by mother' })).status).toBe(201);
    expect((await hand.post('/api/deaths', { litterId, count: 1, diedOn: '2026-11-15', cause: 'Weak at birth' })).status).toBe(201);
    expect((await hand.post('/api/deaths', { litterId, count: 50, diedOn: '2026-11-15' })).status).toBe(400);
    const piglet = (await owner.get(`/api/animals/${lit.offspring[0].id}`)).body;
    expect(piglet.status).toBe('DEAD');
  });
  it("shows the mother's litters and how many of her young died", async () => {
    const ama = (await owner.get(`/api/animals/${sow}`)).body;
    expect(ama.littersAsMother).toHaveLength(2);
    expect(ama.offspringSummary).toMatchObject({ litters: 2, bornAlive: 21, died: 2 });
    expect(ama.offspring).toHaveLength(2);
  });
  it('ranks parents by how many of their young die', async () => {
    const r = (await owner.get(`/api/stats/deaths-by-parent?speciesId=${w.pigs.id}&months=60`)).body;
    const all = (await owner.get('/api/stats/deaths-by-parent?months=60')).body;
    expect(all.parents.length).toBeGreaterThanOrEqual(r.parents.length);
    expect(all.parents[0].species.name).toBeTruthy();
    const mum = r.parents.find((p: { parent: { tag: string } }) => p.parent.tag === 'S-014');
    expect(mum).toMatchObject({ role: 'MOTHER', litters: 2, bornAlive: 21, died: 2 });
    expect(r.totalDied).toBe(2);
  });
  it('counts pigs alive: tagged animals plus untagged young', async () => {
    const r = (await owner.get(`/api/stats/species/${w.pigs.id}?from=2026-01-01`)).body;
    // sow + boar + 1 living tagged piglet = 3 tagged; untagged: (11-2-1) + 10 = 18
    expect(r.tagged).toBe(3);
    expect(r.untaggedYoung).toBe(18);
    expect(r.total).toBe(21);
    expect(r.births).toBe(21);
    expect(r.deaths).toBe(2);
  });
  it('farm-only and all-farms views differ', async () => {
    await owner.post('/api/animals', { farmId: w.vol.id, speciesId: w.pigs.id, tag: 'S-031', sex: 'FEMALE' });
    expect((await owner.get(`/api/stats/species/${w.pigs.id}?farmId=${w.vol.id}`)).body.total).toBe(1);
    expect((await owner.get(`/api/stats/species/${w.pigs.id}`)).body.total).toBe(22);
  });
  it('hand cannot see animals on farms they are not on; outsiders get not found', async () => {
    const volPig = (await owner.get(`/api/animals?farmId=${w.vol.id}`)).body.items[0];
    expect(volPig.species.name).toBe(w.pigs.name);
    expect(volPig.farm.id).toBe(w.vol.id);
    expect((await hand.get(`/api/animals/${volPig.id}`)).status).toBe(403);
    expect((await outsider.get(`/api/animals/${sow}`)).status).toBe(404);
    expect((await hand.get('/api/animals')).body.items.every((a: { farmId: string }) => a.farmId === w.ash.id)).toBe(true);
  });
  it('tracks chicken batches by count', async () => {
    const b = await manager.post('/api/batches', { farmId: w.ash.id, speciesId: w.chickens.id, name: 'Broilers Dec', startCount: 500, arrivedOn: '2026-12-01' });
    expect(b.status).toBe(201);
    expect((await hand.post('/api/deaths', { batchId: b.body.id, count: 12, diedOn: '2026-12-05' })).status).toBe(201);
    expect((await owner.get(`/api/stats/species/${w.chickens.id}`)).body.total).toBe(488);
  });
});

describe('crops', () => {
  it('owner adds crop type, manager adds a field and planting, then harvest', async () => {
    const maize = (await owner.post('/api/crops/types', { name: 'Maize' })).body;
    const field = await manager.post('/api/crops/fields', { farmId: w.ash.id, name: 'Field 2', sizeHectares: 3.5 });
    expect(field.status).toBe(201);
    const p = await manager.post('/api/crops/plantings', { fieldId: field.body.id, cropTypeId: maize.id, plantedOn: '2026-04-01' });
    expect(p.status).toBe(201);
    const h = await manager.patch(`/api/crops/plantings/${p.body.id}`, { harvestedOn: '2026-08-10', harvestQuantity: 4200, harvestUnit: 'kg' });
    expect(h.body.harvestUnit).toBe('kg');
    expect((await hand.post('/api/crops/fields', { farmId: w.ash.id, name: 'Nope' })).status).toBe(403);
  });
});

describe('tasks', () => {
  it('manager assigns, hand starts and completes, approval is needed, manager approves', async () => {
    const t = await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Clean pig housing', assigneeId: w.hand.id, needsApproval: true, dueAt: new Date().toISOString() });
    expect(t.status).toBe(201);
    expect((await hand.post(`/api/tasks/${t.body.id}/status`, { status: 'APPROVED' })).status).toBe(400);
    expect((await hand.post(`/api/tasks/${t.body.id}/status`, { status: 'STARTED', clientId: 'ev-1' })).body.status).toBe('STARTED');
    expect((await hand.post(`/api/tasks/${t.body.id}/status`, { status: 'STARTED', clientId: 'ev-1' })).status).toBe(200);
    expect((await hand.post(`/api/tasks/${t.body.id}/status`, { status: 'COMPLETED' })).body.status).toBe('SUBMITTED_FOR_APPROVAL');
    expect((await manager.post(`/api/tasks/${t.body.id}/status`, { status: 'APPROVED' })).body.status).toBe('APPROVED');
    const detail = (await owner.get(`/api/tasks/${t.body.id}`)).body;
    expect(detail.events.map((e: { toStatus: string }) => e.toStatus)).toEqual(['ASSIGNED', 'STARTED', 'SUBMITTED_FOR_APPROVAL', 'APPROVED']);
  });
  it('hand only sees their own jobs and cannot create jobs', async () => {
    await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Someone else', dueAt: new Date().toISOString() });
    const mine = (await hand.get('/api/tasks')).body;
    expect(mine.every((t: { assigneeId: string }) => t.assigneeId === w.hand.id)).toBe(true);
    expect((await hand.post('/api/tasks', { farmId: w.ash.id, title: 'x' })).status).toBe(403);
  });
  it('delegated sub-jobs roll up to the parent', async () => {
    const parent = (await owner.post('/api/tasks', { farmId: w.ash.id, title: 'Clean all pig pens', dueAt: '2026-12-15T08:00:00Z' })).body;
    const a = (await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Section A', parentId: parent.id, assigneeId: w.hand.id, dueAt: '2026-12-15T08:00:00Z' })).body;
    await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Section B', parentId: parent.id, dueAt: '2026-12-15T08:00:00Z' });
    await hand.post(`/api/tasks/${a.id}/status`, { status: 'STARTED' });
    await hand.post(`/api/tasks/${a.id}/status`, { status: 'COMPLETED' });
    const list = (await owner.get('/api/tasks?date=2026-12-15&topLevel=1')).body;
    expect(list.find((t: { id: string }) => t.id === parent.id).progress).toEqual({ total: 2, done: 1 });
  });
  it('makes each day\'s copy of a repeating job once', async () => {
    await manager.post('/api/tasks', { farmId: w.ash.id, title: 'Feed the pigs', repeat: 'DAILY', dueAt: '2026-01-01T07:00:00Z', assigneeId: w.hand.id });
    expect((await manager.post('/api/tasks/generate', { date: '2026-12-16' })).body.created).toBe(1);
    expect((await manager.post('/api/tasks/generate', { date: '2026-12-16' })).body.created).toBe(0);
    const day = (await hand.get('/api/tasks?date=2026-12-16')).body;
    expect(day.find((t: { title: string }) => t.title === 'Feed the pigs')).toMatchObject({ dueAt: '2026-12-16T07:00:00.000Z' });
  });
  it('overview totals', async () => {
    const o = (await owner.get('/api/stats/overview')).body;
    expect(o.farms).toBe(3);
    expect(o.livestock.find((l: { name: string }) => l.name === 'Pigs').total).toBe(22);
  });
});

describe('records with no farm yet', () => {
  const list = async () => (await owner.get('/api/farms/unassigned')).body as { kind: string; id: string; name: string }[];
  const made: Record<string, string> = {};
  it('an owner can save every kind of record without a farm', async () => {
    const before = (await owner.get(`/api/stats/species/${w.pigs.id}`)).body.total;
    const save = async (key: string, path: string, body: object) => { const r = await owner.post(path, body); expect(r.status, path).toBe(201); expect(r.body.farmId ?? null).toBeNull(); made[key] = r.body.id; };
    await save('sow', '/api/animals', { speciesId: w.pigs.id, tag: 'NF-1', sex: 'FEMALE' });
    await save('birth', '/api/litters', { speciesId: w.pigs.id, motherId: made.sow, bornOn: '2026-12-01', bornAlive: 3, offspring: [{ tag: 'NF-2' }] });
    await save('death', '/api/deaths', { litterId: made.birth, count: 1, diedOn: '2026-12-02' });
    await save('loose', '/api/litters', { speciesId: w.pigs.id, bornOn: '2026-12-03', bornAlive: 2 });
    await save('group', '/api/batches', { speciesId: w.chickens.id, name: 'NF birds', startCount: 5, arrivedOn: '2026-12-01' });
    await save('field', '/api/crops/fields', { name: 'NF field' });
    const person = await owner.post('/api/users', { name: 'New Hand', username: 'newhand', password: 'password123', role: 'FARM_HAND' });
    expect(person.status).toBe(201); made.person = person.body.id;
    await save('job', '/api/tasks', { title: 'NF job', repeat: 'DAILY', dueAt: '2026-01-01T07:00:00Z', assigneeId: made.person });
    await owner.post('/api/tasks/generate', { date: '2026-12-20' });
    expect((await owner.get(`/api/stats/species/${w.pigs.id}`)).body.total).toBe(before + 1 + 1 + 1 + 2);
    expect((await list()).map((x) => x.kind).sort()).toEqual(['animal', 'animal', 'batch', 'field', 'litter', 'person', 'task']);
  });
  it('managers, farm hands and other businesses cannot see them or save without a farm', async () => {
    expect((await manager.get('/api/animals')).body.items.some((a: { tag: string }) => a.tag.startsWith('NF'))).toBe(false);
    expect((await manager.get(`/api/animals/${made.sow}`)).status).toBe(404);
    expect((await manager.post('/api/animals', { speciesId: w.pigs.id, tag: 'NF-9' })).status).toBe(400);
    expect((await manager.patch(`/api/animals/${made.sow}`, { farmId: w.ash.id })).status).toBe(404);
    expect((await hand.post('/api/litters', { speciesId: w.pigs.id, bornOn: '2026-12-01', bornAlive: 1 })).status).toBe(400);
    expect((await manager.get('/api/farms/unassigned')).body).toEqual([]);
    expect((await outsider.get('/api/farms/unassigned')).body).toEqual([]);
    expect((await manager.get('/api/tasks?date=2026-12-20')).body.some((t: { title: string }) => t.title === 'NF job')).toBe(false);
  });
  it('a job with no farm still reaches the person it was given to', async () => {
    const worker = as(await login('newhand'));
    const jobs = (await worker.get('/api/tasks?date=2026-12-20')).body;
    expect(jobs.map((t: { title: string }) => t.title)).toEqual(['NF job']);
    expect((await worker.post(`/api/tasks/${jobs[0].id}/status`, { status: 'STARTED' })).status).toBe(200);
  });
  it('a birth is listed by itself once its mother has died', async () => {
    const sow = (await owner.post('/api/animals', { speciesId: w.pigs.id, tag: 'NF-D', sex: 'FEMALE' })).body.id;
    const birth = (await owner.post('/api/litters', { speciesId: w.pigs.id, motherId: sow, bornOn: '2026-12-04', bornAlive: 1 })).body.id;
    expect((await list()).some((x) => x.id === birth)).toBe(false);
    await owner.post('/api/deaths', { animalId: sow, diedOn: '2026-12-05' });
    expect((await list()).some((x) => x.id === birth)).toBe(true);
    expect((await list()).some((x) => x.id === sow)).toBe(false);
    await owner.post(`/api/farms/${w.eas.id}/assign`, { items: [{ kind: 'animal', id: sow }] }); // the birth and the death follow
    expect((await list()).some((x) => x.id === birth)).toBe(false);
  });
  it('only the owner can put them on a farm, and what belongs with them follows', async () => {
    const items = (await list()).map(({ kind, id }) => ({ kind, id }));
    expect((await manager.post(`/api/farms/${w.ash.id}/assign`, { items })).status).toBe(403);
    expect((await outsider.post(`/api/farms/${w.ash.id}/assign`, { items })).status).toBe(404);
    expect((await owner.post(`/api/farms/${w.eas.id}/assign`, { items: items.filter((x) => x.kind === 'task') })).status).toBe(400); // the worker is not on that farm
    expect((await owner.post(`/api/farms/${w.eas.id}/assign`, { items })).status).toBe(200);
    expect(await list()).toEqual([]);
    const { prisma } = await import('../src/db.js');
    for (const n of [await prisma.animal.count({ where: { farmId: null } }), await prisma.litter.count({ where: { farmId: null } }), await prisma.deathRecord.count({ where: { farmId: null } }), await prisma.task.count({ where: { farmId: null } })]) expect(n).toBe(0);
    expect((await as(await login('newhand')).get('/api/farms')).body.map((f: { id: string }) => f.id)).toEqual([w.eas.id]);
    // A record already on a farm is not moved.
    await owner.post(`/api/farms/${w.ash.id}/assign`, { items: [{ kind: 'animal', id: made.sow }] });
    expect((await owner.get(`/api/animals/${made.sow}`)).body.farmId).toBe(w.eas.id);
  });
});

describe('password reset codes', () => {
  const use = async (username: string, code: string, newPassword: string) => {
    const { app } = await import('./helpers.js');
    const { default: request } = await import('supertest');
    return request(app).post('/api/auth/reset-with-code').send({ username, code, newPassword });
  };
  const person = async (username: string) => (await owner.get('/api/users')).body.find((u: { username: string }) => u.username === username);

  it('an owner can make a code for a worker, which works once and never shows the password', async () => {
    const r = await owner.post(`/api/users/${w.hand.id}/reset-code`);
    expect(r.status).toBe(200);
    expect(r.body.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect((await login('hand')).length).toBeGreaterThan(0); // the old password works until the code is used
    expect((await use('hand', 'WRONGXYZ', 'brand-new-1')).status).toBe(400);
    expect((await use('nobody', r.body.code, 'brand-new-1')).body.error).toBe((await use('hand', 'WRONGXYZ', 'brand-new-1')).body.error);
    expect((await use('hand', r.body.code, 'short')).status).toBe(400);
    const typed = `${r.body.code.slice(0, 4)}-${r.body.code.slice(4)}`.toLowerCase();
    const ok = await use('HAND', typed, 'brand-new-1');
    expect(ok.status).toBe(200);
    expect(JSON.stringify(ok.body)).not.toMatch(/hash/i);
    expect((await as(ok.body.token).get('/api/auth/me')).body.username).toBe('hand');
    await expect(login('hand')).rejects.toThrow();
    await login('hand', 'brand-new-1');
    expect((await use('hand', r.body.code, 'brand-new-2')).status).toBe(400);
  });
  it('a newer code replaces the old one, and an expired code is refused', async () => {
    const { prisma } = await import('../src/db.js');
    const first = (await owner.post(`/api/users/${w.hand.id}/reset-code`)).body.code, second = (await owner.post(`/api/users/${w.hand.id}/reset-code`)).body.code;
    expect((await use('hand', first, 'brand-new-3')).status).toBe(400);
    await prisma.user.update({ where: { id: w.hand.id }, data: { resetCodeExpiresAt: new Date(Date.now() - 1000) } });
    expect((await use('hand', second, 'brand-new-3')).status).toBe(400);
  });
  it('only the right people can make codes', async () => {
    const boss = await person('owner');
    expect((await manager.post(`/api/users/${w.hand.id}/reset-code`)).status).toBe(403);
    expect((await hand.post(`/api/users/${w.hand.id}/reset-code`)).status).toBe(403);
    expect((await outsider.post(`/api/users/${w.hand.id}/reset-code`)).status).toBe(404);
    expect((await owner.post(`/api/users/${boss.id}/reset-code`)).status).toBe(403);
    const me = (await admin.get('/api/auth/me')).body;
    expect((await admin.post(`/api/users/${me.id}/reset-code`)).status).toBe(404);
  });
  it('the administrator sees each business owner and can reset them', async () => {
    const orgs = (await admin.get('/api/admin/organizations')).body;
    const boss = orgs.find((o: { name: string }) => o.name === 'Uncle farms').users;
    expect(boss).toHaveLength(1);
    expect(Object.keys(boss[0]).sort()).toEqual(['id', 'name', 'username']);
    const r = await admin.post(`/api/users/${boss[0].id}/reset-code`);
    expect((await use('owner', r.body.code, 'owner-new-1')).status).toBe(200);
    await login('owner', 'owner-new-1');
  });
});
