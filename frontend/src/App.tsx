import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowLeft, BarChart3, Bell, Building2, CalendarDays, Check, ClipboardCheck, Coins, Home, Layers, LogOut, MapPin, Package, PawPrint, Plus, RefreshCw, Settings, Sprout as SproutIcon, KeyRound, Tractor, Trash2, Users, Warehouse, Wheat, WifiOff } from 'lucide-react';
import { api, ApiError, deathsByParent, makeTodaysJobs, resetWithCode, signIn, token, type Animal, type Batch, type CropType, type Death, type Farm, type Field, type Litter, type Loose, type Overview, type ParentStats, type Person, type Planting, type Species, type SpeciesStats, type Task, type User } from './api';
import { addToQueue, canKeep, dropFromQueue, forgetRecords, readQueue, savedRecords, saveRecords, sendQueue, type QueueItem } from './store';
import { AlertArt, AnimalArt, AnimalsArt, ArtDefs, BarnArt, ClipboardArt, CropArt, Landscape, LayersArt, MoreArt, PeopleArt, ReportArt } from './Art';
import { day, Donut, Empty, Known, MonthBars, num, Panel, Records, Row, SearchBox, Sheet, Table, Tile, today, type Rec } from './ui';
import { formTitle, parentLabel, RecordForm, type FormAsk } from './forms';

type Page = 'home' | 'farms' | 'farm' | 'animals' | 'species' | 'herd' | 'births' | 'deaths' | 'groups' | 'crops' | 'plantings' | 'fields' | 'harvests' | 'jobs' | 'people' | 'reports' | 'alerts' | 'more' | 'settings' | 'inventory' | 'equipment' | 'finances' | 'businesses';
type Route = { page: Page; type?: string; n: number };
type Data = { user: User; farms: Farm[]; overview: Overview | null; animals: Animal[]; animalTotal: number; tasks: Task[]; fields: Field[]; species: Species[]; cropTypes: CropType[]; litters: Litter[]; deaths: Death[]; batches: Batch[]; people: Person[]; plantings: Planting[]; parents: ParentStats | null; removed?: Removed; loose?: Loose[] };
type Removed = { farms: Farm[]; species: Species[]; cropTypes: CropType[]; fields: Field[] };
const noneRemoved: Removed = { farms: [], species: [], cropTypes: [], fields: [] };
/** A question asked before anything is removed. `undo` is the call that brings it back, where the server has one. */
type Removal = { title: string; text: string; choices: { label: string; quiet?: boolean; done: string; run: () => Promise<unknown>; undo?: () => Promise<unknown>; then?: () => void }[] };
/** Someone who needs a new password. The code is shown once, here; the password itself is never shown to anyone. */
type Reset = { id: string; name: string; username: string; code?: string };
const split = <T extends { archivedAt?: string | null }>(l: T[]) => [l.filter((x) => !x.archivedAt), l.filter((x) => x.archivedAt)] as const;
const post = (path: string, body: object = {}, method = 'POST') => api(path, { method, body: JSON.stringify(body) });

const pageTitle: Record<Page, string> = { home: 'Dashboard', farms: 'My Farms', farm: 'Farm', animals: 'Animals', species: 'Animals', herd: 'Herd & Breeding', births: 'Births', deaths: 'Deaths', groups: 'Groups', crops: 'Crops', plantings: 'Planting Records', fields: 'Fields', harvests: 'Harvests', jobs: 'Today’s Work', people: 'People', reports: 'Reports', alerts: 'Alerts', more: 'More', settings: 'Settings', inventory: 'Inventory', equipment: 'Equipment', finances: 'Finances', businesses: 'Farm businesses' };
const roleName: Record<string, string> = { SYSTEM_ADMIN: 'System administrator', OWNER: 'Owner', MANAGER: 'Farm manager', FARM_HAND: 'Farm hand' };
// These have no backend yet, so the app says so instead of showing pretend figures.
const notBuilt: Partial<Record<Page, string>> = { inventory: 'Feed, seed and medicine stock can’t be recorded yet.', equipment: 'Tractors, pumps and tools can’t be recorded yet.', finances: 'Money in and money out can’t be recorded yet.' };
const OPEN = ['ASSIGNED', 'STARTED', 'PAUSED', 'REJECTED'];
const jobGroup = (s: string) => (['STARTED', 'PAUSED'].includes(s) ? 'doing' : ['COMPLETED', 'APPROVED', 'SUBMITTED_FOR_APPROVAL'].includes(s) ? 'done' : s === 'CANCELLED' ? 'gone' : 'todo');
const isLate = (t: Task) => !!t.dueAt && OPEN.includes(t.status) && new Date(t.dueAt) < new Date();
const has = (q: string, ...words: (string | null | undefined)[]) => words.join(' ').toLowerCase().includes(q.trim().toLowerCase());
const DAY = 86400000;
/** The colours used for alerts. Red: critical. Orange: needs attention. Green: okay for now. */
type Level = 'bad' | 'warn' | 'ok';
const levelName: Record<Level, string> = { bad: 'Critical', warn: 'Needs attention', ok: 'Okay for now' };
const Dot = ({ level = 'warn', label }: { level?: Level; label?: string }) => <i className={`dot ${level}`} role={label ? 'img' : undefined} aria-label={label} title={label} aria-hidden={label ? undefined : true} />;
const NoFarm = () => <span className="flag"><Dot /> No farm yet</span>;
const looseWord: Record<Loose['kind'], string> = { animal: 'Animal', batch: 'Group', litter: 'Birth', field: 'Field', task: 'Job', person: 'Person' };
const why = (e: unknown, other: string) => (e instanceof TypeError ? 'No connection. Please try again.' : e instanceof Error ? e.message : other);

