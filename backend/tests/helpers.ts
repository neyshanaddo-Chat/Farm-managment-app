import bcrypt from 'bcryptjs';
import request from 'supertest';
import { prisma } from '../src/db.js';
import { createApp } from '../src/app.js';

export const app = createApp();

export async function wipe() {
  const tables = ['TaskEvent', 'Task', 'Planting', 'Field', 'CropType', 'DeathRecord', 'Animal', 'Litter', 'Batch', 'Species', 'FarmAccess', 'AuditLog', 'User', 'Farm', 'Organization'];
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of tables) await prisma.$executeRawUnsafe(`DELETE FROM \`${t}\``);
  await prisma.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
}

export async function login(username: string, password = 'password123') {
  const res = await request(app).post('/api/auth/login').send({ username, password });
  if (res.status !== 200) throw new Error(`login failed for ${username}: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token as string;
}

/** Two organisations. Org A: owner, three farms, a manager on farms 1 and 2, a farm hand on farm 1. Org B: owner and one farm. */
export async function world() {
  await wipe();
  const hash = await bcrypt.hash('password123', 4);
  await prisma.user.create({ data: { name: 'Admin', username: 'admin', role: 'SYSTEM_ADMIN', passwordHash: hash } });
  const orgA = await prisma.organization.create({ data: { name: 'Uncle farms' } });
  const orgB = await prisma.organization.create({ data: { name: 'Other business' } });
  const [ash, vol, eas] = await Promise.all(['Ashanti Farm', 'Volta Farm', 'Eastern Farm'].map((name) => prisma.farm.create({ data: { name, organizationId: orgA.id } })));
  const other = await prisma.farm.create({ data: { name: 'Other farm', organizationId: orgB.id } });
  await prisma.user.create({ data: { name: 'Uncle', username: 'owner', role: 'OWNER', organizationId: orgA.id, passwordHash: hash } });
  await prisma.user.create({ data: { name: 'Kwame', username: 'manager', role: 'MANAGER', organizationId: orgA.id, passwordHash: hash, farmAccess: { create: [{ farmId: ash.id }, { farmId: vol.id }] } } });
  const hand = await prisma.user.create({ data: { name: 'John', username: 'hand', role: 'FARM_HAND', organizationId: orgA.id, passwordHash: hash, farmAccess: { create: [{ farmId: ash.id }] } } });
  await prisma.user.create({ data: { name: 'Other owner', username: 'otherowner', role: 'OWNER', organizationId: orgB.id, passwordHash: hash } });
  const pigs = await prisma.species.create({ data: { organizationId: orgA.id, name: 'Pigs', singularName: 'Pig', youngName: 'Piglet' } });
  const chickens = await prisma.species.create({ data: { organizationId: orgA.id, name: 'Chickens', singularName: 'Chicken', trackingMode: 'BATCH' } });
  return { orgA, orgB, ash, vol, eas, other, hand, pigs, chickens };
}

export const as = (token: string) => ({
  get: (url: string) => request(app).get(url).set('Authorization', `Bearer ${token}`),
  post: (url: string, body?: object) => request(app).post(url).set('Authorization', `Bearer ${token}`).send(body ?? {}),
  patch: (url: string, body?: object) => request(app).patch(url).set('Authorization', `Bearer ${token}`).send(body ?? {}),
});
