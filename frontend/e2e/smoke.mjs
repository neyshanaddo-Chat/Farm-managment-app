// Clicks through the built app as an owner and a farm hand, against a running backend with the demo data.
//   npm run build && npx vite preview --port 4173   (in another terminal, backend on port 3000)
//   node e2e/smoke.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser } from './browser.mjs';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS;
const CI = !!process.env.GITHUB_ACTIONS;
const stamp = Date.now().toString().slice(-6);
const b = await openBrowser();
let failed = 0;

const step = async (name, fn) => {
  try { await fn(); console.log(`ok    ${name}`); } catch (e) {
    failed++; console.log(`FAIL  ${name}\n      ${e.message}`);
    if (CI) console.log(`::error title=${name}::${String(e.message).replace(/\n/g, ' ')}`);
  }
};
const is = (ok, why) => { if (!ok) throw new Error(why); };
const shot = async (name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await b.run(() => scrollTo(0, 0)); writeFileSync(`${SHOTS}/${name}.png`, await b.shot()); } };
const text = () => b.run(() => document.body.innerText);
const sees = (t) => b.until(`"${t}" on screen`, (x) => document.body.innerText.toLowerCase().includes(x.toLowerCase()), t);
// Taps the visible button whose text starts with the label.
const tap = async (label, inside = 'body') => {
  await b.until(`button "${label}"`, (l, sel) => {
    const el = [...document.querySelectorAll(`${sel} button`)].find((x) => x.offsetParent && x.innerText.replace(/^[^\p{L}\d+]+/u, '').trim().toLowerCase().startsWith(l.toLowerCase()) && !x.disabled);
    if (el) el.click(); return !!el;
  }, label, inside);
  await b.sleep(250);
};
const fill = (values) => b.run((vals) => {
  for (const [name, v] of Object.entries(vals)) {
    const el = document.querySelector(`.modal [name="${name}"]`) ?? document.querySelector(`[name="${name}"]`);
    if (!el) throw new Error(`No field called ${name}`);
    if (el.type === 'checkbox') { if (el.checked !== v) el.click(); continue; }
    let value = v;
    if (el.tagName === 'SELECT') {
      const o = [...el.options].find((x) => x.value === v || x.text.includes(v));
      if (!o) throw new Error(`${name} has no option "${v}": ${[...el.options].map((x) => x.text)}`);
      if (el.multiple) { o.selected = true; el.dispatchEvent(new Event('change', { bubbles: true })); continue; }
      value = o.value;
    }
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  }
}, values);
const submit = async (expect = 'Record saved successfully') => {
  await b.run(() => document.querySelector('.modal form').requestSubmit());
  try { await b.until('form to close', () => !document.querySelector('.modal')); } catch { throw new Error(`Form was refused: ${await b.run(() => document.querySelector('.modal .notice')?.innerText ?? 'no message shown')}`); }
  await sees(expect);
};
const signIn = async (username) => {
  await b.run(() => localStorage.clear()); await b.go(BASE);
  await fill({ username, password: process.env.DEMO_PASSWORD || 'demo-password' });
  await b.run(() => document.querySelector('form').requestSubmit());
  await b.until('real records to load', () => !document.querySelector('.preview') && !document.body.innerText.includes('Loading your farm records'));
  await b.sleep(400);
};
const noSideScroll = async (where) => {
  const over = await b.run(() => document.documentElement.scrollWidth - innerWidth);
  is(over <= 1, `${where} is ${over}px wider than the phone screen`);
};
const side = (label) => tap(label, '.sidebar nav');
const bottom = (label) => tap(label, '.mobile-bottom');