export default function App() {
  const [status, setStatus] = useState<'signedOut' | 'loading' | 'ready' | 'unreachable'>(token.get() ? 'loading' : 'signedOut');
  const [data, setData] = useState<Data | null>(null), [savedAt, setSavedAt] = useState('');
  const [farmId, setFarmId] = useState('all'), [route, setRoute] = useState<Route>({ page: 'home', n: 0 });
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; undo?: () => Promise<unknown> } | null>(null), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false);
  const [form, setForm] = useState<FormAsk | null>(null), [formError, setFormError] = useState(''), [animal, setAnimal] = useState<Animal | null>(null), [removal, setRemoval] = useState<Removal | null>(null), [reset, setReset] = useState<Reset | null>(null), [withCode, setWithCode] = useState(false), [placing, setPlacing] = useState<Loose[] | null>(null);
  const [online, setOnline] = useState(navigator.onLine), [queue, setQueue] = useState<QueueItem[]>(readQueue), [refreshKey, setRefreshKey] = useState(0);
  const [query, setQuery] = useState(''), [jobTab, setJobTab] = useState('todo'), [movingJob, setMovingJob] = useState('');
  const turn = useRef(0);
  const refresh = () => setRefreshKey((x) => x + 1), say = (text: string, bad = false) => setNotice({ text, bad });

  // The phone's own Back button works too: every page change is a step in the browser history.
  useEffect(() => {
    history.replaceState({ page: 'home', n: 0 }, '');
    const back = (e: PopStateEvent) => { setRoute((e.state as Route) ?? { page: 'home', n: 0 }); setForm(null); setAnimal(null); setRemoval(null); setReset(null); setPlacing(null); setQuery(''); };
    addEventListener('popstate', back); return () => removeEventListener('popstate', back);
  }, []);
  const go = (page: Page, type?: string) => { const r = { page, type, n: route.n + 1 }; history.pushState(r, ''); setRoute(r); setQuery(''); scrollTo(0, 0); };
  const back = () => (route.n ? history.back() : go('home'));

  const load = useCallback(async () => {
    if (!token.get()) return;
    const mine = ++turn.current;
    setLoading(true);
    const showSaved = () => { const s = savedRecords<Data>(farmId); if (s) { setData(s.data); setSavedAt(s.at); setStatus('ready'); } else setStatus((x) => (x === 'ready' ? x : 'unreachable')); };
    try {
      const user = await api<User>('/auth/me');
      if (user.role === 'SYSTEM_ADMIN' && !user.organizationId) {
        setData({ user, farms: [], overview: null, animals: [], animalTotal: 0, tasks: [], fields: [], species: [], cropTypes: [], litters: [], deaths: [], batches: [], people: [], plantings: [], parents: null });
        setStatus('ready'); return;
      }
      await makeTodaysJobs();
      const q = farmId === 'all' ? '' : `&farmId=${encodeURIComponent(farmId)}`, get = <T,>(path: string) => api<T>(path + (path.includes('?') ? q : q.replace('&', '?')));
      const canSeePeople = user.role !== 'FARM_HAND';
      const r = await Promise.allSettled([
        api<Farm[]>('/farms?includeArchived=1'), get<Overview>('/stats/overview'), get<{ items: Animal[]; total: number }>('/animals?limit=500'), get<Task[]>('/tasks?topLevel=1'),
        get<Field[]>('/crops/fields?includeArchived=1'), api<Species[]>('/species?includeArchived=1'), api<CropType[]>('/crops/types?includeArchived=1'), get<Litter[]>('/litters?limit=500'), get<Death[]>('/deaths?limit=500'),
        get<Batch[]>('/batches'), canSeePeople ? api<Person[]>('/users') : Promise.resolve([]), get<Planting[]>('/crops/plantings'), get<ParentStats>('/stats/deaths-by-parent?months=12'),
        user.role === 'OWNER' || user.role === 'SYSTEM_ADMIN' ? api<Loose[]>('/farms/unassigned') : Promise.resolve([]),
      ] as const);
      if (mine !== turn.current) return;
      let failed = r.filter((x) => x.status === 'rejected').length;
      if (failed === r.length) { showSaved(); return; }
      const or = <T,>(x: PromiseSettledResult<T>, other: T) => (x.status === 'fulfilled' ? x.value : other);
      const found = or(r[2], { items: [], total: 0 });
      // Removed things are only put away: the server still lists and counts their records, so the app leaves them out here.
      const [farms, goneFarms] = split(or(r[0], [])), [fields, goneFields] = split(or(r[4], [])), [species, goneSpecies] = split(or(r[5], [])), [cropTypes, goneCrops] = split(or(r[6], []));
      if (goneFarms.some((f) => f.id === farmId)) { setFarmId('all'); return; }
      const gone = new Set([...goneFarms, ...goneFields, ...goneSpecies, ...goneCrops].map((x) => x.id)), here = (...ids: (string | null | undefined)[]) => !ids.some((id) => id && gone.has(id));
      let overview = or<Overview | null>(r[1], null), parents = or<ParentStats | null>(r[12], null);
      const animals = found.items.filter((x) => here(x.farmId ?? x.farm?.id, x.speciesId ?? x.species?.id)), litters = or(r[7], []).filter((x) => here(x.farmId, x.speciesId ?? x.species?.id));
      if (farmId === 'all' && goneFarms.length) {
        parents = deathsByParent(litters);
        if (overview) try {
          const extra = await Promise.all(goneFarms.map((f) => api<Overview>(`/stats/overview?farmId=${encodeURIComponent(f.id)}`)));
          overview = { ...overview, livestock: overview.livestock.map((x) => extra.reduce((sum, o) => less(sum, o.livestock.find((y) => y.name === x.name)), x)) };
        } catch { overview = null; failed++; } // better no totals than wrong ones
        if (mine !== turn.current) return;
      }
      const next: Data = { user, farms, overview, animals, animalTotal: found.total - found.items.length + animals.length, tasks: or(r[3], []).filter((x) => here(x.farmId ?? x.farm?.id)), fields: fields.filter((x) => here(x.farmId)).map((x) => ({ ...x, plantings: x.plantings?.filter((p) => here(p.cropTypeId)) })), species, cropTypes, litters,
        deaths: or(r[8], []).filter((x) => here(x.farmId, x.speciesId)), batches: or(r[9], []).filter((x) => here(x.farmId, x.speciesId)), people: or<Person[]>(r[10], []), plantings: or(r[11], []).filter((x) => here(x.fieldId ?? x.field?.id, x.field?.farmId, x.cropTypeId)), parents, loose: or<Loose[]>(r[13], []), removed: { farms: goneFarms, species: goneSpecies, cropTypes: goneCrops, fields: goneFields.filter((x) => here(x.farmId)) } };
      setData(next); setSavedAt(''); setStatus('ready');
      if (failed) say(`${failed} part${failed > 1 ? 's' : ''} of your records didn’t load. Tap refresh to try again.`, true); else saveRecords(user.id, farmId, next);
    } catch (e) {
      if (mine !== turn.current) return;
      if (e instanceof ApiError && e.status === 401) { token.clear(); forgetRecords(); setData(null); setStatus('signedOut'); say('Please sign in again.', true); } else showSaved();
    } finally { if (mine === turn.current) setLoading(false); }
  }, [farmId]);
  useEffect(() => { void load(); }, [load, refreshKey]);

  const userId = data?.user.id;
  const sync = useCallback(async () => {
    if (!token.get() || !userId) return;
    const sent = await sendQueue(userId); setQueue(readQueue());
    if (sent) { say(`${sent} saved record${sent > 1 ? 's' : ''} sent.`); refresh(); }
  }, [userId]);
  useEffect(() => { if (userId && navigator.onLine && readQueue().length) void sync(); }, [userId, sync]);
  useEffect(() => {
    const on = () => { setOnline(true); refresh(); void sync(); }, off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off); return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, [sync]);
  useEffect(() => { if (!notice || notice.bad) return; const t = setTimeout(() => setNotice(null), notice.undo ? 15000 : 6000); return () => clearTimeout(t); }, [notice]);

  /** Saves to the server, or keeps the record on this device when there is no signal. Returns whether it was sent. */
  async function send(path: string, body: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST') {
    const payload = method === 'POST' ? { ...body, clientId: crypto.randomUUID() } : body, mayKeep = method === 'POST' && canKeep(path);
    const keep = () => { addToQueue({ id: crypto.randomUUID(), path, body: payload, createdAt: new Date().toISOString(), userId }); setQueue(readQueue()); say('Saved on this device. It will be sent when you are back online.'); return false; };
    if (!navigator.onLine) { if (mayKeep) return keep(); throw new Error('Connect to the internet to save this.'); }
    try { await api(path, { method, body: JSON.stringify(payload) }); } catch (e) {
      if (e instanceof TypeError && mayKeep) return keep(); // it never got through, so keep it under the same clientId
      throw new Error(why(e, 'Could not save this.'));
    }
    if (path === '/tasks' && body.repeat) await makeTodaysJobs(true);
    say('Saved.'); refresh(); return true;
  }
  // Sends when it really happened, so a job finished without signal keeps its true time. The screen changes straight away.
  async function moveJob(t: Task, to: string) {
    setMovingJob(t.id);
    try {
      const at = new Date().toISOString(), sent = await send(`/tasks/${t.id}/status`, { status: to, happenedAt: at });
      const now = to === 'COMPLETED' && t.needsApproval ? 'SUBMITTED_FOR_APPROVAL' : to;
      setData((d) => d && { ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, status: now, updatedAt: at } : x)) });
      if (to === 'STARTED') setJobTab('doing');
      if (sent) setNotice(null);
    } catch (e) { say(why(e, 'Could not update the job.'), true); } finally { setMovingJob(''); }
  }
  /** Removing needs a connection: the server has no safe way to accept it twice. */
  async function remove(c: Removal['choices'][number]) {
    setBusy(true); setFormError('');
    try { await c.run(); setRemoval(null); c.then?.(); setNotice({ text: c.done, undo: c.undo }); refresh(); } catch (e) { setFormError(e instanceof TypeError ? 'Connect to the internet to do this.' : why(e, 'Could not do this.')); } finally { setBusy(false); }
  }
  async function bringBack(undo: () => Promise<unknown>) { try { await undo(); say('Brought back.'); refresh(); } catch (e) { say(why(e, 'Could not bring it back.'), true); } }
  async function makeCode(r: Reset) {
    setBusy(true); setFormError('');
    try { const { code } = await api<{ code: string }>(`/users/${r.id}/reset-code`, { method: 'POST', body: '{}' }); setReset({ ...r, code: `${code.slice(0, 4)}-${code.slice(4)}` }); }
    catch (e) { setReset(r); setFormError(e instanceof TypeError ? 'Connect to the internet to do this.' : why(e, 'Could not make a code.')); } finally { setBusy(false); }
  }
  async function submitCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const d = new FormData(e.currentTarget), v = (k: string) => String(d.get(k) ?? '');
    if (v('newPassword') !== v('again')) return say('The two passwords are not the same.', true);
    setBusy(true); setNotice(null);
    try { await resetWithCode(v('username').trim(), v('code').trim(), v('newPassword')); forgetRecords(); setWithCode(false); setStatus('loading'); refresh(); } catch (err) { say(err instanceof TypeError ? 'Connect to the internet to do this.' : why(err, 'Could not change your password.'), true); } finally { setBusy(false); }
  }
  async function place(items: Loose[], farm: Farm) {
    setBusy(true); setFormError('');
    try { await post(`/farms/${farm.id}/assign`, { items: items.map(({ kind, id }) => ({ kind, id })) }); setPlacing(null); say(items.length === 1 ? `${items[0].name} is now on ${farm.name}.` : `${items.length} records are now on ${farm.name}.`); refresh(); }
    catch (e) { setFormError(e instanceof TypeError ? 'Connect to the internet to do this.' : why(e, 'Could not save this.')); } finally { setBusy(false); }
  }
  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const d = new FormData(e.currentTarget); setBusy(true); setNotice(null);
    try { await signIn(String(d.get('username')).trim(), String(d.get('password'))); setStatus('loading'); refresh(); } catch (err) { say(why(err, 'Sign-in failed.'), true); } finally { setBusy(false); }
  }
  function logout() {
    const waiting = readQueue().filter((x) => x.userId === userId).length;
    if (waiting && !confirm(`${waiting} record(s) have not been sent yet. They stay on this device until you sign in again. Sign out?`)) return;
    token.clear(); forgetRecords(); location.reload();
  }
  const closeForm = useCallback(() => setForm(null), []), closeAnimal = useCallback(() => setAnimal(null), []), closeRemoval = useCallback(() => setRemoval(null), []), closeReset = useCallback(() => setReset(null), []), closePlacing = useCallback(() => setPlacing(null), []);

  const toast = notice && <div className={`notice ${notice.bad ? 'bad' : ''}`} role="status">{notice.text}{notice.undo && <button className="undo" onClick={() => void bringBack(notice.undo!)}>Undo</button>}<button className="dismiss" onClick={() => setNotice(null)} aria-label="Dismiss">×</button></div>;
  if (status !== 'ready' || !data) return <div className="gate"><ArtDefs /><div className="gate-art"><Landscape variant={2} /></div><div className="gate-card"><img className="gate-logo" src="/pitchfork-icon.svg" alt="" /><h1>Farm Management Platform</h1>
    {status === 'loading' && <div className="loading" role="status"><i /><i /><i /><span>Loading your records…</span></div>}
    {status === 'unreachable' && <><p>We can’t reach your records, and this device has no saved copy yet.</p><button className="primary big" onClick={() => { setStatus('loading'); refresh(); }}><RefreshCw size={18} /> Try again</button><button className="link" onClick={logout}>Sign out</button></>}
    {status === 'signedOut' && withCode && <form onSubmit={submitCode}>{toast}<p className="hint">Type the code you were given, then choose a password only you know.</p><label className="form-field"><span>Username</span><input name="username" required autoComplete="username" autoCapitalize="none" /></label><label className="form-field"><span>Code</span><input name="code" required autoComplete="one-time-code" autoCapitalize="characters" /></label><label className="form-field"><span>New password (8 characters or more)</span><input name="newPassword" type="password" required minLength={8} autoComplete="new-password" /></label><label className="form-field"><span>New password again</span><input name="again" type="password" required minLength={8} autoComplete="new-password" /></label><button className="primary big" disabled={busy}>{busy ? 'Saving…' : 'Save and sign in'}</button><button type="button" className="link" onClick={() => { setNotice(null); setWithCode(false); }}>Back to sign in</button></form>}
    {status === 'signedOut' && !withCode && <form onSubmit={login}>{toast}<label className="form-field"><span>Username</span><input name="username" required autoComplete="username" autoCapitalize="none" /></label><label className="form-field"><span>Password</span><input name="password" type="password" required autoComplete="current-password" /></label><button className="primary big" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button><button type="button" className="link" onClick={() => { setNotice(null); setWithCode(true); }}>First time, or forgot your password?</button></form>}
  </div></div>;

  const { user, farms, overview, animals, species, cropTypes, litters, deaths, batches, people, fields, plantings } = data;
  const owner = user.role === 'OWNER' || user.role === 'SYSTEM_ADMIN', manager = owner || user.role === 'MANAGER', perm = user.permissions ?? {};
  const can = { births: manager || !!perm.canRecordBirths, deaths: manager || !!perm.canRecordDeaths, animals: manager || !!perm.canEditAnimals, jobs: manager || !!perm.canManageTasks };
  const adminOnly = user.role === 'SYSTEM_ADMIN' && !user.organizationId, page: Page = adminOnly ? 'businesses' : route.page;
  const farm = farms.find((f) => f.id === farmId), scopeName = farm?.name ?? 'All Farms', kind = species.find((s) => s.id === route.type), today0 = today();
  const myQueue = queue.filter((x) => !x.userId || x.userId === user.id), stuck = myQueue.filter((x) => x.error);
  // Job steps still waiting on this device are shown as done here, even after the app is closed and opened again.
  const tasks = data.tasks.map((t) => myQueue.filter((x) => x.path === `/tasks/${t.id}/status` && !x.error).reduce((x, item) => ({ ...x, status: item.body.status === 'COMPLETED' && t.needsApproval ? 'SUBMITTED_FOR_APPROVAL' : String(item.body.status), updatedAt: item.createdAt }), t));
  const late = tasks.filter(isLate), toApprove = can.jobs ? tasks.filter((t) => t.status === 'SUBMITTED_FOR_APPROVAL') : [];
  // ---------- what needs a look, by colour ----------
  const loose = data.loose ?? [], looseIds = new Set(loose.map((x) => x.id)), canAdd = farms.length > 0 || owner;
  const askPlace = (items: Loose[]) => { setFormError(''); setAnimal(null); setPlacing(items); };
  const untilHarvest = (p: Planting) => (p.expectedHarvest ? Math.round((Date.parse(p.expectedHarvest.slice(0, 10)) - Date.parse(today0)) / DAY) : null);
  const ripe = plantings.filter((p) => !p.harvestedOn && untilHarvest(p) !== null && untilHarvest(p)! <= 14), overripe = ripe.filter((p) => untilHarvest(p)! < 0), soon = ripe.filter((p) => untilHarvest(p)! >= 0);
  const serious = late.filter((t) => ['HIGH', 'URGENT'].includes(t.priority ?? '') || Date.now() - Date.parse(t.dueAt!) > DAY), lateToday = late.filter((t) => !serious.includes(t)), waiting = myQueue.filter((x) => !x.error);
  const counts: Record<Level, number> = { bad: stuck.length + serious.length, warn: toApprove.length + lateToday.length + loose.length + overripe.length, ok: waiting.length + soon.length };
  const attention = counts.bad + counts.warn, level: Level = counts.bad ? 'bad' : counts.warn ? 'warn' : 'ok';
  // ---------- removing ----------
  const gone = data.removed ?? noneRemoved, askRemove = (r: Removal) => { setFormError(''); setAnimal(null); setRemoval(r); };
  const putAway = (name: string, path: string, then?: () => void): Removal => ({ title: `Remove ${name}?`, text: `${name} and its records will leave your lists and totals. Nothing is deleted, and you can bring it back from Settings.`, choices: [{ label: 'Remove', done: `${name} removed.`, run: () => post(`${path}/archive`), undo: () => post(`${path}/restore`), then }] });
  const removeField = (f: Field): Removal => ({ ...putAway(f.name, ''), choices: [{ label: 'Remove', done: `${f.name} removed.`, run: () => post(`/crops/fields/${f.id}`, { archived: true }, 'PATCH'), undo: () => post(`/crops/fields/${f.id}`, { archived: false }, 'PATCH') }] });
  const removeAnimal = (a: Animal): Removal => ({ title: `Remove ${parentLabel(a)}?`, text: 'Use this for a mistake. It will leave your lists and totals, and the app can’t bring it back. Its tag number can’t be used again for this type of animal. If it was sold or died, record that instead.', choices: [{ label: 'Remove', done: `${parentLabel(a)} removed.`, run: () => post(`/animals/${a.id}/archive`) }] });
  const leaveAnimal = (a: Animal, status: 'SOLD' | 'TRANSFERRED'): Removal => { const word = status === 'SOLD' ? 'sold' : 'moved away'; return { title: `Mark ${parentLabel(a)} as ${word}?`, text: 'It stays in your records but is no longer counted as one of your animals.', choices: [{ label: `Yes, ${word}`, done: `${parentLabel(a)} marked as ${word}.`, run: () => post(`/animals/${a.id}`, { status }, 'PATCH'), undo: () => post(`/animals/${a.id}`, { status: 'ALIVE' }, 'PATCH') }] }; };
  const removeGroup = (b: Batch): Removal => ({ title: `Remove ${b.name}?`, text: `Its ${num(b.current)} animals will no longer be counted. Deaths already recorded are kept. The app can’t bring a group back.`, choices: [{ label: 'Remove', done: `${b.name} removed.`, run: () => post(`/batches/${b.id}/close`) }] });
  const removePerson = (p: Person): Removal => ({ title: `Remove ${p.name}?`, text: 'They won’t be able to sign in any more. The records they made are kept. The app can’t bring a person back, and their username can’t be used again.', choices: [{ label: 'Remove', done: `${p.name} removed.`, run: () => post(`/users/${p.id}/archive`) }] });
  const cancel = (id: string) => post(`/tasks/${id}/status`, { status: 'CANCELLED', clientId: crypto.randomUUID() });
  const removeJob = (t: Task): Removal => ({ title: `Remove “${t.title}”?`, text: t.templateId ? 'This job repeats. You can remove only this one, or stop it repeating as well. The app can’t bring it back.' : 'It will leave everyone’s list. The app can’t bring it back.', choices: [
    ...(t.templateId ? [{ label: 'Stop it repeating', done: 'Job removed. It won’t repeat any more.', run: async () => { await cancel(t.templateId!); await post(`/tasks/${t.templateId}`, { repeat: null }, 'PATCH'); await cancel(t.id); } }] : []),
    { label: t.templateId ? 'Remove only this one' : 'Remove', quiet: !!t.templateId, done: 'Job removed.', run: () => cancel(t.id) }] });
  const canReset = (p: Person) => p.id !== user.id && (['MANAGER', 'FARM_HAND'].includes(p.role) ? owner : p.role === 'OWNER' && user.role === 'SYSTEM_ADMIN');
  const askReset = (r: Reset) => { setFormError(''); setReset({ id: r.id, name: r.name, username: r.username }); };
  const resetButton = (p: Person) => canReset(p) && <button className="link reset" aria-label={`Reset password for ${p.name}`} onClick={() => askReset(p)}><KeyRound size={16} /> Reset password</button>;
  const removeLink = (label: string, r: Removal) => <button className="danger-link" onClick={() => askRemove(r)}><Trash2 size={18} /> {label}</button>;
  const openForm = (ask: FormAsk) => { setFormError(''); setForm(ask); };
  const farmName = (id?: string | null) => farms.find((f) => f.id === id)?.name, speciesName = (id?: string) => species.find((s) => s.id === id)?.name;
  const pickFarm = (id: string) => { setFarmId(id); go('farm'); };
  const add = (label: string, ask: FormAsk) => <button className="primary big add" onClick={() => openForm(ask)}><Plus size={20} /> {label}</button>;
  const scopePick = () => (farms.length > 1 ? <label className="scope"><MapPin size={18} /><span className="sr">Show records for</span><select aria-label="Show records for" value={farmId} onChange={(e) => setFarmId(e.target.value)}><option value="all">All Farms</option>{farms.map((f) => <option value={f.id} key={f.id}>{f.name}</option>)}</select></label> : <span className="scope"><MapPin size={18} />{farms[0]?.name ?? 'No farms yet'}</span>);

  const nav: [Page, string, typeof Home, Page[]?][] = adminOnly ? [['businesses', 'Farm businesses', Building2]] : [
    ['home', 'Dashboard', Home], ['farms', 'Farms', Warehouse, ['farm']], ['animals', 'Livestock', PawPrint, ['species', 'herd', 'births', 'deaths', 'groups']], ['crops', 'Crops', SproutIcon, ['plantings', 'fields', 'harvests']], ['jobs', 'Tasks & Jobs', ClipboardCheck],
    ...(manager ? [['people', 'People', Users] as [Page, string, typeof Home]] : []), ...(manager ? [['inventory', 'Inventory', Package], ['equipment', 'Equipment', Tractor], ['finances', 'Finances', Coins]] as [Page, string, typeof Home][] : []),
    ['reports', 'Reports', BarChart3], ['settings', 'Settings', Settings], ...(user.role === 'SYSTEM_ADMIN' ? [['businesses', 'Farm businesses', Building2] as [Page, string, typeof Home]] : []),
  ];
  const livestockSub: [Page, string][] = [['herd', 'Herd & breeding'], ['births', 'Births'], ['deaths', 'Deaths'], ['groups', 'Groups']];
  const tabs: [Page, string, typeof Home, Page[]][] = [['home', 'Home', Home, ['more', 'alerts', 'reports', 'people', 'settings', 'inventory', 'equipment', 'finances']], ['farms', 'Farms', Warehouse, ['farm']], ['animals', 'Animals', PawPrint, ['species', 'herd', 'births', 'deaths', 'groups']], ['crops', 'Crops', SproutIcon, ['plantings', 'fields', 'harvests']], ['jobs', 'Tasks', ClipboardCheck, []]];
  const hour = new Date().getHours(), hello = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${user.name.replace(/\s*\(.*\)/, '')}!`;
  const title = page === 'species' && kind ? kind.name : page === 'farm' ? scopeName : pageTitle[page];
  const scoped = ['species', 'herd', 'births', 'deaths', 'groups', 'crops', 'plantings', 'fields', 'harvests', 'jobs', 'reports', 'animals'].includes(page);
  const totalAnimals = overview?.livestock.reduce((n, x) => n + x.total, 0) ?? 0;

  // ---------- guided setup ----------
  const steps: { done: boolean; title: string; sub: string; art: ReactNode; ask: FormAsk }[] = [
    { done: farms.length > 0, title: 'Add your first farm', sub: 'Just a name. The rest can wait.', art: <BarnArt />, ask: { kind: 'farm' } },
    { done: species.length > 0, title: 'Choose the animals you keep', sub: 'Skip this if you only grow crops.', art: <AnimalsArt />, ask: { kind: 'species' } },
    { done: cropTypes.length > 0, title: 'Choose the crops you grow', sub: 'Skip this if you only keep animals.', art: <CropArt />, ask: { kind: 'cropType' } },
    { done: people.some((p) => p.id !== user.id), title: 'Add the people who work with you', sub: 'Each person gets their own sign-in.', art: <PeopleArt />, ask: { kind: 'person' } },
  ];
  const [setupHidden, hideSetup] = [localStorage.getItem('farm_setup_done') === user.id, () => { localStorage.setItem('farm_setup_done', user.id); refresh(); }];
  const nextStep = steps.findIndex((s) => !s.done), setup = owner && !savedAt && !setupHidden && nextStep >= 0 && <section className="panel setup"><header className="panel-head"><div><h2>{farms.length ? 'Finish setting up' : 'Let’s set up your farm'}</h2><p>{steps.filter((s) => s.done).length} of {steps.length} done. Everything here comes from you.</p></div>{farms.length > 0 && <button className="link" onClick={hideSetup}>Hide</button>}</header><ol>{steps.map((s, i) => <li key={s.title} className={s.done ? 'done' : i === nextStep ? 'next' : ''}><span className="step-art">{s.done ? <Check /> : s.art}</span><span className="grow"><b>{s.title}</b><small>{s.done ? 'Done' : s.sub}</small></span>{!s.done && <button className={i === nextStep ? 'primary' : 'secondary'} onClick={() => openForm(s.ask)}>Add</button>}</li>)}</ol></section>;
  // ---------- one labelled example per empty section ----------
  // Fixed pictures of what a record looks like. They are never saved, sent or counted, and go once there is a real record.
  const [examplesHidden, showExamples] = [localStorage.getItem('farm_examples_hidden') === user.id, (on: boolean) => { if (on) localStorage.removeItem('farm_examples_hidden'); else localStorage.setItem('farm_examples_hidden', user.id); refresh(); }];
  const example = (show: boolean, button: string, art: ReactNode, title: string, ...lines: string[]) => show && !query && !examplesHidden && <aside className="example" aria-label="Example, not a real record"><header><span className="job-now">Example</span><button className="link" onClick={() => showExamples(false)}>Hide examples</button></header><div className="example-body"><span className="row-art">{art}</span><span className="grow"><b>{title}</b>{lines.map((l) => <small key={l}>{l}</small>)}</span></div><p className="hint">This only shows how it will look. It isn’t saved or counted. Tap “{button}” to enter your own.</p></aside>;
  const looseType = (id: string) => [...animals, ...batches].some((x) => (x.speciesId ?? (x as Animal).species?.id) === id && looseIds.has(x.id)), looseCrop = (id: string) => plantings.some((p) => p.cropTypeId === id && !p.harvestedOn && !p.field?.farmId);
  const name = (text: ReactNode, marked: boolean) => (marked ? <>{text} <Dot label="Needs attention: no farm yet" /></> : text);
  const noFarm = <Empty art={<BarnArt />} title="No farms yet" action={owner ? add('Add a farm', { kind: 'farm' }) : undefined}>{owner ? 'Add your first farm to get started.' : 'The owner hasn’t given you a farm yet.'}</Empty>;

  // ---------- pieces used on more than one page ----------
  const inType = <T extends { speciesId?: string; species?: { id: string } }>(l: T[]) => (route.type ? l.filter((x) => (x.speciesId ?? x.species?.id) === route.type) : l);
  const typeFilter = species.length > 1 && <div className="chips" role="group" aria-label="Animal type"><button aria-pressed={!route.type} className={!route.type ? 'on' : ''} onClick={() => setType('')}>All types</button>{species.map((s) => <button key={s.id} aria-pressed={route.type === s.id} className={route.type === s.id ? 'on' : ''} onClick={() => setType(s.id)}>{s.name}</button>)}</div>;
  const setType = (type: string) => { const r = { ...route, type }; history.replaceState(r, ''); setRoute(r); };
  const jobButtons = (t: Task) => {
    const steps: [string, string, string][] = t.status === 'SUBMITTED_FOR_APPROVAL' ? (can.jobs && (owner || t.assignee?.id !== user.id) ? [['APPROVED', '✓ Approve', 'go'], ['REJECTED', '↩ Send back', 'wait']] : []) : t.status === 'ASSIGNED' ? [['STARTED', '▶ Start', 'go']] : t.status === 'STARTED' ? [['COMPLETED', '✓ Complete', 'go'], ['PAUSED', '❚❚ Pause', 'wait']] : t.status === 'PAUSED' ? [['STARTED', '▶ Carry on', 'go'], ['COMPLETED', '✓ Complete', 'plain']] : t.status === 'REJECTED' ? [['STARTED', '▶ Start again', 'go']] : [];
    return steps.length > 0 && <div className="job-buttons">{steps.map(([s, label, tone]) => <button key={s} className={`job-big ${tone}`} disabled={movingJob === t.id} onClick={() => void moveJob(t, s)}>{label}</button>)}</div>;
  };
  const jobWords: Record<string, string> = { ASSIGNED: 'Not started', STARTED: 'Working on it', PAUSED: 'Paused', COMPLETED: 'Done', SUBMITTED_FOR_APPROVAL: 'Waiting for approval', APPROVED: 'Approved', REJECTED: 'Needs more work' };
  const due = (t: Task) => (t.dueAt ? `${t.dueAt.slice(0, 10) === today0 ? 'Today' : day(t.dueAt)}, ${new Date(t.dueAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'No due time');
  const jobCard = (t: Task) => <article className="job-card" key={t.id}><header><span className={`job-now now-${t.status.toLowerCase()}`}>{jobWords[t.status] ?? t.status}</span>{isLate(t) && <span className="job-now late">Late</span>}{['HIGH', 'URGENT'].includes(t.priority ?? '') && <span className="job-now late">{t.priority === 'URGENT' ? 'Urgent' : 'High priority'}</span>}</header><b>{name(t.title, !t.farm && OPEN.includes(t.status))}</b>{t.description && <p>{t.description}</p>}<small>{[t.farm?.name ?? 'No farm yet', t.assignee?.name ?? 'Nobody assigned', due(t)].filter(Boolean).join(' · ')}</small>{jobButtons(t)}{can.jobs && OPEN.includes(t.status) && removeLink('Remove job', removeJob(t))}</article>;
  const months = <MonthBars births={litters.map((l) => ({ on: l.bornOn, n: l.bornAlive }))} deaths={deaths.map((d) => ({ on: d.diedOn, n: d.count ?? 1 }))} />;
  // Recent records, newest first, from what people really saved.
  const recent = [
    ...litters.map((l) => ({ id: l.id, at: l.createdAt, art: <AnimalArt name={l.species?.name} />, title: 'Birth recorded', sub: `${l.bornAlive} born alive${l.farm ? `, ${l.farm.name}` : ''}` })),
    ...deaths.map((d) => ({ id: d.id, at: d.createdAt, art: <AnimalArt name={speciesName(d.speciesId)} />, title: 'Death recorded', sub: `${d.animal ? parentLabel(d.animal) : d.batch?.name ?? `${d.count ?? 1} untagged young`}${farmName(d.farmId) ? `, ${farmName(d.farmId)}` : ''}` })),
    ...plantings.map((p) => ({ id: p.id, at: p.createdAt, art: <CropArt name={p.cropType?.name} />, title: `${p.cropType?.name ?? 'Crop'} planting`, sub: [p.field?.name, farmName(p.field?.farmId)].filter(Boolean).join(', ') })),
    ...tasks.filter((t) => jobGroup(t.status) === 'done').map((t) => ({ id: t.id, at: t.updatedAt, art: <ClipboardArt />, title: 'Job finished', sub: [t.title, t.farm?.name].filter(Boolean).join(', ') })),
  ].filter((x) => x.at).sort((a, b) => b.at!.localeCompare(a.at!)).slice(0, 5);
  const livestockRows = overview?.livestock.map((x) => <Row key={x.name} art={<AnimalArt name={x.name} />} title={x.name} value={num(x.total)} onClick={() => go('species', x.speciesId ?? species.find((s) => s.name === x.name)?.id)} />);
  const noTypes = <Empty art={<AnimalsArt />} title="No animals set up yet" action={owner ? add('Add an animal type', { kind: 'species' }) : undefined}>{owner ? 'Choose the animals you keep. You can add more at any time.' : 'The owner hasn’t added any animal types yet.'}</Empty>;
  const noCrops = <Empty art={<CropArt />} title="No crops set up yet" action={owner ? add('Add a crop', { kind: 'cropType' }) : undefined}>{owner ? 'Choose the crops you grow. You can add more at any time.' : 'The owner hasn’t added any crops yet.'}</Empty>;
  const dueToday = tasks.filter((t) => t.dueAt?.slice(0, 10) === today0 && t.status !== 'CANCELLED'), inGroup = (g: string) => dueToday.filter((t) => jobGroup(t.status) === g).length;
  const dayProgress = dueToday.length ? <Donut total={dueToday.length} done={inGroup('done')} inProgress={inGroup('doing')} /> : <Empty title="No jobs due today" action={can.jobs && canAdd ? <button className="secondary" onClick={() => openForm({ kind: 'job' })}><Plus size={16} /> Add a job</button> : undefined}>Today’s progress shows here once jobs are due.</Empty>;

  // ---------- pages ----------
  const herdRows: Rec[] = inType(animals).filter((a) => has(query, a.tag, a.name, a.species?.name, a.breed)).map((a) => ({ id: a.id, art: <AnimalArt name={a.species?.name} />, title: name(parentLabel(a), !a.farm && (a.status ?? 'ALIVE') === 'ALIVE'), lines: [[a.species?.name, a.sex === 'FEMALE' ? 'Female' : a.sex === 'MALE' ? 'Male' : 'Sex not recorded', a.status && a.status !== 'ALIVE' ? animalStatus(a) : ''].filter(Boolean).join(' · '), a.farm?.name ?? <NoFarm />], open: () => setAnimal(a),
    cells: [<b>{a.tag}</b>, <Known v={a.name} />, a.species?.name, <Known v={a.sex === 'FEMALE' ? 'Female' : a.sex === 'MALE' ? 'Male' : null} />, <Known v={parentLabel(a.mother)} />, <Known v={parentLabel(a.father)} />, a.farm?.name ?? <NoFarm />, animalStatus(a)] }));
  const birthRows: Rec[] = inType(litters).filter((l) => has(query, l.species?.name, l.mother?.tag, l.mother?.name, l.father?.tag, l.father?.name)).map((l) => ({ id: l.id, art: <AnimalArt name={l.species?.name} />, title: name(`${l.bornAlive} born alive`, !l.farm), lines: [`${day(l.bornOn)}${l.farm ? ` · ${l.farm.name}` : ''}`, `Mother: ${parentLabel(l.mother) ?? 'not recorded'}`, `Father: ${parentLabel(l.father) ?? 'not recorded'}`],
    cells: [day(l.bornOn), l.species?.name, <Known v={parentLabel(l.mother)} />, <Known v={parentLabel(l.father)} />, l.bornAlive, l.stillborn ?? 0, l.died ?? 0, l.stillAlive ?? '']}));
  const deathRows: Rec[] = inType(deaths).filter((d) => has(query, d.animal?.tag, d.animal?.name, d.cause, d.batch?.name)).map((d) => { const what = d.animal ? parentLabel(d.animal) : d.batch?.name ?? 'Untagged young'; return { id: d.id, art: <AnimalArt name={speciesName(d.speciesId)} />, title: what, lines: [`${day(d.diedOn)} · ${d.count ?? 1} died`, d.cause ?? 'Cause not recorded'], cells: [day(d.diedOn), what, <Known v={speciesName(d.speciesId)} />, d.count ?? 1, <Known v={d.cause} />, <Known v={farmName(d.farmId)} />] }; });
  const groupRows: Rec[] = inType(batches).map((b) => ({ id: b.id, art: <AnimalArt name={speciesName(b.speciesId)} />, title: name(b.name, !b.farmId), name: b.name, remove: manager ? () => askRemove(removeGroup(b)) : undefined, lines: [`${num(b.current)} alive now`, `Arrived ${day(b.arrivedOn) ?? 'date not recorded'}`, ...(b.farmId ? [] : [<NoFarm />])], cells: [<b>{b.name}</b>, speciesName(b.speciesId), farmName(b.farmId) ?? <NoFarm />, <Known v={day(b.arrivedOn)} />, <Known v={b.startCount} />, b.died ?? 0, b.current] }));
  const ofCrop = <T extends { cropTypeId?: string }>(l: T[]) => (route.type ? l.filter((p) => p.cropTypeId === route.type) : l), growing = ofCrop(plantings.filter((p) => !p.harvestedOn)), harvested = ofCrop(plantings.filter((p) => p.harvestedOn));
  const plantingRows: Rec[] = growing.map((p) => ({ id: p.id, art: <CropArt name={p.cropType?.name} />, title: name(p.cropType?.name, !p.field?.farmId), lines: [p.field?.name, `Planted ${day(p.plantedOn)}`, `Harvest due: ${day(p.expectedHarvest) ?? 'not set'}`], open: manager ? () => openForm({ kind: 'harvest', planting: p }) : undefined, cells: [<b>{p.cropType?.name}</b>, p.field?.name, farmName(p.field?.farmId) ?? <NoFarm />, day(p.plantedOn), <Known v={day(p.expectedHarvest)} none="Not set" />, manager ? <button className="secondary" onClick={() => openForm({ kind: 'harvest', planting: p })}>Record harvest</button> : 'Growing'] }));
  const amount = (p: Planting) => (p.harvestQuantity != null ? `${p.harvestQuantity} ${p.harvestUnit ?? ''}`.trim() : null);
  const harvestRows: Rec[] = harvested.map((p) => ({ id: p.id, art: <CropArt name={p.cropType?.name} />, title: p.cropType?.name, lines: [`${p.field?.name} · ${day(p.harvestedOn)}`, amount(p) ?? 'Amount not recorded'], cells: [<b>{p.cropType?.name}</b>, p.field?.name, <Known v={farmName(p.field?.farmId)} />, day(p.harvestedOn), <Known v={amount(p)} />] }));
  const fieldRows: Rec[] = fields.map((f) => { const crops = f.plantings?.map((p) => p.cropType?.name).filter(Boolean).join(', '); return { id: f.id, art: <CropArt name={f.plantings?.[0]?.cropType?.name} />, title: name(f.name, !f.farmId), name: f.name, remove: manager ? () => askRemove(removeField(f)) : undefined, lines: [...(f.farmId ? [] : [<NoFarm />]), [farmName(f.farmId), f.sizeHectares ? `${Number(f.sizeHectares)} ha` : 'Size not set'].filter(Boolean).join(' · '), crops ? `Growing: ${crops}` : 'Nothing planted'], cells: [<b>{f.name}</b>, farmName(f.farmId) ?? <NoFarm />, <Known v={f.sizeHectares ? `${Number(f.sizeHectares)} ha` : null} none="Not set" />, <Known v={f.soil} />, <Known v={crops} none="Nothing planted" />] }; });
  const jobsFound = tasks.filter((t) => has(query, t.title, t.assignee?.name, t.farm?.name) && (jobGroup(t.status) !== 'done' || t.status === 'SUBMITTED_FOR_APPROVAL' || query || !t.updatedAt || t.updatedAt.slice(0, 10) === today0));
  const board: [string, string][] = [['todo', 'To Do'], ['doing', 'In Progress'], ['done', 'Done']];
  const askDeath = (): FormAsk => ({ kind: 'death', speciesId: route.type });
  const recordButtons = <div className="two-buttons">{can.births && <button className="secondary big" onClick={() => openForm({ kind: 'birth', speciesId: route.type })}><Plus size={18} /> Record birth</button>}{can.deaths && <button className="secondary big" onClick={() => openForm(askDeath())}><Plus size={18} /> Record death</button>}</div>;

  const listed = (l: { id: string; name: string }[], what: string, path: string) => l.map((x) => ({ id: x.id, name: x.name, what, back: () => post(`${path}/${x.id}/restore`) }));
  const removedList = [...(owner ? [...listed(gone.farms, 'Farm', '/farms'), ...listed(gone.species, 'Animal type', '/species'), ...listed(gone.cropTypes, 'Crop', '/crops/types')] : []), ...(manager ? gone.fields.map((f) => ({ id: f.id, name: f.name, what: `Field, ${farmName(f.farmId) ?? ''}`, back: () => post(`/crops/fields/${f.id}`, { archived: false }, 'PATCH') })) : [])];
  const pages: Record<Page, () => ReactNode> = {
    home: () => <>
      {setup}
      <div className="tiles phone-only">
        <Tile art={<BarnArt />} label="My Farms" onClick={() => go('farms')} /><Tile art={<AnimalsArt />} label="All Animals" onClick={() => { setFarmId('all'); go('animals'); }} />
        <Tile art={<CropArt />} label="All Crops" onClick={() => { setFarmId('all'); go('crops'); }} /><Tile art={<ClipboardArt />} label="Today’s Work" onClick={() => go('jobs')} />
        <Tile art={<AlertArt />} label="Alerts" badge={attention} level={level} onClick={() => go('alerts')} /><Tile art={<MoreArt />} label="More" onClick={() => go('more')} />
      </div>
      <div className="desk-only">
        <div className="stats">{([['farms', <BarnArt />, overview?.farms, 'Farms', 'green'], ['people', <PeopleArt />, overview?.workers, 'Workers', 'blue'], ['jobs', <ClipboardArt />, tasks.filter((t) => OPEN.includes(t.status)).length, 'Active jobs', 'orange'], ['alerts', <AlertArt />, attention, 'Need attention', 'red']] as [Page, ReactNode, number | undefined, string, string][]).map(([to, art, n, label, tone]) => <button key={label} className={`stat ${tone}`} disabled={to === 'people' && !manager} onClick={() => go(to)}><span className="stat-art">{art}</span><span><strong>{n ?? '–'}</strong><small>{label}</small></span></button>)}</div>
        <div className="grid-2"><Panel title="Today’s progress" aside={<button className="link" onClick={() => go('jobs')}>View jobs</button>}>{dayProgress}</Panel>
          <Panel title="Livestock summary" aside={species.length > 0 && <button className="link" onClick={() => go('animals')}>View all</button>}>{species.length ? <div className="rows">{livestockRows}</div> : noTypes}</Panel>
          <Panel title="Births and deaths (last 6 months)">{months}</Panel>
          <Panel title="Recent records">{recent.length ? <div className="rows">{recent.map((x) => <Row key={x.id} art={x.art} title={x.title} sub={x.sub} value={<small>{day(x.at)}</small>} />)}</div> : <Empty title="Nothing recorded yet">Births, deaths, plantings and finished jobs appear here.</Empty>}</Panel></div>
      </div>
    </>,
    farms: () => (farms.length ? <><div className="farm-grid">{farms.map((f, i) => <button className="farm-card" key={f.id} onClick={() => pickFarm(f.id)}><Landscape variant={i} /><span className="farm-info"><span className="grow"><b>{f.name}</b><small><Known v={f.location} none="Location not set" /></small></span><i aria-hidden="true">›</i></span></button>)}
      <button className="all-farms" onClick={() => pickFarm('all')}><span className="row-art"><LayersArt /></span><span className="grow"><b>All Farms</b><small>Combined records from every farm</small></span><i aria-hidden="true">›</i></button></div>{owner && add('Add a farm', { kind: 'farm' })}</> : <>{noFarm}{example(owner, 'Add a farm', <BarnArt />, 'Ashanti Farm', 'Near Kumasi')}</>),
    farm: () => <>
      <div className="tiles six"><Tile art={<AnimalsArt />} label="Animals" onClick={() => go('animals')} /><Tile art={<CropArt />} label="Crops" onClick={() => go('crops')} /><Tile art={<ClipboardArt />} label="Today’s Work" onClick={() => go('jobs')} />{manager && <Tile art={<PeopleArt />} label="Workers" onClick={() => go('people')} />}<Tile art={<ReportArt />} label="Reports" onClick={() => go('reports')} /></div>
      {farm ? <Panel title="Farm details" aside={owner && <button className="link" onClick={() => openForm({ kind: 'farmEdit', farm })}>{farm.location && farm.notes ? 'Edit' : 'Add details'}</button>}><dl className="facts"><div><dt>Location</dt><dd><Known v={farm.location} none="Not set" /></dd></div><div><dt>Workers</dt><dd>{farm.workerCount ?? <Known v={null} />}</dd></div><div><dt>Tagged animals</dt><dd>{farm.animalCount ?? <Known v={null} />}</dd></div><div><dt>Notes</dt><dd><Known v={farm.notes} /></dd></div></dl></Panel> : <Panel title="Every farm together"><dl className="facts"><div><dt>Farms</dt><dd>{farms.length}</dd></div><div><dt>Workers</dt><dd>{overview?.workers ?? <Known v={null} />}</dd></div><div><dt>Animals</dt><dd>{num(totalAnimals)}</dd></div></dl></Panel>}
      {farm && owner && removeLink('Remove this farm', putAway(farm.name, `/farms/${farm.id}`, () => { setFarmId('all'); go('farms'); }))}
    </>,
    animals: () => (species.length ? <><div className="tiles animal-tiles">{species.map((s) => <Tile key={s.id} art={<AnimalArt name={s.name} />} label={s.name} warn={looseType(s.id) ? 'Some have no farm yet' : undefined} onClick={() => go('species', s.id)} />)}{owner && <Tile art={<span className="plus-art">+</span>} label="Add type" onClick={() => openForm({ kind: 'species' })} />}</div>
      <button className="all-farms" onClick={() => { setFarmId('all'); go('herd'); }}><span className="row-art"><LayersArt /></span><span className="grow"><b>All Livestock</b><small>Every tagged animal across all farms</small></span><i aria-hidden="true">›</i></button>
      <Panel title="How many animals" className="desk-only">{overview ? <Table heads={['Animal', 'Total', 'Tagged', 'Untagged young', 'In groups']} rows={overview.livestock.map((x) => ({ id: x.name, cells: [<b>{x.name}</b>, num(x.total), x.tagged, x.untaggedYoung, x.inBatches] }))} /> : <Empty title="Couldn’t load the totals" />}</Panel></> : <>{noTypes}{example(owner, 'Add an animal type', <AnimalArt name="Pigs" />, 'Pigs', 'Young are called piglets')}</>),
    species: () => (kind ? <SpeciesPage key={kind.id + farmId} kind={kind} farmId={farmId} without={farmId === 'all' ? gone.farms.map((f) => f.id).join() : ''} refreshKey={refreshKey} fallback={overview?.livestock.find((x) => x.name === kind.name)?.total}>
      <div className="rows boxed">{kind.trackingMode !== 'BATCH' && <Row art={<AnimalArt name={kind.name} />} title="Herd & Breeding" onClick={() => go('herd', kind.id)} />}<Row art={<BirthArt name={kind.name} />} title="Births" onClick={() => go('births', kind.id)} /><Row art={<AlertArt />} title="Deaths" onClick={() => go('deaths', kind.id)} />{(kind.trackingMode === 'BATCH' || batches.some((b) => b.speciesId === kind.id)) && <Row art={<LayersArt />} title="Groups" onClick={() => go('groups', kind.id)} />}</div>
      {can.animals && canAdd && add(`Add ${kind.singularName ?? kind.name} Record`, { kind: 'animal', speciesId: kind.id })}{canAdd && recordButtons}{owner && removeLink(`Remove ${kind.name}`, putAway(kind.name, `/species/${kind.id}`, () => go('animals')))}</SpeciesPage> : noTypes),
    herd: () => <>{typeFilter}<SearchBox value={query} set={setQuery} label="Search tag, name or breed" count={`${herdRows.length} animal${herdRows.length === 1 ? '' : 's'}`} /><Records heads={['Tag', 'Name', 'Type', 'Sex', 'Mother', 'Father', 'Farm', 'Status']} rows={herdRows} empty={<Empty art={<AnimalArt name={kind?.name} />} title={query ? 'No match' : 'No animals recorded yet'}>{query ? 'Try a different tag or name.' : 'Tagged animals show here once you add them.'}</Empty>} />{example(!animals.length && can.animals && species.length > 0, 'Add animal record', <AnimalArt name="Pigs" />, 'S-014 · Ama', 'Pigs · Female', 'Ashanti Farm')}{data.animalTotal > animals.length && <p className="hint">Showing the first {animals.length} of {data.animalTotal}. Choose one farm to see fewer.</p>}{can.animals && canAdd && species.length > 0 && add('Add animal record', { kind: 'animal', speciesId: route.type })}</>,
    births: () => <>{typeFilter}<SearchBox value={query} set={setQuery} label="Search by parent" count={`${birthRows.length} record${birthRows.length === 1 ? '' : 's'}`} /><Records heads={['Date', 'Type', 'Mother', 'Father', 'Born alive', 'Stillborn', 'Died after', 'Alive now']} rows={birthRows} empty={<Empty art={<AnimalArt name={kind?.name} />} title={query ? 'No match' : 'No births recorded yet'} />} />{example(!litters.length && can.births && species.length > 0, 'Record birth', <AnimalArt name="Pigs" />, '1 born alive', '12 Nov 2026 · Ashanti Farm', 'Mother: S-014 · Ama', 'Father: B-003 · Kofi')}{can.births && canAdd && species.length > 0 && add('Record birth', { kind: 'birth', speciesId: route.type })}</>,
    deaths: () => <>{typeFilter}<SearchBox value={query} set={setQuery} label="Search animal or cause" count={`${deathRows.length} record${deathRows.length === 1 ? '' : 's'}`} /><Records heads={['Date', 'Animal', 'Type', 'How many', 'Cause', 'Farm']} rows={deathRows} empty={<Empty title={query ? 'No match' : 'No deaths recorded'} />} />{example(!deaths.length && can.deaths, 'Record death', <AnimalArt name="Pigs" />, 'Untagged young', '13 Nov 2026 · 1 died', 'Crushed by mother')}{can.deaths && canAdd && add('Record death', askDeath())}
      <Panel title="Deaths by parent (last 12 months)">{data.parents?.parents.length ? <><p className="hint">Average: {pct(data.parents.averageDeathRate)} of young died. The highest is first.</p><Records empty={null} heads={['Parent', 'Role', 'Births', 'Born alive', 'Died', 'Death rate']} rows={data.parents.parents.map((p) => ({ id: p.parent.id, art: <AnimalArt name={p.species?.name} />, title: <>{parentLabel(p.parent)}: <span className={p.aboveAverage ? 'above' : ''}>{pct(p.deathRate)}</span></>, lines: [`${p.role === 'MOTHER' ? 'Mother' : 'Father'} of ${p.litters} birth${p.litters === 1 ? '' : 's'}`, `${p.died} of ${p.bornAlive} young died${p.aboveAverage ? ' (above average)' : ''}`], cells: [<b>{parentLabel(p.parent)}</b>, p.role === 'MOTHER' ? 'Mother' : 'Father', p.litters, p.bornAlive, p.died, <span className={p.aboveAverage ? 'above' : ''}>{pct(p.deathRate)}{p.aboveAverage && ' (above average)'}</span>] }))} /></> : <Empty title="Nothing to compare yet">This fills in once births are recorded with a mother or father.</Empty>}</Panel></>,
    groups: () => <>{typeFilter}<Records heads={['Group', 'Type', 'Farm', 'Arrived', 'Started with', 'Died', 'Alive now']} rows={groupRows} empty={<Empty art={<LayersArt />} title="No groups yet">Groups are for animals you count together, such as birds.</Empty>} />{example(!batches.length && can.animals && species.some((s) => s.trackingMode === 'BATCH'), 'Add a group', <AnimalArt name="Chickens" />, 'Broilers, December', 'Chickens counted together', 'Arrived 1 Dec 2026')}{can.animals && canAdd && species.some((s) => s.trackingMode === 'BATCH') && add('Add a group', { kind: 'animal', speciesId: kind?.trackingMode === 'BATCH' ? kind.id : species.find((s) => s.trackingMode === 'BATCH')!.id })}</>,
    crops: () => (cropTypes.length ? <><div className="tiles animal-tiles">{cropTypes.map((c) => <Tile key={c.id} art={<CropArt name={c.name} />} label={c.name} warn={looseCrop(c.id) ? 'Some have no farm yet' : undefined} onClick={() => go('plantings', c.id)} />)}{owner && <Tile art={<span className="plus-art">+</span>} label="More Crops" onClick={() => openForm({ kind: 'cropType' })} />}</div>
      <div className="rows boxed"><Row art={<CropArt />} title="Planting Records" onClick={() => go('plantings')} /><Row art={<LayersArt />} title="Field Management" onClick={() => go('fields')} /><Row art={<Wheat className="green-icon" size={32} />} title="Harvests" onClick={() => go('harvests')} /></div>{manager && canAdd && (fields.length ? add('Add Planting', { kind: 'planting' }) : add('Add your first field', { kind: 'field' }))}</> : <>{noCrops}{example(owner, 'Add a crop', <CropArt name="Maize" />, 'Maize')}</>),
    plantings: () => <><h2 className="sub-title">{cropTypes.find((c) => c.id === route.type)?.name ?? 'All crops'} growing now</h2><Records heads={['Crop', 'Field', 'Farm', 'Planted', 'Harvest due', '']} rows={plantingRows} empty={<Empty art={<CropArt name={cropTypes.find((c) => c.id === route.type)?.name} />} title="Nothing planted yet">{fields.length ? 'Plantings show here once you add them.' : 'Add a field first, then what is growing in it.'}</Empty>} />{example(!plantings.some((p) => !p.harvestedOn) && manager, fields.length ? 'Add Planting' : 'Add a field', <CropArt name="Maize" />, 'Maize', 'Field 1, by the road', 'Planted 1 Oct 2026', 'Harvest due: 20 Jan 2027')}{manager && canAdd && (fields.length ? add('Add Planting', { kind: 'planting' }) : add('Add a field', { kind: 'field' }))}{owner && cropTypes.filter((c) => c.id === route.type).map((c) => <span key={c.id}>{removeLink(`Remove ${c.name}`, putAway(c.name, `/crops/types/${c.id}`, () => go('crops')))}</span>)}</>,
    fields: () => <><Records heads={['Field', 'Farm', 'Size', 'Soil', 'Growing']} rows={fieldRows} empty={<Empty art={<LayersArt />} title="No fields yet">Add each field or plot you grow on.</Empty>} />{example(!fields.length && manager, 'Add a field', <CropArt name="Maize" />, 'Field 1, by the road', 'Ashanti Farm · 1 ha', 'Growing: Maize')}{manager && canAdd && add('Add a field', { kind: 'field' })}</>,
    harvests: () => <><Records heads={['Crop', 'Field', 'Farm', 'Harvested', 'Amount']} rows={harvestRows} empty={<Empty art={<CropArt />} title="No harvests recorded yet">{growing.length ? 'Open Planting Records and choose a crop to record its harvest.' : 'Harvests show here once a planting has been harvested.'}</Empty>} />{example(!plantings.some((p) => p.harvestedOn) && growing.length > 0 && manager, 'Choose a planting to harvest', <CropArt name="Maize" />, 'Maize', 'Field 1, by the road · 20 Jan 2027', '1 bag')}{growing.length > 0 && manager && <button className="secondary big" onClick={() => go('plantings')}>Choose a planting to harvest</button>}</>,
    jobs: () => <><div className="job-tabs phone-only" role="tablist">{board.map(([k, label]) => <button key={k} role="tab" aria-selected={jobTab === k} className={jobTab === k ? 'on' : ''} onClick={() => setJobTab(k)}>{label} ({jobsFound.filter((t) => jobGroup(t.status) === k).length})</button>)}</div>
      <div className="desk-only"><SearchBox value={query} set={setQuery} label="Search jobs or people" count={`${jobsFound.length} job${jobsFound.length === 1 ? '' : 's'}`} /></div>
      <div className="job-board">{board.map(([k, label]) => { const l = jobsFound.filter((t) => jobGroup(t.status) === k); return <section key={k} className={`job-column ${jobTab === k ? 'on' : ''}`} aria-label={label}><h2 className="desk-only">{label} <span>{l.length}</span></h2>{l.length ? l.map(jobCard) : <Empty art={<ClipboardArt />} title={k === 'todo' ? 'Nothing to do' : k === 'doing' ? 'Nothing in progress' : 'Nothing finished today'} />}</section>; })}</div>{example(!tasks.length && can.jobs, 'Add Task', <ClipboardArt />, 'Feed the pigs', 'Ashanti Farm · John · Today, 07:00')}{can.jobs && canAdd && add('Add Task', { kind: 'job' })}</>,
    people: () => <><Records heads={['Name', 'Username', 'Role', 'Farms', 'Phone', ...(owner ? ['Password'] : [])]} rows={people.filter((p) => farmId === 'all' || p.role === 'OWNER' || !p.farmIds || p.farmIds.includes(farmId)).map((p) => ({ id: p.id, art: <span className="avatar">{p.name[0]?.toUpperCase()}</span>, title: name(p.name, looseIds.has(p.id)), name: p.name, remove: owner && p.id !== user.id && ['MANAGER', 'FARM_HAND'].includes(p.role) ? () => askRemove(removePerson(p)) : undefined, lines: [roleName[p.role] ?? p.role, p.role === 'OWNER' ? 'All farms' : p.farmIds?.map(farmName).filter(Boolean).join(', ') || <NoFarm />, ...(canReset(p) ? [resetButton(p)] : [])], cells: [<b>{p.name}</b>, p.username, roleName[p.role] ?? p.role, p.role === 'OWNER' ? 'All farms' : p.farmIds?.map(farmName).filter(Boolean).join(', ') || <NoFarm />, <Known v={p.phone} />, ...(owner ? [resetButton(p)] : [])] }))} empty={<Empty art={<PeopleArt />} title="No people added yet" />} />{example(!people.some((p) => p.id !== user.id) && manager, 'Add a person', <span className="avatar">J</span>, 'John', 'Farm hand', 'Ashanti Farm')}{manager && canAdd && add('Add a person', { kind: 'person' })}</>,
    reports: () => <><div className="grid-2"><Panel title="Today’s progress">{dayProgress}</Panel><Panel title="Births and deaths (last 6 months)">{months}</Panel></div><Panel title="Animals by type">{overview?.livestock.length ? <Table heads={['Animal', 'Total', 'Tagged', 'Untagged young', 'In groups']} rows={overview.livestock.map((x) => ({ id: x.name, cells: [<b>{x.name}</b>, num(x.total), x.tagged, x.untaggedYoung, x.inBatches] }))} /> : <Empty title="No animals set up yet" />}</Panel><p className="hint">Reports on money, stock and attendance aren’t available yet.</p></>,
    alerts: () => {
      const group = (l: Level, children: ReactNode) => counts[l] > 0 && <section className={`panel alerts ${l}`} aria-label={levelName[l]}><header className="panel-head"><h2><Dot level={l} /> {levelName[l]} <small>({counts[l]})</small></h2></header>{children}</section>;
      const queued = (list: QueueItem[], l: Level) => list.length > 0 && <><div className="rows">{list.map((x) => <div className="row" key={x.id}><Dot level={l} /><span className="grow"><b>{queueName(x.path)}</b><small>{x.error ? `Not accepted: ${x.error}` : 'Waiting to be sent'} · saved {new Date(x.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</small></span>{x.error && <button className="secondary" onClick={() => { if (confirm('Remove this record from the device? It has not been saved anywhere else.')) { dropFromQueue(x.id); setQueue(readQueue()); } }}>Remove</button>}</div>)}</div><button className="secondary" disabled={!online} onClick={() => void sync()}><RefreshCw size={16} /> Send now</button></>;
      const harvest = (p: Planting, l: Level) => { const n = untilHarvest(p)!; return <div className="row" key={p.id}><Dot level={l} /><span className="grow"><b>{p.cropType?.name} {n < 0 ? 'is past its harvest date' : n === 0 ? 'is due for harvest today' : `is due for harvest in ${n} day${n === 1 ? '' : 's'}`}</b><small>{[p.field?.name, farmName(p.field?.farmId)].filter(Boolean).join(', ')}</small></span>{manager && <button className="secondary" onClick={() => openForm({ kind: 'harvest', planting: p })}>Record</button>}</div>; };
      return <>{!attention && !counts.ok && <Empty art={<ClipboardArt />} title="All clear"><Dot level="ok" /> Okay for now. Anything that needs you shows here.</Empty>}
        {group('bad', <>{stuck.length > 0 && <><h3>Could not be sent</h3>{queued(stuck, 'bad')}</>}{serious.length > 0 && <><h3>Late jobs</h3><p className="hint">More than a day late, or high priority.</p>{serious.map(jobCard)}</>}</>)}
        {group('warn', <>{toApprove.length > 0 && <><h3>Waiting for your approval</h3>{toApprove.map(jobCard)}</>}{lateToday.length > 0 && <><h3>Late jobs</h3>{lateToday.map(jobCard)}</>}
          {loose.length > 0 && <><h3>No farm yet</h3><div className="rows">{loose.map((x) => <div className="row" key={x.id}><Dot /><span className="grow"><b>{x.name} has no farm</b><small>{[looseWord[x.kind], x.type].filter(Boolean).join(' · ')}</small></span><button className="secondary" aria-label={`Choose a farm for ${x.name}`} onClick={() => askPlace([x])}>Choose farm</button></div>)}</div>{loose.length > 1 && <button className="secondary big" onClick={() => askPlace(loose)}>Put all {loose.length} on one farm</button>}</>}
          {overripe.length > 0 && <><h3>Harvest</h3><div className="rows">{overripe.map((p) => harvest(p, 'warn'))}</div></>}</>)}
        {group('ok', <>{queued(waiting, 'ok')}{soon.length > 0 && <div className="rows">{soon.map((p) => harvest(p, 'ok'))}</div>}</>)}</>;
    },
    more: () => <div className="rows boxed">{manager && <Row art={<PeopleArt />} title="People" onClick={() => go('people')} />}<Row art={<ReportArt />} title="Reports" onClick={() => go('reports')} /><Row art={<AlertArt />} title="Alerts" value={attention ? <><Dot level={level} label={levelName[level]} /> {attention}</> : undefined} onClick={() => go('alerts')} /><Row art={<span className="avatar"><Settings size={20} /></span>} title="Settings" onClick={() => go('settings')} />{user.role === 'SYSTEM_ADMIN' && <Row art={<LayersArt />} title="Farm businesses" onClick={() => go('businesses')} />}{manager && (Object.keys(notBuilt) as Page[]).map((p) => <Row key={p} art={<span className="avatar off">{p === 'inventory' ? <Package size={20} /> : p === 'equipment' ? <Tractor size={20} /> : <Coins size={20} />}</span>} title={pageTitle[p]} sub="Not available yet" onClick={() => go(p)} />)}</div>,
    settings: () => <SettingsPage user={user} logout={logout} say={say}>{owner && <Panel title="Animals and crops"><p className="hint">Animals: {species.map((s) => s.name).join(', ') || 'none yet'}</p><p className="hint">Crops: {cropTypes.map((c) => c.name).join(', ') || 'none yet'}</p><div className="two-buttons"><button className="secondary" onClick={() => openForm({ kind: 'species' })}><Plus size={16} /> Add an animal type</button><button className="secondary" onClick={() => openForm({ kind: 'cropType' })}><Plus size={16} /> Add a crop</button></div></Panel>}{examplesHidden && manager && <Panel title="Examples"><p className="hint">Examples in empty sections are hidden.</p><button className="secondary big" onClick={() => showExamples(true)}>Show examples</button></Panel>}{removedList.length > 0 && <Panel title="Removed"><p className="hint">Put away, not deleted. Bring back anything you need.</p><div className="rows">{removedList.map((x) => <div className="row" key={x.id}><span className="grow"><b>{x.name}</b><small>{x.what}</small></span><button className="secondary" aria-label={`Bring back ${x.name}`} onClick={() => void bringBack(x.back)}>Bring back</button></div>)}</div></Panel>}</SettingsPage>,
    inventory: () => <NotBuilt page="inventory" />, equipment: () => <NotBuilt page="equipment" />, finances: () => <NotBuilt page="finances" />,
    businesses: () => <Businesses refreshKey={refreshKey} add={() => openForm({ kind: 'business' })} reset={askReset} entered={() => { go('home'); refresh(); }} />,
  };

  const bell = <button className="icon bell" onClick={() => go('alerts')} aria-label={`Alerts: ${attention ? `${attention}, ${levelName[level].toLowerCase()}` : 'okay for now'}`}><Bell size={22} /><i className={level}>{attention || ''}</i></button>;
  const refreshButton = <button className={`icon ${loading ? 'spin' : ''}`} onClick={refresh} aria-label="Refresh"><RefreshCw size={20} /></button>;
  return <div className={`shell page-${page}`}><ArtDefs />
    <aside className="sidebar"><div className="brand"><img src="/pitchfork-icon.svg" alt="" /><b>Farm Management Platform</b></div>
      <nav aria-label="Main">{nav.map(([to, label, Icon, kids]) => <div key={to}><button className={`nav-item ${page === to || kids?.includes(page) ? 'active' : ''}`} aria-current={page === to ? 'page' : undefined} onClick={() => go(to)}><Icon size={20} /><span>{label}</span>{notBuilt[to] && <i>Not yet</i>}</button>{to === 'animals' && (page === to || kids?.includes(page)) && <div className="sub-nav">{livestockSub.map(([p, l]) => <button key={p} className={page === p ? 'active' : ''} onClick={() => go(p)}>{l}</button>)}</div>}</div>)}</nav>
      <div className="user-chip"><span className="avatar">{user.name[0]?.toUpperCase()}</span><span className="grow"><b>{user.name}</b><small>{roleName[user.role] ?? user.role}</small></span><button className="icon" onClick={logout} aria-label="Sign out"><LogOut size={18} /></button></div></aside>
    <main>
      <header className="phone-head phone-only">{page === 'home' || adminOnly ? <><img src="/pitchfork-icon.svg" alt="" /><b className="grow">Farm Management Platform</b>{adminOnly ? <button className="icon" onClick={logout} aria-label="Sign out"><LogOut size={22} /></button> : bell}</> : <><button className="icon" onClick={back} aria-label="Back"><ArrowLeft size={24} /></button><h1>{title}{page === 'species' && ` – ${scopeName}`}</h1>{page === 'farms' && owner ? <button className="icon" onClick={() => openForm({ kind: 'farm' })} aria-label="Add a farm"><Plus size={26} /></button> : refreshButton}</>}</header>
      <header className={`desk-head desk-only ${page === 'home' ? 'with-art' : ''}`}>{page === 'home' && <Landscape side />}<div className="grow"><h1>{page === 'home' ? hello : title}</h1><p>{page === 'home' ? `Here’s what’s happening ${farm ? `at ${farm.name}` : 'across your farms'} today.` : scoped ? scopeName : ' '}</p></div><div className="head-tools">{!adminOnly && scopePick()}{refreshButton}{!adminOnly && bell}<span className="date"><CalendarDays size={18} />{new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}</span></div></header>
      {page === 'home' && <div className="hero phone-only"><Landscape side /><h1>{hello}</h1></div>}
      <div className="page">
        {/demo/i.test(user.organization?.name ?? '') && <p className="band demo">Practice data only. These are not your real farms.</p>}
        {(!online || savedAt) && <p className="band off" role="status"><WifiOff size={18} /> {savedAt ? `No connection. Showing records saved ${new Date(savedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.` : 'No connection. You can still record things.'}</p>}
        {myQueue.length > 0 && page !== 'alerts' && <button className={`band wait ${stuck.length ? 'bad' : ''}`} onClick={() => go('alerts')}>{stuck.length ? `${stuck.length} record${stuck.length > 1 ? 's' : ''} could not be sent. Tap to check.` : `${myQueue.length} record${myQueue.length > 1 ? 's' : ''} saved on this device, waiting to be sent.`}</button>}
        {toast}{scoped && <div className="phone-only">{scopePick()}</div>}
        {farms.length || owner || ['home', 'farms', 'settings', 'more', 'businesses', 'alerts', 'animals', 'crops'].includes(page) || notBuilt[page] ? pages[page]() : noFarm}
      </div>
    </main>
    {!adminOnly && <nav className="mobile-bottom phone-only" aria-label="Main">{tabs.map(([to, label, Icon, kids]) => <button key={to} className={page === to || kids.includes(page) ? 'active' : ''} onClick={() => go(to)}><Icon size={23} /><span>{label}</span></button>)}</nav>}
    {form && <Sheet title={formTitle[form.kind]} close={closeForm}>{formError && <div className="notice bad" role="alert">{formError}</div>}<RecordForm ask={form} farmId={farmId} me={user} farms={farms} species={species} cropTypes={cropTypes} animals={animals} batches={batches} fields={fields} litters={litters} deaths={deaths} people={people} busy={busy} save={async (path, body, method) => { setBusy(true); setFormError(''); try {
      // Adding a type or crop that was removed earlier brings it back: the server keeps its name.
      const old = (path === '/species' ? gone.species : path === '/crops/types' ? gone.cropTypes : []).find((x) => x.name.toLowerCase() === String(body.name).trim().toLowerCase());
      if (path === '/admin/organizations') {
        // Nobody picks or sees the owner's first password: it is random, and the owner replaces it using the code.
        const o = body.owner as Record<string, unknown>, password = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
        const made = await api<{ owner: Reset }>(path, { method: 'POST', body: JSON.stringify({ ...body, owner: { ...o, password } }) });
        setForm(null); refresh(); await makeCode({ id: made.owner.id, name: made.owner.name, username: made.owner.username });
      } else if (old) { await post(`${path}/${old.id}/restore`); say(`${old.name} brought back, with any earlier records.`); refresh(); } else if (await send(path, body, method) && method !== 'PATCH' && ((['/animals', '/batches', '/litters', '/crops/fields', '/tasks'].includes(path) && !body.farmId) || (path === '/users' && !(body.farmIds as string[]).length))) setNotice({ text: 'Saved. It has no farm yet, so it is marked orange in Alerts.' });
      setForm(null); } catch (e) { setFormError(why(e, 'Could not save this.')); } finally { setBusy(false); } }} /></Sheet>}
    {animal && <Sheet title={parentLabel(animal) ?? 'Animal'} close={closeAnimal}><div className="animal-sheet"><span className="empty-art"><AnimalArt name={animal.species?.name} /></span><dl className="facts"><div><dt>Type</dt><dd>{animal.species?.name}</dd></div><div><dt>Farm</dt><dd>{animal.farm?.name ?? <NoFarm />}</dd></div><div><dt>Sex</dt><dd><Known v={animal.sex === 'FEMALE' ? 'Female' : animal.sex === 'MALE' ? 'Male' : null} /></dd></div><div><dt>Breed</dt><dd><Known v={animal.breed} /></dd></div><div><dt>Born</dt><dd><Known v={day(animal.birthDate)} /></dd></div><div><dt>Status</dt><dd>{animalStatus(animal)}</dd></div><div><dt>Mother</dt><dd><Known v={parentLabel(animal.mother)} /></dd></div><div><dt>Father</dt><dd><Known v={parentLabel(animal.father)} /></dd></div><div><dt>Notes</dt><dd><Known v={animal.notes} /></dd></div></dl>{!animal.farm && owner && <button className="primary big" onClick={() => askPlace([{ kind: 'animal', id: animal.id, name: parentLabel(animal) ?? 'Animal' }])}>Choose a farm</button>}{can.animals && <div className="leave">{(animal.status ?? 'ALIVE') === 'ALIVE' && <div className="two-buttons"><button className="secondary big" onClick={() => askRemove(leaveAnimal(animal, 'SOLD'))}>Sold</button><button className="secondary big" onClick={() => askRemove(leaveAnimal(animal, 'TRANSFERRED'))}>Moved away</button></div>}{removeLink('Remove this record', removeAnimal(animal))}</div>}</div></Sheet>}
    {reset && <Sheet title={reset.code ? `Code for ${reset.name}` : `Reset password for ${reset.name}?`} close={closeReset}>{formError && <div className="notice bad" role="alert">{formError}</div>}<div className="confirm">{reset.code ? <>
      <p>Give {reset.name} these two things:</p><dl className="facts"><div><dt>Username</dt><dd>{reset.username}</dd></div></dl><div className="code" aria-label="Code">{reset.code}</div>
      <p>On the sign-in screen they tap “First time, or forgot your password?” and choose their own password. You won’t see it. The code works once, for 24 hours, and is only shown now.</p>
      <button className="primary big" onClick={() => void navigator.clipboard.writeText(`Farm app sign-in\nOpen: ${location.origin}\nTap “First time, or forgot your password?”\nUsername: ${reset.username}\nCode: ${reset.code}\nThe code works once, for 24 hours. Choose your own password and don’t share it.`).then(() => say('Message copied.'), () => say('Could not copy. Write the code down instead.', true))}>Copy as a message</button><button className="secondary big" onClick={closeReset}>Done</button></>
      : <><p>You get a one-time code to give {reset.name}. They use it to choose a new password themselves, and you won’t see it. Their old password keeps working until then.</p><button className="primary big" disabled={busy} onClick={() => void makeCode(reset)}>Make a code</button><button className="secondary big" disabled={busy} onClick={closeReset}>Cancel</button></>}</div></Sheet>}
    {placing && <Sheet title="Choose a farm" close={closePlacing}>{formError && <div className="notice bad" role="alert">{formError}</div>}<div className="confirm"><p>{placing.length === 1 ? `Which farm does ${placing[0].name} belong to?` : `Which farm do these ${placing.length} records belong to?`}</p>{farms.map((f) => <button key={f.id} className="secondary big" disabled={busy} onClick={() => void place(placing, f)}>{f.name}</button>)}{!farms.length && <><p>You haven’t added a farm yet.</p><button className="primary big" onClick={() => { setPlacing(null); openForm({ kind: 'farm' }); }}><Plus size={18} /> Add a farm</button></>}</div></Sheet>}
    {removal && <Sheet title={removal.title} close={closeRemoval}>{formError && <div className="notice bad" role="alert">{formError}</div>}<div className="confirm"><p>{removal.text}</p>{removal.choices.map((c) => <button key={c.label} className={`${c.quiet ? 'secondary' : 'danger'} big`} disabled={busy} onClick={() => void remove(c)}>{c.label}</button>)}<button className="secondary big" disabled={busy} onClick={closeRemoval}>Keep it</button></div></Sheet>}
  </div>;
}

const pct = (r: number | null | undefined) => (r == null ? <Known v={null} none="Not enough records" /> : `${(r * 100).toFixed(1)}%`); // the API sends a fraction
const animalStatus = (a: Animal) => ({ ALIVE: 'Alive', DEAD: 'Died', SOLD: 'Sold', TRANSFERRED: 'Moved away' })[a.status ?? ''] ?? <Known v={null} />;
const queueName = (path: string) => ({ '/farms': 'New farm', '/animals': 'New animal', '/litters': 'Birth', '/deaths': 'Death', '/batches': 'New group', '/crops/fields': 'New field', '/crops/plantings': 'Planting', '/tasks': 'New job' })[path] ?? 'Job update';
const BirthArt = ({ name }: { name: string }) => <span className="young"><AnimalArt name={name} /></span>;
const NotBuilt = ({ page }: { page: Page }) => <Empty art={<MoreArt />} title={`${pageTitle[page]} isn’t available yet`}>{notBuilt[page]}</Empty>;

/** Takes a removed farm's animals off a total. */
const less = <T extends { total: number; tagged: number; untaggedYoung: number; inBatches: number }>(a: T, b?: { total: number; tagged: number; untaggedYoung: number; inBatches: number }): T => (b ? { ...a, total: a.total - b.total, tagged: a.tagged - b.tagged, untaggedYoung: a.untaggedYoung - b.untaggedYoung, inBatches: a.inBatches - b.inBatches } : a);

/** Totals for one animal type, for one farm or every farm, straight from the server's own count. */
function SpeciesPage({ kind, farmId, without, refreshKey, fallback, children }: { kind: Species; farmId: string; without: string; refreshKey: number; fallback?: number; children: ReactNode }) {
  const [s, setS] = useState<SpeciesStats | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => { let live = true; setFailed(false); const get = (id: string) => api<SpeciesStats>(`/stats/species/${kind.id}${id === 'all' ? '' : `?farmId=${encodeURIComponent(id)}`}`);
    Promise.all([get(farmId), ...without.split(',').filter(Boolean).map(get)]).then(([all, ...gone]) => live && setS(gone.reduce((a, g) => ({ ...less(a, g), openBatches: a.openBatches - g.openBatches, births: a.births - g.births, litters: a.litters - g.litters, deaths: a.deaths - g.deaths }), all)), () => live && setFailed(true)); return () => { live = false; }; }, [kind.id, farmId, without, refreshKey]);
  const total = s?.total ?? fallback, show = (n?: number) => (n === undefined ? (failed ? '–' : '…') : num(n));
  const facts: [string, number | undefined][] = [[`Total ${kind.name}`, total], kind.trackingMode === 'BATCH' ? ['Groups', s?.openBatches] : ['Tagged', s?.tagged], ['Born this month', s?.births], ['Died this month', s?.deaths]];
  return <><div className="species-hero"><Landscape barn={false} variant={2} /><span><AnimalArt name={kind.name} /></span></div><div className="facts-4">{facts.map(([l, n]) => <div key={l}><small>{l}</small><strong>{show(n)}</strong></div>)}</div>{total === 0 && <p className="hint center">No {kind.name.toLowerCase()} recorded here yet.</p>}{children}</>;
}
function SettingsPage({ user, logout, say, children }: { user: User; logout: () => void; say: (t: string, bad?: boolean) => void; children: ReactNode }) {
  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget, d = new FormData(f);
    try { await api('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: d.get('currentPassword'), newPassword: d.get('newPassword') }) }); f.reset(); say('Your password has been changed.'); } catch (err) { say(why(err, 'Could not change your password.'), true); }
  }
  return <><Panel title="Your account"><dl className="facts"><div><dt>Name</dt><dd>{user.name}</dd></div><div><dt>Username</dt><dd>{user.username}</dd></div><div><dt>Role</dt><dd>{roleName[user.role] ?? user.role}</dd></div></dl><button className="secondary big" onClick={logout}><LogOut size={18} /> Sign out</button></Panel>{children}
    <Panel title="Change your password"><form className="record-form" onSubmit={change}><input type="text" name="username" autoComplete="username" defaultValue={user.username} hidden /><label className="form-field"><span>Current password</span><input name="currentPassword" type="password" required autoComplete="current-password" /></label><label className="form-field"><span>New password (8 characters or more)</span><input name="newPassword" type="password" required minLength={8} autoComplete="new-password" /></label><button className="primary big">Change password</button></form></Panel></>;
}
/** System administrator only: start a new, empty farm business for an owner, or open one to help. */
type Business = { id: string; name: string; createdAt: string; users?: Reset[] };
function Businesses({ refreshKey, add, reset, entered }: { refreshKey: number; add: () => void; reset: (r: Reset) => void; entered: () => void }) {
  const [list, setList] = useState<Business[] | null>(null), [error, setError] = useState('');
  useEffect(() => { api<Business[]>('/admin/organizations').then(setList, (e) => setError(why(e, 'Could not load.'))); }, [refreshKey]);
  const open = async (id: string) => { try { await api(`/admin/organizations/${id}/enter`, { method: 'POST', body: '{}' }); entered(); } catch (e) { setError(why(e, 'Could not open it.')); } };
  return <><p className="hint">Each business is separate. A new one starts empty, and its owner fills it in.</p>{error && <div className="notice bad" role="alert">{error}</div>}<div className="rows boxed">{list?.map((o) => <div key={o.id} className="business"><Row art={<BarnArt />} title={o.name} sub={`Started ${day(o.createdAt)}`} onClick={() => void open(o.id)} />{o.users?.map((p) => <div className="row" key={p.id}><span className="grow"><b>{p.name}</b><small>Owner · {p.username}</small></span><button className="secondary" aria-label={`Reset password for ${p.name}`} onClick={() => reset(p)}>Reset password</button></div>)}</div>)}</div><button className="primary big add" onClick={add}><Plus size={20} /> New farm business</button></>;
}
