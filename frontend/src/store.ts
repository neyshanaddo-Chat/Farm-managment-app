// What the phone keeps for when there is no signal: records waiting to be sent, and the last records it loaded.
import { api, ApiError } from './api';

export type QueueItem = { id: string; path: string; body: Record<string, unknown>; createdAt: string; userId?: string; error?: string };
const QUEUE = 'farm_offline_queue', CACHE = 'farm_last_records';
export const readQueue = (): QueueItem[] => { try { return JSON.parse(localStorage.getItem(QUEUE) || '[]'); } catch { return []; } };
const writeQueue = (q: QueueItem[]) => localStorage.setItem(QUEUE, JSON.stringify(q));
export const addToQueue = (item: QueueItem) => writeQueue([...readQueue(), item]);
export const dropFromQueue = (id: string) => writeQueue(readQueue().filter((x) => x.id !== id));

// Only these calls carry a clientId the server checks, so only these can be retried without making duplicates.
// A new person's password must never be stored on the phone, so /users is not here.
export const canKeep = (path: string) => /^\/(farms|animals|litters|deaths|batches|crops\/fields|crops\/plantings|tasks)$|^\/tasks\/[^/]+\/status$/.test(path);

let sending = false;
/** Sends this person's waiting records in order. Returns how many went. A record the server refuses stays, with the reason. */
export async function sendQueue(userId?: string): Promise<number> {
  if (sending) return 0;
  sending = true;
  let sent = 0;
  try {
    for (const item of readQueue().filter((x) => !x.userId || x.userId === userId)) {
      try {
        await api(item.path, { method: 'POST', body: JSON.stringify(item.body) });
        dropFromQueue(item.id); sent++;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status === 401 || e.status >= 500) break; // no signal or server trouble: try again later
        writeQueue(readQueue().map((x) => (x.id === item.id ? { ...x, error: e.message } : x)));
      }
    }
  } finally { sending = false; }
  return sent;
}

type Saved<T> = { userId: string; scopes: Record<string, { at: string; data: T }> };
const readSaved = <T,>(): Saved<T> | null => { try { return JSON.parse(localStorage.getItem(CACHE) || 'null'); } catch { return null; } };
export function saveRecords<T>(userId: string, scope: string, data: T) {
  const old = readSaved<T>();
  try {
    localStorage.setItem(CACHE, JSON.stringify({ userId, scopes: { ...(old?.userId === userId ? old.scopes : {}), [scope]: { at: new Date().toISOString(), data } } }));
  } catch { localStorage.removeItem(CACHE); } // storage full: work without the saved copy rather than break
}
export const savedRecords = <T,>(scope: string) => readSaved<T>()?.scopes[scope] ?? null;
export const forgetRecords = () => localStorage.removeItem(CACHE);