await b.size(390, 844, true);
await step('download page: pitchfork icon, installable', async () => {
  await b.go(`${BASE}/download.html`); await b.run(() => navigator.serviceWorker.ready.then(() => true)); await b.sleep(500);
  const { installabilityErrors } = await b.send('Page.getInstallabilityErrors');
  is(!installabilityErrors.length, JSON.stringify(installabilityErrors));
  const bad = await b.run(async () => {
    const m = await (await fetch('/manifest.webmanifest')).json();
    const urls = [...m.icons.map((i) => i.src), ...[...document.querySelectorAll('link[rel*=icon]')].map((l) => l.getAttribute('href')), ...[...document.images].map((i) => i.getAttribute('src'))];
    const out = []; for (const u of urls) { const r = await fetch(u); if (!r.ok || !r.headers.get('content-type').startsWith('image/')) out.push(u); } return out;
  });
  is(!bad.length, `Icons missing: ${bad}`); await shot('phone-download');
});
await step('signed out: wrong password is refused', async () => {
  await b.run(() => localStorage.clear()); await b.go(BASE); await fill({ username: 'demo-owner', password: 'wrong-password' });
  await b.run(() => document.querySelector('form').requestSubmit()); await sees('Wrong username or password');
});

await step('phone: owner signs in and sees six big tiles', async () => {
  await signIn('demo-owner');
  is(await b.run(() => [...document.querySelectorAll('.phone-tile')].filter((x) => x.offsetParent).length) === 6, 'Expected six tiles');
  await noSideScroll('Home'); await shot('phone-home');
});
await step('phone: All Animals > Pigs > All Farms, then one farm', async () => {
  await tap('All Animals'); await tap('Pigs', '.species-bubbles'); await sees('Abena'); await sees('Ama');
  await noSideScroll('Animals'); await shot('phone-animals');
  await b.run(() => { const s = document.querySelector('.mobile-scope select'); s.value = [...s.options].find((o) => o.text === 'Volta Farm').value; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await b.until('only Volta Farm pigs', () => document.body.innerText.includes('Abena') && !document.body.innerText.includes('Akosua'));
});
await step('phone: My Farms > Ashanti Farm > Pigs keeps the farm', async () => {
  await bottom('Farms'); await noSideScroll('Farms'); await shot('phone-farms');
  await tap('All Farms Overview'); await bottom('Farms');
  await b.run(() => [...document.querySelectorAll('.farm-card')].find((x) => x.innerText.includes('Ashanti')).click());
  await b.sleep(600); await tap('All Animals'); await tap('Pigs', '.species-bubbles');
  await b.until('only Ashanti Farm pigs', () => document.body.innerText.includes('Akosua') && !document.body.innerText.includes('Abena'));
  await bottom('Farms'); await tap('All Farms Overview'); await b.sleep(500);
});
await step('phone: crops, tasks, reports and alerts open', async () => {
  for (const [label, want] of [['Crops', 'Maize'], ['Tasks', 'Feed the pigs']]) { await bottom(label); await sees(want); await noSideScroll(label); await shot(`phone-${label.toLowerCase()}`); }
  await bottom('Crops'); await tap('Cassava', '.crop-bubbles'); await sees('River field'); is(!(await b.run(() => document.querySelector('.field-grid').innerText)).includes('by the road'), 'Choosing Cassava should hide the maize field');
  for (const [label, want] of [['Reports', 'Task completion'], ['Alerts', 'Outstanding jobs']]) { await bottom('Home'); await tap(label); await sees(want); await noSideScroll(label); await shot(`phone-${label.toLowerCase()}`); }
});
await step('phone: lists without cards still show their records', async () => {
  for (const [label, want] of [['Reports', 'Chickens'], ['People', 'demo-manager'], ['Deaths', 'S-014']]) {
    await b.run(() => document.querySelector('.menu-button').click()); await b.sleep(300); await side(label); await b.sleep(300);
    is(await b.run((w) => [...document.querySelectorAll('.table-wrap')].some((t) => t.offsetParent && t.innerText.includes(w)), want), `${label} is blank on a phone`);
    await noSideScroll(label); await shot(`phone-list-${label.toLowerCase()}`);
  }
});
await step('phone: a birth recorded offline is kept, then sent once', async () => {
  await bottom('Home'); const births = () => b.run(async () => (await (await fetch('/api/litters', { headers: { Authorization: `Bearer ${localStorage.getItem('farm_token')}` } })).json()).length);
  const before = await births();
  await b.offline(true); await b.sleep(300); await tap('Record a birth'); await fill({ farmId: 'Ashanti Farm', speciesId: 'Pigs' }); await b.sleep(200); await fill({ motherId: 'S-014', bornAlive: '7' });
  await submit('Saved on this device'); is(await b.run(() => JSON.parse(localStorage.getItem('farm_offline_queue')).length) === 1, 'The birth was not kept on the phone');
  await b.offline(false); await b.until('the birth to sync', () => JSON.parse(localStorage.getItem('farm_offline_queue') || '[]').length === 0);
  is(await births() === before + 1, 'Expected exactly one new birth record');
});
await step('phone: a new worker\'s password is never stored offline', async () => {
  await b.run(() => document.querySelector('.menu-button').click()); await b.sleep(300); await side('People'); await b.offline(true); await b.sleep(300); await tap('Add team member');
  await fill({ name: 'Offline Test', username: `off-${stamp}`, password: 'secret-offline-1', farmIds: 'Ashanti Farm' });
  await b.run(() => document.querySelector('.modal form').requestSubmit()); await sees('Connect to the internet');
  is(!(await b.run(() => JSON.stringify(localStorage))).includes('secret-offline-1'), 'Password was stored on the phone');
  await b.offline(false); await b.run(() => document.querySelector('.modal header button').click());
});

await b.size(1366, 850, false);
await step('desktop: every screen opens', async () => {
  await signIn('demo-owner');
  for (const [label, want] of [['Overview', 'Livestock overview'], ['Farms', 'Near Kumasi'], ['Livestock', 'Akosua'], ['Births', 'Born alive'], ['Deaths', 'Deaths by parent'], ['Crops', 'River field'], ['Jobs', 'Feed the pigs'], ['People', 'demo-manager'], ['Reports', 'Livestock by type'], ['Alerts', 'Outstanding jobs']]) {
    await side(label); await sees(want); await shot(`desktop-${label.toLowerCase()}`);
    is(!/\d{4}-\d\d-\d\dT\d\d:/.test(await text()), `${label} shows a raw timestamp`);
  }
});
await step('desktop: death rates are sensible percentages', async () => {
  await side('Deaths'); const rates = (await text()).match(/\d+\.\d%/g) ?? [];
  is(rates.some((r) => parseFloat(r) >= 5), `Rates look wrong: ${rates}`);
});
for (const [name, page, add, values, then] of [
  ['farm', 'Farms', 'Add farm', [{ name: `Test Farm ${stamp}`, location: 'Near Tamale' }], `Test Farm ${stamp}`],
  ['animal with parents', 'Livestock', 'Add animal', [{ farmId: 'Ashanti Farm', speciesId: 'Pigs' }, { tag: `T-${stamp}`, name: 'Testpig', sex: 'FEMALE', motherId: 'S-002', fatherId: 'B-003', birthDate: '2026-12-01' }], `T-${stamp}`],
  ['poultry batch', 'Livestock', 'Add animal', [{ farmId: 'Eastern Farm', speciesId: 'Chickens' }, { batchName: `Batch ${stamp}`, startCount: '50', arrivedOn: '2026-12-10' }], `Batch ${stamp}`],
  ['death of a tagged animal', 'Deaths', 'Add death record', [{ animalId: 'G-008', cause: `Cause ${stamp}` }], `Cause ${stamp}`],
  ['field', 'Crops', 'Add field', [{ farmId: 'Volta Farm', name: `Field ${stamp}`, sizeHectares: '1.5' }], `Field ${stamp}`],
  ['job', 'Jobs', 'Add job', [{ farmId: 'Ashanti Farm', title: `Job ${stamp}`, assigneeId: 'John', needsApproval: true }], `Job ${stamp}`],
  ['team member', 'People', 'Add team member', [{ name: `Worker ${stamp}`, username: `worker-${stamp}`, password: 'test-worker-1', farmIds: 'Ashanti Farm', canRecordBirths: true }], `worker-${stamp}`],
]) await step(`desktop: add a ${name}`, async () => { await side(page); await tap(add); for (const v of values) { await fill(v); await b.sleep(200); } await submit(); await sees(then); });
await step('desktop: add a planting', async () => {
  await side('Crops'); await tap('Add planting'); await tap('New planting', '.modal'); await fill({ fieldId: `Field ${stamp}`, cropTypeId: 'Soybeans' }); await submit(); await sees('Soybeans');
});

await b.size(390, 844, true);
// Presses a big button on one job's card.
const press = async (label) => {
  await b.until(`"${label}" on the job`, (t, l) => { const x = [...document.querySelectorAll('.job-card')].find((c) => c.innerText.includes(t)); const k = [...(x?.querySelectorAll('.job-big') ?? [])].find((y) => y.offsetParent && !y.disabled && y.innerText.includes(l)); if (k) k.click(); return !!k; }, `Job ${stamp}`, label);
};
const jobIs = (words) => b.until(`job to say "${words}"`, (t, w) => [...document.querySelectorAll('.job-card')].find((c) => c.innerText.includes(t))?.querySelector('.job-now')?.innerText === w, `Job ${stamp}`, words);
await step('phone: farm hand sees only their farm and works a job with big buttons', async () => {
  await signIn('demo-hand'); is(!(await text()).includes('Volta Farm'), 'Farm hand can see another farm');
  await bottom('Tasks'); await sees(`Job ${stamp}`); await jobIs('Not started'); await noSideScroll('Tasks'); await shot('phone-hand-tasks');
  is(await b.run(() => [...document.querySelectorAll('.job-big')].filter((x) => x.offsetParent).every((x) => x.offsetHeight >= 48)), 'Job buttons are too small to tap easily');
  await press('Start'); await jobIs('Working on it'); await shot('phone-hand-started'); await press('Pause'); await jobIs('Paused');
});
await step('phone: a job finished without signal is sent later, in order', async () => {
  await b.sleep(800); await b.offline(true); await b.sleep(300);
  await press('Carry on'); await jobIs('Working on it'); await press('Complete'); await jobIs('Waiting for approval');
  is(await b.run(() => JSON.parse(localStorage.getItem('farm_offline_queue')).length) === 2, 'Both steps should wait on the phone');
  await b.offline(false); await b.until('both steps to send', () => JSON.parse(localStorage.getItem('farm_offline_queue') || '[]').length === 0);
  await b.go(BASE); await b.until('records', () => !document.querySelector('.preview')); await b.sleep(600); await bottom('Tasks'); await jobIs('Waiting for approval');
  is(await b.run((t) => ![...document.querySelectorAll('.job-card')].find((c) => c.innerText.includes(t)).querySelector('.job-big'), `Job ${stamp}`), 'A farm hand must not be offered Approve');
});
await step('phone: owner approves the job', async () => {
  await signIn('demo-owner'); await bottom('Tasks'); await jobIs('Waiting for approval'); await shot('phone-owner-approve'); await press('Approve'); await jobIs('Approved');
});
await step('signing out clears the farm records', async () => {
  await b.run(() => document.querySelector('.user-chip button').click()); await b.sleep(1200); await sees('Sign in');
  is(!(await text()).includes(`Job ${stamp}`), 'Records still on screen'); is(!(await b.run(() => localStorage.getItem('farm_token'))), 'Still signed in');
});
await step('no page errors', async () => is(!b.errors.length, b.errors.join(' | ')));
await b.close();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
if (CI && !failed) console.log('::notice title=App smoke test::All steps passed against the real backend');
process.exit(failed ? 1 : 0);
