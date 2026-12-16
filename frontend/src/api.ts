const BASE = (import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:3000/api')).replace(/\/$/, '');
const KEY = 'farm_token';
export const token = { get: () => localStorage.getItem(KEY), set: (v: string) => localStorage.setItem(KEY, v), clear: () => localStorage.removeItem(KEY) };
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Throws ApiError when the server answers with a problem, and TypeError when it could not be reached. */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (token.get()) headers.set('Authorization', `Bearer ${token.get()}`);
  const r = await fetch(BASE + path, { ...options, headers });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, b.error || `Request failed (${r.status})`);
  return b as T;
}

type Ref = { id: string; name: string };
export type Parent = { id: string; tag?: string; name?: string | null };
export type User = { id: string; name: string; username: string; role: string; organizationId?: string | null; organization?: Ref | null; permissions?: { canRecordBirths?: boolean; canRecordDeaths?: boolean; canEditAnimals?: boolean; canManageTasks?: boolean } };
export type Farm = { id: string; name: string; location?: string | null; notes?: string | null; archivedAt?: string | null; animalCount?: number; workerCount?: number };
export type Species = { id: string; name: string; singularName?: string; youngName?: string | null; trackingMode?: string; archivedAt?: string | null };
export type Animal = { id: string; tag?: string; name?: string | null; species?: Ref; speciesId?: string; sex?: string | null; breed?: string | null; birthDate?: string | null; status?: string; farm?: Ref | null; farmId?: string | null; mother?: Parent | null; father?: Parent | null; notes?: string | null; createdAt?: string };
export type Litter = { id: string; farmId?: string | null; speciesId?: string; species?: Ref; farm?: Ref | null; bornOn: string; bornAlive: number; stillborn?: number; died?: number; stillAlive?: number; mother?: Parent | null; father?: Parent | null; notes?: string | null; createdAt?: string };
export type Death = { id: string; farmId?: string | null; speciesId?: string; diedOn: string; cause?: string | null; count?: number; animal?: Parent | null; litter?: { id: string; bornOn?: string } | null; batch?: Ref | null; notes?: string | null; createdAt?: string };
export type Batch = { id: string; farmId?: string | null; name: string; startCount?: number; current: number; died?: number; arrivedOn?: string; speciesId: string };
export type CropType = { id: string; name: string; archivedAt?: string | null };
export type Planting = { id: string; fieldId?: string; cropTypeId?: string; cropType?: Ref | null; field?: { id: string; name: string; farmId?: string | null } | null; plantedOn: string; expectedHarvest?: string | null; harvestedOn?: string | null; harvestQuantity?: number | string | null; harvestUnit?: string | null; createdAt?: string };
export type Field = { id: string; farmId?: string | null; name: string; sizeHectares?: number | string | null; soil?: string | null; archivedAt?: string | null; plantings?: Planting[] };
export type Task = { id: string; title: string; description?: string | null; location?: string | null; status: string; needsApproval?: boolean; priority?: string; dueAt?: string | null; updatedAt?: string; templateId?: string | null; assignee?: Ref | null; farmId?: string | null; farm?: Ref | null };
/** A record that belongs to no farm yet. */
export type Loose = { kind: 'animal' | 'batch' | 'litter' | 'field' | 'task' | 'person'; id: string; name: string; type?: string };
export type Person = { id: string; name: string; username: string; role: string; phone?: string | null; farmIds?: string[] };
export type Overview = { farms: number; workers: number; tasksToday: { total: number; done: number; inProgress: number; completionRate: number | null }; overdueTasks: number; livestock: { speciesId?: string; name: string; total: number; tagged: number; untaggedYoung: number; inBatches: number }[] };
export type SpeciesStats = { total: number; tagged: number; untaggedYoung: number; inBatches: number; openBatches: number; births: number; litters: number; deaths: number };
export type ParentStats = { averageDeathRate: number | null; parents: { species?: Ref; parent: Parent; role: string; litters: number; bornAlive: number; died: number; deathRate: number | null; aboveAverage: boolean }[] };

export async function signIn(username: string, password: string) {
  const r = await api<{ token: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  token.set(r.token);
  return r.user;
}

/** Adds up deaths by parent from birth records, for when a removed farm has to be left out of the server's figures. */
export function deathsByParent(litters: Litter[]): ParentStats {
  const since = new Date(); since.setUTCMonth(since.getUTCMonth() - 12);
  const rows = new Map<string, ParentStats['parents'][number]>(); let born = 0, dead = 0;
  for (const l of litters.filter((x) => new Date(x.bornOn) >= since)) {
    const died = l.died ?? 0; born += l.bornAlive; dead += died;
    for (const [parent, role] of [[l.mother, 'MOTHER'], [l.father, 'FATHER']] as const) {
      if (!parent) continue;
      const r = rows.get(parent.id) ?? { species: l.species, parent, role, litters: 0, bornAlive: 0, died: 0, deathRate: null, aboveAverage: false };
      r.litters++; r.bornAlive += l.bornAlive; r.died += died; rows.set(parent.id, r);
    }
  }
  const averageDeathRate = born ? dead / born : null;
  return { averageDeathRate, parents: [...rows.values()].map((r) => { const deathRate = r.bornAlive ? r.died / r.bornAlive : null; return { ...r, deathRate, aboveAverage: deathRate !== null && averageDeathRate !== null && deathRate > averageDeathRate }; }).sort((a, b) => (b.deathRate ?? 0) - (a.deathRate ?? 0)) };
}

/** Chooses a new password with a one-time code, and signs in. */
export async function resetWithCode(username: string, code: string, newPassword: string) {
  const r = await api<{ token: string; user: User }>('/auth/reset-with-code', { method: 'POST', body: JSON.stringify({ username, code, newPassword }) });
  token.set(r.token);
}

// Repeating jobs are templates: the backend makes each day's copies when asked, so ask when the app opens.
// Farm hands may not create jobs, and a failure here must not stop the records loading.
let jobsMadeFor = '';
export async function makeTodaysJobs(again = false) {
  const date = new Date().toISOString().slice(0, 10);
  if (jobsMadeFor === date && !again) return;
  jobsMadeFor = date;
  try { await api('/tasks/generate', { method: 'POST', body: JSON.stringify({ date }) }); } catch { jobsMadeFor = ''; }
}
