// Demo data, clearly separate from real records: everything lives in an organisation called "DEMO Farms".
// Run: npm run db:seed. Sign in as demo-owner / demo-manager / demo-hand with password "demo-password".
// Creates the system administrator from ADMIN_USERNAME / ADMIN_PASSWORD if both are set.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const d = (s: string) => new Date(s + 'T00:00:00Z');

async function main() {
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
    await prisma.user.upsert({
      where: { username: process.env.ADMIN_USERNAME.toLowerCase() }, update: {},
      create: { name: 'System administrator', username: process.env.ADMIN_USERNAME.toLowerCase(), role: 'SYSTEM_ADMIN', passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 10) },
    });
  }
  if (await prisma.organization.findFirst({ where: { name: 'DEMO Farms' } })) return console.log('Demo data already there');
  const hash = await bcrypt.hash('demo-password', 10);
  const org = await prisma.organization.create({ data: { name: 'DEMO Farms' } });
  const o = { organizationId: org.id };
  const [ash, vol, eas] = await Promise.all([
    prisma.farm.create({ data: { ...o, name: 'Ashanti Farm', location: 'Near Kumasi' } }),
    prisma.farm.create({ data: { ...o, name: 'Volta Farm', location: 'Near Ho' } }),
    prisma.farm.create({ data: { ...o, name: 'Eastern Farm', location: 'Near Koforidua' } }),
  ]);
  const owner = await prisma.user.create({ data: { ...o, name: 'Uncle (demo)', username: 'demo-owner', role: 'OWNER', passwordHash: hash, canEditAnimals: true, canManageTasks: true } });
  await prisma.user.create({ data: { ...o, name: 'Kwame (demo manager)', username: 'demo-manager', role: 'MANAGER', passwordHash: hash, farmAccess: { create: [{ farmId: ash.id }, { farmId: vol.id }] } } });
  const hand = await prisma.user.create({ data: { ...o, name: 'John (demo farm hand)', username: 'demo-hand', role: 'FARM_HAND', passwordHash: hash, farmAccess: { create: [{ farmId: ash.id }] } } });
  const pigs = await prisma.species.create({ data: { ...o, name: 'Pigs', singularName: 'Pig', youngName: 'Piglet' } });
  const chickens = await prisma.species.create({ data: { ...o, name: 'Chickens', singularName: 'Chicken', youngName: 'Chick', trackingMode: 'BATCH' } });
  const goats = await prisma.species.create({ data: { ...o, name: 'Goats', singularName: 'Goat', youngName: 'Kid' } });
  await prisma.species.create({ data: { ...o, name: 'Cattle', singularName: 'Cow', youngName: 'Calf' } });

  const a = (farmId: string, speciesId: string, tag: string, name: string, sex: 'FEMALE' | 'MALE', birthDate?: string, motherId?: string, fatherId?: string) =>
    prisma.animal.create({ data: { ...o, farmId, speciesId, tag, name, sex, birthDate: birthDate ? d(birthDate) : null, motherId, fatherId } });
  const esi = await a(ash.id, pigs.id, 'S-002', 'Esi', 'FEMALE', '2021-03-10');
  const kofi = await a(ash.id, pigs.id, 'B-003', 'Kofi', 'MALE', '2022-01-15');
  const yaw = await a(ash.id, pigs.id, 'B-007', 'Yaw', 'MALE', '2022-06-01');
  const ama = await a(ash.id, pigs.id, 'S-014', 'Ama', 'FEMALE', '2024-02-04', esi.id, kofi.id);
  const akosua = await a(ash.id, pigs.id, 'S-021', 'Akosua', 'FEMALE', '2024-05-20');
  const abena = await a(vol.id, pigs.id, 'S-031', 'Abena', 'FEMALE', '2023-11-02');

  const litter = async (farmId: string, motherId: string, fatherId: string, bornOn: string, bornAlive: number, deaths: [string, string][]) => {
    const l = await prisma.litter.create({ data: { ...o, farmId, speciesId: pigs.id, motherId, fatherId, bornOn: d(bornOn), bornAlive, recordedById: hand.id } });
    for (const [diedOn, cause] of deaths) await prisma.deathRecord.create({ data: { ...o, farmId, speciesId: pigs.id, litterId: l.id, diedOn: d(diedOn), cause, recordedById: hand.id } });
  };
  await litter(ash.id, ama.id, kofi.id, '2026-11-12', 11, [['2026-11-13', 'Crushed by mother'], ['2026-11-15', 'Weak at birth']]);
  await litter(ash.id, ama.id, yaw.id, '2026-06-03', 10, [['2026-06-09', 'Diarrhoea']]);
  await litter(ash.id, akosua.id, yaw.id, '2026-11-28', 8, []);
  await litter(vol.id, abena.id, kofi.id, '2026-12-02', 9, [['2026-12-04', 'Weak at birth']]);

  await a(ash.id, goats.id, 'G-008', 'Adjoa', 'FEMALE', '2023-04-01');
  await a(ash.id, goats.id, 'G-001', 'Kwesi', 'MALE', '2022-09-01');
  const broilers = await prisma.batch.create({ data: { ...o, farmId: eas.id, speciesId: chickens.id, name: 'Broilers Dec 2026', startCount: 500, arrivedOn: d('2026-12-01') } });
  await prisma.deathRecord.create({ data: { ...o, farmId: eas.id, speciesId: chickens.id, batchId: broilers.id, count: 12, diedOn: d('2026-12-05'), cause: 'Heat' } });

  const [maize, soy, cassava] = await Promise.all(['Maize', 'Soybeans', 'Cassava'].map((name) => prisma.cropType.create({ data: { ...o, name } })));
  const f1 = await prisma.field.create({ data: { ...o, farmId: ash.id, name: 'Field 1, by the road', sizeHectares: 4 } });
  const f2 = await prisma.field.create({ data: { ...o, farmId: vol.id, name: 'River field', sizeHectares: 2.5 } });
  await prisma.planting.create({ data: { ...o, fieldId: f1.id, cropTypeId: maize.id, plantedOn: d('2026-10-01'), expectedHarvest: d('2027-01-20') } });
  await prisma.planting.create({ data: { ...o, fieldId: f2.id, cropTypeId: cassava.id, plantedOn: d('2026-05-01'), expectedHarvest: d('2027-03-01') } });
  void soy;

  for (const [title, time] of [['Feed the pigs', '07:00'], ['Fill chicken water', '11:00']] as const) {
    await prisma.task.create({ data: { ...o, farmId: ash.id, title, assigneeId: hand.id, createdById: owner.id, repeat: 'DAILY', dueAt: new Date(`2026-01-01T${time}:00Z`) } });
  }
  console.log('Demo data created');
}

main().finally(() => prisma.$disconnect());
