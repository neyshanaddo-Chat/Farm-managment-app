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
export type Farm = { id: string; name: string; location?: string | null; notes?: string | null; animalCount?: number; workerCount?: number };
export type Species = { id: string; name: string; singularName?: string; youngName?: string | null; trackingMode?: string };
export type Animal = { id: string; tag?: string; name?: string | null; species?: Ref; speciesId?: string; sex?: string | null; breed?: string | null; birthDate?: string | null; status?: string; farm?: Ref; farmId?: string; mother?: Parent | null; father?: Parent | null; notes?: string | null; createdAt?: string };
export type Litter = { id: string; farmId?: string; speciesId?: string; species?: Ref; farm?: Ref; bornOn: string; bornAlive: number; stillborn?: number; died?: number; stillAlive?: number; mother?: Parent | null; father?: Parent | null; notes?: string | null; createdAt?: string };
export type Death = { id: string; farmId?: string; speciesId?: string; diedOn: string; cause?: string | null; count?: number; animal?: Parent | null; litter?: { id: string; bornOn?: string } | null; batch?: Ref | null; notes?: string | null; createdAt?: string };
export type Batch = { id: string; farmId?: string; name: string; startCount?: number; current: number; died?: number; arrivedOn?: string; speciesId: string };
export type CropType = { id: string; name: string };
export type Planting = { id: string; fieldId?: string; cropTypeId?: string; cropType?: Ref | null; field?: { id: string; name: string; farmId?: string } | null; plantedOn: string; expectedHarvest?: string | null; harvestedOn?: string | null; harvestQuantity?: number | string | null; harvestUnit?: string | null; createdAt?: string };
export type Field = { id: string; farmId?: string; name: string; sizeHectares?: number | string | null; soil?: string | null; plantings?: Planting[] };
export type Task = { id: string; title: string; description?: string | null; location?: string | null; status: string; needsApproval?: boolean; priority?: string; dueAt?: string | null; updatedAt?: string; assignee?: Ref | null; farm?: Ref };
export type Person = { id: string; name: string; username: string; role: string; phone?: string | null; farmIds?: string[] };
export type Overview = { farms: number; workers: number; tasksToday: { total: number; done: number; inProgress: number; completionRate: number | null }; overdueTasks: number; livestock: { speciesId?: string; name: string; total: number; tagged: number; untaggedYoung: number; inBatches: number }[] };
export type SpeciesStats = { total: number; tagged: number; untaggedYoung: number; inBatches: number; openBatches: number; births: number; litters: number; deaths: number };
export type ParentStats = { averageDeathRate: number | null; parents: { species?: Ref; parent: Parent; role: string; litters: number; bornAlive: number; died: number; deathRate: number | null; aboveAverage: boolean }[] };

export async function signIn(username: string, password: string) {
  const r = await api<{ token: string; user: User }>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
  token.set(r.token);
  return r.user;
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
