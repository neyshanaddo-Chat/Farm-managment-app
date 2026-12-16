// Clicks through the built app on phone and desktop sizes, against a running backend.
// It starts a brand-new, empty farm business and fills it in through the guided setup, then checks the practice data.
//   npm run build && npx vite preview --port 4173   (in another terminal, backend on port 3000 with the demo data
//   and the system administrator from ADMIN_USERNAME / ADMIN_PASSWORD)
//   node e2e/smoke.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { openBrowser } from './browser.mjs';

const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS;
const CI = !!process.env.GITHUB_ACTIONS;
const stamp = Date.now().toString().slice(-6);
const ADMIN = [process.env.ADMIN_USERNAME || 'admin', process.env.ADMIN_PASSWORD || 'demo-password'];
const OWNER = [`owner-${stamp}`, 'test-owner-1'], HAND = [`hand-${stamp}`, 'test-hand-1'];
const DEMO = process.env.DEMO_PASSWORD || 'demo-password';
const PHONE = [390, 844, true], DESK = [1440, 900, false];
const b = await openBrowser();
let failed = 0;

const step = async (name, fn) => {
  try { await fn(); console.log(`ok    ${name}`); } catch (e) {
    failed++; console.log(`FAIL  ${name}\n      ${e.message}`);
    if (SHOTS) writeFileSync(`${SHOTS}/FAIL-${failed}.png`, await b.shot());
    if (CI) console.log(`::error title=${name}::${String(e.message).replace(/\n/g, ' ')}`);
  }
};
const is = (ok, why) => { if (!ok) throw new Error(why); };
const shot = async (name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await b.run(() => document.querySelector('.page > .notice:not(.bad) > button:only-of-type')?.click()); await b.sleep(250); writeFileSync(`${SHOTS}/${name}.png`, await b.shot()); } };
const text = () => b.run(() => document.body.innerText);
// The same, without the labelled examples.
const realText = () => b.run(() => { const x = [...document.querySelectorAll('.example')]; x.forEach((e) => { e.hidden = true; e.style.display = 'none'; }); const t = document.body.innerText; x.forEach((e) => { e.hidden = false; e.style.display = ''; }); return t; });
const examples = () => b.run(() => [...document.querySelectorAll('.example')].filter((x) => x.offsetParent).length);
const sees = (t) => b.until(`"${t}" on screen`, (x) => document.body.innerText.toLowerCase().includes(x.toLowerCase()), t);
// Taps the visible button or row whose text (or label for icon buttons) starts with the words given.
const tap = async (label, inside = 'body') => {
  await b.until(`button "${label}"`, (l, sel) => {
    const el = [...document.querySelectorAll(`${sel} button`)].find((x) => x.offsetParent && !x.disabled && (x.getAttribute('aria-label') || x.innerText).replace(/^[^\p{L}]+/u, '').trim().toLowerCase().startsWith(l.toLowerCase()));
    if (el) el.click(); return !!el;
  }, label, inside);
  await b.sleep(300);
};
const fill = (values) => b.run((vals) => {
  for (const [name, v] of Object.entries(vals)) {
    const all = [...(document.querySelector('.modal') ?? document).querySelectorAll(`[name="${name}"]`)];
    const el = all.find((x) => x.type !== 'checkbox') ?? all.find((x) => v === true || x.closest('label').innerText.includes(v));
    if (!el) throw new Error(`No field called ${name} for ${v}`);
    if (el.type === 'checkbox') { if (!el.checked) el.click(); continue; }
    let value = v;
    if (el.tagName === 'SELECT') {
      const o = [...el.options].find((x) => x.value === v || x.text.includes(v));
      if (!o) throw new Error(`${name} has no option "${v}": ${[...el.options].map((x) => x.text)}`);
      value = o.value;
    }
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  }
}, values);
const submit = async (expect = 'Saved.') => {
  await b.run(() => document.querySelector('.modal form').requestSubmit());
  try { await b.until('form to close', () => !document.querySelector('.modal')); } catch { throw new Error(`Form was refused: ${await b.run(() => document.querySelector('.modal .notice')?.innerText ?? `no message; missing: ${[...document.querySelectorAll('.modal :invalid')].map((x) => x.name)}`)}`); }
  await sees(expect); await b.sleep(500);
};
const ready = async () => { await b.until('the app to load', () => !!document.querySelector('.shell')); await b.sleep(400); };
const signIn = async ([username, password]) => {
  await b.run(() => localStorage.clear()); await b.go(BASE); await b.until('the sign-in form', () => !!document.querySelector('[name=password]'));
  await fill({ username, password }); await b.run(() => document.querySelector('form').requestSubmit()); await ready();
};
// Password codes.
let ownerCode = '';
const readCode = async () => { await b.until('the code', () => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(document.querySelector('.code')?.innerText.trim() ?? '')); return b.run(() => document.querySelector('.code').innerText.trim()); };
const codeForm = async (values) => { await b.run(() => localStorage.clear()); await b.go(BASE); await tap('First time, or forgot'); await fill(values); await b.run(() => document.querySelector('form').requestSubmit()); await b.sleep(500); };
const fits = async (where) => { const over = await b.run(() => document.documentElement.scrollWidth - innerWidth); is(over <= 1, `${where} is ${over}px wider than the screen`); };
const bottom = (label) => tap(label, '.mobile-bottom'), side = (label) => tap(label, '.sidebar nav'), back = () => tap('Back', '.phone-head');
const queue = () => b.run(() => JSON.parse(localStorage.getItem('farm_offline_queue') || '[]'));
const get = (path) => b.run(async (p) => (await fetch(`/api${p}`, { headers: { Authorization: `Bearer ${localStorage.getItem('farm_token')}` } })).json(), path);
const scope = (name) => b.run((n) => { const s = [...document.querySelectorAll('.scope select')].find((x) => x.offsetParent); const o = [...s.options].find((x) => x.text === n); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, name);
// Names and figures from the design pictures and practice data. A new business must never show any of them.
const INVENTED = /Ashanti|Volta|Eastern Farm|Central Farm|Green Valley|Kumasi|Kwame|Samuel|1,248|5,320|PIG-0|Broiler batch/i;

await b.size(...PHONE);
await step('download page: pitchfork icon, installable', async () => {
  await b.go(`${BASE}/download.html`); await b.run(() => navigator.serviceWorker.ready.then(() => true)); await b.sleep(500);
  const { installabilityErrors } = await b.send('Page.getInstallabilityErrors');
  is(!installabilityErrors.length, JSON.stringify(installabilityErrors));
  const bad = await b.run(async () => {
    const m = await (await fetch('/manifest.webmanifest')).json();
    const urls = [...m.icons.map((i) => i.src), ...[...document.querySelectorAll('link[rel*=icon]')].map((l) => l.getAttribute('href')), ...[...document.images].map((i) => i.getAttribute('src'))];
    const out = []; for (const u of urls) { const r = await fetch(u); if (!r.ok || !r.headers.get('content-type').startsWith('image/')) out.push(u); } return out;
  });
  is(!bad.length, `Icons missing: ${bad}`);
});
await step('signed out: only a sign-in form, and a wrong password is refused', async () => {
  await b.run(() => localStorage.clear()); await b.go(BASE); await b.until('the sign-in form', () => !!document.querySelector('[name=password]')); await shot('phone-signin');
  is(!INVENTED.test(await text()), 'Invented farm details on the sign-in screen');
  await fill({ username: 'nobody-here', password: 'wrong-password' }); await b.run(() => document.querySelector('form').requestSubmit()); await sees('Wrong username or password');
});

// ---- a new, empty business, filled in by its owner ----
await step('administrator starts an empty farm business', async () => {
  await signIn(ADMIN); await tap('New farm business');
  await fill({ business: `Test business ${stamp}`, name: 'Test Owner', username: OWNER[0] }); is(!(await b.run(() => document.querySelector('.modal [name=password]'))), 'The administrator must not choose the password'); await b.run(() => document.querySelector('.modal form').requestSubmit());
  ownerCode = await readCode(); await sees('You won’t see it'); await shot('phone-reset-code'); await tap('Done', '.modal'); await sees(`Test business ${stamp}`); await fits('Businesses'); await shot('phone-businesses');
});
await step('the owner chooses their own password with the code, which works once', async () => {
  await codeForm({ username: OWNER[0], code: ownerCode, newPassword: OWNER[1], again: 'something-else' }); await shot('phone-use-code'); await sees('not the same'); await fits('Code form');
  await codeForm({ username: OWNER[0], code: ownerCode, newPassword: OWNER[1], again: OWNER[1] }); await ready(); await sees('set up your farm');
  await codeForm({ username: OWNER[0], code: ownerCode, newPassword: 'stolen-pass-1', again: 'stolen-pass-1' }); await sees('code is wrong');
});
await step('phone: the new owner sees honest empty pages and nothing invented', async () => {
  await signIn(OWNER); await sees('set up your farm');
  is(await b.run(() => [...document.querySelectorAll('.tiles .tile')].filter((x) => x.offsetParent).length) === 6, 'Expected six tiles');
  await fits('Home'); await shot('phone-empty-home'); let seen = await realText(); is(await examples() === 0, 'No example belongs on Home');
  for (const [label, want] of [['Farms', 'No farms yet'], ['Animals', 'No animals set up yet'], ['Crops', 'No crops set up yet'], ['Tasks', 'Nothing to do']]) { await bottom(label); await sees(want); is(await examples() === 1, `Expected one example on ${label}`); seen += await realText(); await fits(label); await shot(`phone-empty-${label.toLowerCase()}`); }
  await bottom('Home'); await tap('Alerts', '.tiles'); await sees('All clear'); await bottom('Home'); await tap('More', '.tiles'); await sees('Not available yet'); await shot('phone-more'); await tap('Inventory'); await sees('available yet'); seen += await text();
  is(!INVENTED.test(seen), `Invented details: ${seen.match(INVENTED)}`);
});
await step('desktop: empty dashboard has no invented figures', async () => {
  await b.size(...DESK); await bottom('Home').catch(() => {}); await side('Dashboard'); await sees('No jobs due today'); await sees('Nothing to chart yet'); await sees('Nothing recorded yet'); await fits('Dashboard'); await shot('desktop-empty-dashboard');
  for (const label of ['Farms', 'Livestock', 'Crops', 'Tasks & Jobs', 'People', 'Reports', 'Settings', 'Inventory', 'Equipment', 'Finances']) { await side(label); is(!INVENTED.test(await realText()), `Invented details on ${label}: ${(await realText()).match(INVENTED)}`); }
  await b.size(...PHONE);
});
await step('phone: animals, crops, people and jobs can be added with no farm, and turn orange until they have one', async () => {
  // A second, throwaway business, so the checks below still start from nothing.
  await signIn(ADMIN); await tap('New farm business'); await fill({ business: `Loose business ${stamp}`, name: 'Loose Owner', username: `loose-${stamp}` }); await b.run(() => document.querySelector('.modal form').requestSubmit());
  const code = await readCode(); await codeForm({ username: `loose-${stamp}`, code, newPassword: 'loose-owner-1', again: 'loose-owner-1' }); await ready();
  const orange = () => b.run(() => [...document.querySelectorAll('.page .dot.warn')].filter((x) => x.offsetParent).length), badge = () => b.run(() => { const x = [...document.querySelectorAll('.bell i')].find((e) => e.offsetParent); return `${x.className}:${x.innerText}`; });
  await bottom('Home'); is(await badge() === 'ok:', `With nothing to do the bell should be green, saw ${await badge()}`); await tap('Alerts', '.tiles'); await sees('Okay for now'); await shot('phone-alerts-green');
  await bottom('Animals'); await tap('Add an animal type'); await tap('Pigs', '.picks'); await submit(); await tap('Pigs', '.tiles'); await tap('Add Pig Record'); await sees('marked orange'); await shot('phone-no-farm-form'); await fill({ tag: 'L1', sex: 'FEMALE' }); await submit('no farm yet');
  await tap('Record birth'); await fill({ motherId: 'L1', bornAlive: '4' }); await submit('no farm yet');
  await bottom('Crops'); await tap('Add a crop'); await tap('Maize', '.picks'); await submit(); await tap('Add your first field'); await fill({ name: 'Loose field' }); await submit('no farm yet'); await tap('Add Planting'); await fill({ plantedOn: '2026-10-01', expectedHarvest: '2026-10-20' }); await submit();
  await bottom('Crops'); is(await orange() > 0, 'The crop has no orange dot'); await shot('phone-no-farm-crops');
  await bottom('Home'); await tap('More', '.tiles'); await tap('People', '.page'); await tap('Add a person'); await fill({ name: 'Loose Hand', username: `lhand-${stamp}`, password: 'loose-hand-1' }); await submit('no farm yet'); await fits('People with no farm');
  await bottom('Tasks'); await tap('Add Task'); await fill({ title: 'Loose job', assigneeId: 'Loose Hand' }); await submit('no farm yet'); await sees('No farm yet');
  await bottom('Animals'); is(await orange() > 0, 'The animal type has no orange dot'); await tap('Pigs', '.tiles'); await sees('5'); await tap('Herd'); await sees('No farm yet'); await shot('phone-no-farm-herd'); await fits('Herd with no farm');
  await bottom('Home'); is(await badge() === 'warn:5', `Expected an orange bell with 5 (animal, field, job, person, late harvest), saw ${await badge()}`); await tap('Alerts', '.tiles'); await sees('L1 has no farm'); await sees('Loose Hand has no farm'); await sees('past its harvest date'); await fits('Alerts'); await shot('phone-alerts-orange');
  await tap('Choose a farm for L1'); await sees('haven’t added a farm'); await tap('Add a farm', '.confirm'); await fill({ name: 'Loose farm' }); await submit(); await tap('Choose a farm for L1'); await shot('phone-choose-farm'); await tap('Loose farm', '.confirm'); await sees('L1 is now on Loose farm');
  await b.until('L1 to leave the alerts', () => !document.body.innerText.includes('L1 has no farm')); await tap('Put all 3'); await tap('Loose farm', '.confirm'); await sees('3 records are now on'); await b.until('no-farm alerts to go', () => !document.body.innerText.includes('has no farm'));
  is((await get('/litters')).every((l) => l.farmId), 'The birth did not follow its mother'); await bottom('Animals'); is(await orange() === 0, 'Orange dots should have gone'); await b.run(() => fetch('/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('farm_token')}` }, body: JSON.stringify({ title: 'Urgent job', priority: 'URGENT', dueAt: '2026-12-01T08:00:00.000Z' }) }));
  await tap('Refresh'); await bottom('Home'); await b.until('a red bell', () => [...document.querySelectorAll('.bell i.bad')].some((x) => x.offsetParent)); await tap('Alerts', '.tiles'); await sees('Critical'); await sees('Urgent job'); await shot('phone-alerts-red'); await b.size(...DESK); await b.sleep(400); await shot('desktop-alerts'); await fits('Desktop alerts'); await b.size(...PHONE); await signIn(OWNER);
});
await step('phone: guided setup adds a farm, animals, crops and a person', async () => {
  await bottom('Home'); await tap('Add', '.setup li.next');
  is(await b.run(() => [...document.querySelectorAll('.modal input, .modal textarea')].every((x) => !x.value)), 'The farm form is not empty'); await shot('phone-form-farm');
  await fill({ name: `North ${stamp}` }); await submit();
  for (const [type, extra] of [['Pigs'], ['Chickens'], ['Goats'], ['Cattle'], ['Rabbits', true]]) {
    if (type === 'Pigs') await tap('Add', '.setup li.next'); else { await bottom('Animals'); await tap('Add type'); }
    if (extra) await fill({ name: type, singularName: 'Rabbit' }); else await tap(type, '.picks'); if (type === 'Pigs') await shot('phone-form-type'); await submit();
  }
  await bottom('Home'); for (const c of ['Maize', 'Soybeans', 'Cassava']) { if (c === 'Maize') await tap('Add', '.setup li.next'); else { await bottom('Crops'); await tap('More Crops'); } await tap(c, '.picks'); await submit(); }
  await bottom('Home'); await tap('Add', '.setup li.next'); await fill({ name: 'Test Hand', username: HAND[0], password: HAND[1], canRecordBirths: true }); await submit();
  is(!(await text()).includes('Finish setting up'), 'Setup should be finished'); await shot('phone-home');
});
await step('phone: each empty section shows one example, which is never saved or counted', async () => {
  const one = async (where, name) => { is(await examples() === 1, `${where}: expected one example, saw ${await examples()}`); await sees('It isn’t saved or counted'); await fits(where); if (name) await shot(name); };
  const none = async (where) => is(await examples() === 0, `${where}: the example should go once there is a real record`);
  await bottom('Farms'); await none('Farms'); await bottom('Crops'); await none('Crops'); await tap('Field Management'); await one('Fields'); await back(); await tap('Planting Records'); await one('Plantings', 'phone-example-planting'); await back(); await tap('Harvests'); await none('Harvests with nothing planted');
  await bottom('Tasks'); await one('Tasks', 'phone-example-job'); await bottom('Animals'); await none('Animals'); await tap('Pigs', '.tiles'); await tap('Herd'); await one('Herd', 'phone-example-animal'); await back(); await tap('Births', '.page'); await one('Births'); await back(); await tap('Deaths', '.page'); await one('Deaths');
  await bottom('Animals'); await tap('Chickens', '.tiles'); await tap('Groups', '.page'); await one('Groups'); await bottom('Home'); await tap('More', '.tiles'); await tap('People', '.page'); await none('People');
  for (const p of ['/litters', '/deaths', '/tasks', '/batches', '/crops/fields', '/crops/plantings']) is((await get(p)).length === 0, `An example was saved to ${p}`);
  is((await get('/animals')).total === 0, 'An example animal was saved'); is((await get('/stats/overview')).livestock.every((x) => x.total === 0), 'An example was counted');
  await bottom('Tasks'); await tap('Hide examples'); await none('Tasks after hiding'); await bottom('Home'); await tap('More', '.tiles'); await tap('Settings', '.page'); await tap('Show examples'); await bottom('Tasks'); await one('Tasks after showing again');
});
await step('phone: My Farms shows the farm, and unknown details say so', async () => {
  await bottom('Farms'); await tap('Add a farm', '.phone-head'); await fill({ name: `South ${stamp}` }); await submit(); await sees('Location not set'); await fits('Farms'); await shot('phone-farms');
  await tap(`North ${stamp}`); await sees('Not set'); await sees('Not recorded'); await fits('Farm'); await shot('phone-farm');
  await tap('Add details'); await fill({ location: 'Test town' }); await submit(); await sees('Test town');
});
await step('phone: Farm > Animals > Pigs keeps the farm, and can switch to All Farms', async () => {
  await tap('Animals', '.page'); await fits('Animals'); await shot('phone-animals'); await tap('Pigs', '.tiles'); await sees(`Pigs – North ${stamp}`); await sees('No pigs recorded here yet'); await fits('Pigs'); await shot('phone-species');
  await tap('Add Pig Record'); await fill({ tag: 'A1', sex: 'FEMALE' }); await submit(); await tap('Add Pig Record'); await fill({ farmId: `South ${stamp}`, tag: 'A2', sex: 'MALE' }); await submit();
  const total = () => b.run(() => document.querySelector('.facts-4 strong').innerText);
  await b.until('one pig at this farm', () => document.querySelector('.facts-4 strong').innerText === '1'); await scope('All Farms'); await b.until('two pigs on all farms', () => document.querySelector('.facts-4 strong')?.innerText === '2'); is(await total() === '2', 'Wrong total');
  await tap('Herd'); await sees('A1'); await sees('A2'); await fits('Herd'); await shot('phone-herd'); await tap('A1', '.cards'); await sees('Breed'); await sees('Not recorded'); await shot('phone-animal'); await tap('Close');
});
await step('phone: Home > All Animals shows every farm, and Back returns', async () => {
  await bottom('Home'); await tap('All Animals'); await tap('Pigs', '.tiles'); await sees('Pigs – All Farms'); await back(); await sees('All Livestock'); await back(); await sees('Today’s Work');
});
await step('phone: a birth recorded offline is kept, then sent once', async () => {
  await bottom('Animals'); await tap('Pigs', '.tiles'); await b.sleep(400); await b.offline(true); await b.sleep(300); await tap('Record birth');
  is(await b.run(() => document.querySelector('.modal [name=bornAlive]').value) === '', 'Born alive should start empty'); await shot('phone-form-birth');
  await fill({ farmId: `North ${stamp}`, motherId: 'A1', fatherId: 'A2', bornAlive: '7' }); await submit('Saved on this device'); is((await queue()).length === 1, 'The birth was not kept'); await shot('phone-offline');
  await b.offline(false); await b.until('the birth to send', () => JSON.parse(localStorage.getItem('farm_offline_queue') || '[]').length === 0); await b.sleep(500); is((await get('/litters')).length === 1, 'Expected exactly one birth');
});
await step('phone: deaths of untagged young and tagged animals', async () => {
  await b.sleep(600); await tap('Record death'); await shot('phone-form-death'); await tap('Untagged young', '.modal'); await fill({ litterId: '7 alive', count: '2', cause: 'Test cause' }); await submit();
  await tap('Deaths', '.page'); await sees('Test cause'); await sees('28.6%'); await fits('Deaths'); await shot('phone-deaths');
});
await step('phone: fields, plantings and a harvest', async () => {
  await bottom('Crops'); await tap('Add your first field'); await fill({ farmId: `North ${stamp}`, name: 'Top field', sizeHectares: '1.5' }); await submit(); await fits('Crops'); await shot('phone-crops');
  await tap('Add Planting'); await fill({ fieldId: 'Top field', cropTypeId: 'Cassava', plantedOn: '2026-05-01' }); await submit(); await tap('Planting Records'); await sees('Harvest due: not set'); await tap('Cassava', '.cards');
  await fill({ harvestQuantity: '12', harvestUnit: 'bags' }); await submit(); await back(); await tap('Harvests'); await sees('12 bags'); await fits('Harvests');
});
await step('phone: owner adds a job and a repeating job', async () => {
  await bottom('Tasks'); await tap('Add Task'); await fill({ farmId: `North ${stamp}`, title: `Job ${stamp}`, needsApproval: true }); await fill({ assigneeId: 'Test Hand' }); await shot('phone-form-job'); await submit(); await sees(`Job ${stamp}`);
});
await step('phone: a new worker\'s password is never stored offline', async () => {
  await bottom('Home'); await tap('More', '.tiles'); await tap('People', '.page'); await fits('People'); await b.offline(true); await b.sleep(300); await tap('Add a person');
  await fill({ name: 'Offline Test', username: `off-${stamp}`, password: 'secret-offline-1' }); await b.run(() => document.querySelector('.modal form').requestSubmit()); await sees('Connect to the internet');
  is(!(await b.run(() => JSON.stringify(localStorage))).includes('secret-offline-1'), 'Password was stored on the phone'); await b.offline(false); await tap('Close', '.modal');
});

const press = async (label) => { await tap(label, '.job-card'); }, jobIs = (words) => b.until(`job to say "${words}"`, (t, w) => [...document.querySelectorAll('.job-card')].find((c) => c.textContent.includes(t))?.querySelector('.job-now')?.textContent === w, `Job ${stamp}`, words);
await step('phone: farm hand sees only their farm and works a job with big buttons', async () => {
  await signIn(HAND); is(!(await text()).includes(`South ${stamp}`), 'Farm hand can see another farm'); await bottom('Tasks'); await jobIs('Not started'); await fits('Tasks'); await shot('phone-tasks');
  is(await b.run(() => [...document.querySelectorAll('.job-big')].filter((x) => x.offsetParent).every((x) => x.offsetHeight >= 48)), 'Job buttons are too small'); is(!(await text()).includes('Add Task'), 'A farm hand must not be offered Add Task');
  await press('Start'); await jobIs('Working on it'); await shot('phone-task-started'); await press('Pause'); await jobIs('Paused');
});
await step('phone: no signal, app closed and reopened: the jobs are still there', async () => {
  await b.sleep(900); await b.offline(true); await b.sleep(300); await press('Carry on'); await jobIs('Working on it');
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: "if(sessionStorage.noSignal){window.fetch=()=>Promise.reject(new TypeError('Failed to fetch'));Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true})}" });
  await b.run(() => { sessionStorage.noSignal = 1; }); await b.go(BASE); await ready(); await sees('No connection. Showing records saved'); await bottom('Tasks'); await jobIs('Working on it'); await tap('In Progress', '.job-tabs'); await shot('phone-no-signal');
  await press('Complete'); await jobIs('Waiting for approval'); is((await queue()).length === 2, 'Both steps should wait on the phone');
  await b.run(() => sessionStorage.clear()); await b.offline(false); await b.go(BASE); await ready(); await b.until('both steps to send', () => JSON.parse(localStorage.getItem('farm_offline_queue') || '[]').length === 0).catch(async (e) => { throw new Error(`${e.message} ${JSON.stringify(await queue())}`); }); await b.sleep(700); await bottom('Tasks'); await jobIs('Waiting for approval');
  await tap('Done', '.job-tabs'); is(!(await b.run(() => !!document.querySelector('.job-big'))), 'A farm hand must not be offered Approve');
});
await step('phone: owner is alerted and approves the job', async () => {
  await signIn(OWNER); await b.until('one alert', () => document.querySelector('.tile .badge')?.innerText === '1'); await tap('Alerts', '.tiles'); await sees('Waiting for your approval'); await shot('phone-alerts'); await press('Approve'); await sees('All clear');
});

// ---- computer ----
await step('desktop: every screen opens with the records just entered', async () => {
  await b.size(...DESK); await signIn(OWNER); await sees('Livestock summary'); await fits('Dashboard'); await shot('desktop-dashboard');
  for (const [label, want] of [['Farms', `South ${stamp}`], ['Livestock', 'How many animals'], ['Herd', 'A2'], ['Births', 'A1'], ['Deaths', '28.6%'], ['Groups', 'No groups yet'], ['Crops', 'Field Management'], ['Tasks', `Job ${stamp}`], ['People', 'Test Hand'], ['Reports', 'Animals by type'], ['Settings', 'Change your password']]) {
    await side(label); await sees(want); await fits(label); await shot(`desktop-${label.toLowerCase()}`); is(!/\d{4}-\d\d-\d\dT\d\d:/.test(await text()), `${label} shows a raw timestamp`);
  }
  await side('Livestock'); await tap('Chickens', '.tiles'); await tap('Add Chicken Record'); await fill({ farmId: `South ${stamp}` }); await fill({ batchName: 'Group one', startCount: '50', arrivedOn: '2026-12-10' }); await submit(); await b.until('50 chickens', () => document.querySelector('.facts-4 strong').innerText === '50'); await shot('desktop-species');
});
await step('every screen fits small phones, tablets and laptops', async () => {
  for (const [w, h] of [[320, 568], [360, 800], [430, 932], [768, 1024], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
    await b.size(w, h, w < 900); await b.go(BASE); await ready(); await fits(`Home at ${w}`);
    for (const label of w < 900 ? ['Farms', 'Animals', 'Crops', 'Tasks'] : ['Farms', 'Livestock', 'Herd', 'Crops', 'Tasks', 'People', 'Reports']) { await (w < 900 ? bottom(label) : side(label)); await fits(`${label} at ${w}`); }
    if (w === 768 || w === 320) { await (bottom('Home')); await shot(`size-${w}`); }
  }
});

await step('sizes match the design table on phone and laptop', async () => {
  const read = () => b.run(() => { const css = (q) => { const x = [...document.querySelectorAll(q)].find((y) => y.offsetParent); return x && getComputedStyle(x); }; return { pad: css('.page').paddingLeft, gap: css('.tiles')?.columnGap, radius: css('.tile')?.borderTopLeftRadius, button: css('.primary.big')?.height, sidebar: document.querySelector('.sidebar').offsetWidth, tabs: [...document.querySelectorAll('.mobile-bottom button')].filter((x) => x.offsetParent).length, small: [...document.querySelectorAll('button,select')].filter((x) => x.offsetParent && !x.matches('.scope select,.cell-link') && x.offsetHeight < (innerWidth < 900 ? 48 : 44)).map((x) => `${x.innerText || x.ariaLabel} ${x.offsetHeight}`) }; });
  const want = (got, w) => is(Object.entries(w).every(([k, v]) => JSON.stringify(got[k]) === JSON.stringify(v)), `wanted ${JSON.stringify(w)}, got ${JSON.stringify(got)}`);
  await b.size(...PHONE); await b.go(BASE); await ready(); await bottom('Crops'); await b.sleep(300); want(await read(), { pad: '16px', gap: '12px', radius: '18px', button: '52px', tabs: 5, small: [] });
  await b.size(...DESK); await b.go(BASE); await ready(); await side('Crops'); await b.sleep(300); want(await read(), { pad: '24px', gap: '16px', radius: '16px', button: '44px', sidebar: 248, small: [] });
});

// ---- removing: things are put away, totals follow, and what can come back does ----
const removeIt = async (label = 'Remove') => { await tap(label, '.confirm'); await b.until('the question to close', () => !document.querySelector('.modal')); await b.sleep(700); };
const total = (n) => b.until(`a total of ${n}`, (x) => document.querySelector('.facts-4 strong')?.innerText === x, String(n));
const species = async (name) => { await bottom('Home'); await tap('All Animals'); await tap(name, '.tiles'); };
await step('remove: an animal can be sold, undone, or removed', async () => {
  await b.size(...PHONE); await b.go(BASE); await ready(); await species('Pigs'); await total(7); await tap('Herd'); await tap('A2', '.cards'); await shot('phone-animal-remove'); await tap('Sold', '.leave'); await sees('no longer counted'); await shot('phone-confirm-sold'); await removeIt('Yes, sold');
  await sees('marked as sold'); await back(); await total(6); await species('Pigs'); await tap('Herd'); await tap('A2', '.cards'); is(!(await b.run(() => [...document.querySelectorAll('.leave button')].some((x) => x.innerText === 'Sold'))), 'A sold animal must not be offered Sold again'); await tap('Close', '.modal');
  const a2 = (await get('/animals')).items.find((a) => a.tag === 'A2'); await b.run((id) => fetch(`/api/animals/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('farm_token')}` }, body: '{"status":"ALIVE"}' }).then((r) => r.status), a2.id);
  await tap('Refresh'); await tap('A2', '.cards'); await tap('Remove this record', '.leave'); await sees('can’t be used again'); await tap('Keep it', '.confirm'); await sees('A2'); await tap('A2', '.cards'); await tap('Remove this record', '.leave'); await removeIt(); is(!(await b.run(() => [...document.querySelectorAll('.cards b')].some((x) => x.innerText === 'A2'))), 'A2 is still listed'); await species('Pigs'); await total(6);
});
await step('remove: a farm leaves every list and total, with Undo and Bring back', async () => {
  await species('Chickens'); await total(50); await bottom('Farms'); await tap(`South ${stamp}`); await tap('Remove this farm'); await sees('Nothing is deleted'); await shot('phone-confirm-farm'); await removeIt(); await sees(`South ${stamp} removed`); await shot('phone-farm-removed');
  is(!(await b.run((n) => [...document.querySelectorAll('.farm-card')].some((x) => x.innerText.includes(n)), `South ${stamp}`)), 'The farm is still listed'); await species('Chickens'); await total(0); await tap('Groups', '.page'); await sees('No groups yet');
  await b.size(...DESK); await b.go(BASE); await ready(); await b.until('chickens at 0 on the dashboard', () => [...document.querySelectorAll('.row')].some((x) => /Chickens\s+0/.test(x.innerText))); await b.size(...PHONE); await b.go(BASE); await ready();
  await tap('More', '.tiles'); await tap('Settings', '.page'); await sees('Put away, not deleted'); await shot('phone-removed-list'); await tap(`Bring back South ${stamp}`); await sees('Brought back'); await species('Chickens'); await total(50);
});
await step('remove: fields, crops, animal types, groups and people', async () => {
  await bottom('Crops'); await tap('Field Management'); await tap('Remove Top field'); await removeIt(); await sees('No fields yet'); await tap('Undo', '.notice'); await sees('Nothing planted'); await fits('Fields');
  await bottom('Crops'); await tap('Maize', '.tiles'); await tap('Remove Maize'); await removeIt(); is(!(await b.run(() => [...document.querySelectorAll('.tile b')].some((x) => x.innerText === 'Maize'))), 'Maize is still listed'); await tap('Undo', '.notice'); await b.until('Maize back', () => [...document.querySelectorAll('.tile b')].some((x) => x.innerText === 'Maize'));
  await species('Rabbits'); await tap('Remove Rabbits'); await removeIt(); await b.until('Rabbits gone', () => ![...document.querySelectorAll('.tile b')].some((x) => x.innerText === 'Rabbits'));
  await tap('Add type'); await fill({ name: 'rabbits', singularName: 'Rabbit' }); await submit('Rabbits brought back'); await b.until('Rabbits back', () => [...document.querySelectorAll('.tile b')].some((x) => x.innerText === 'Rabbits')); await species('Rabbits'); await tap('Remove Rabbits'); await removeIt();
  await species('Chickens'); await tap('Groups', '.page'); await tap('Remove Group one'); await removeIt(); await species('Chickens'); await total(0);
});
await step('remove: one job, or a repeating job for good', async () => {
  await bottom('Tasks'); for (const t of ['Daily job', 'One job']) { await tap('Add Task'); await fill({ farmId: `North ${stamp}`, title: t, dueAt: `${new Date().toISOString().slice(0, 10)}T23:00`, ...(t === 'Daily job' ? { repeat: true } : {}) }); await submit(); await sees(t); }
  const bin = (t) => b.run((x) => [...[...document.querySelectorAll('.job-card')].find((c) => c.offsetParent && c.innerText.includes(x)).querySelectorAll('button')].find((y) => y.innerText.includes('Remove')).click(), t);
  await bin('One job'); await removeIt(); is(!(await text()).includes('One job'), 'The job is still listed'); await bin('Daily job'); await sees('This job repeats'); await shot('phone-confirm-job'); await removeIt('Stop it repeating'); is((await get('/tasks?templates=1')).length === 0, 'The job would come back tomorrow'); await b.go(BASE); await ready(); await bottom('Tasks'); await b.sleep(500); is(!(await text()).includes('Daily job'), 'The repeating job came back');
});
await step('remove: a person can no longer sign in, and farm hands see no remove buttons', async () => {
  await signIn(HAND); for (const t of ['Farms', 'Animals', 'Crops', 'Tasks']) { await bottom(t); is(!/Remove/.test(await text()), `Farm hand sees Remove on ${t}`); } await bottom('Farms'); await tap(`North ${stamp}`); is(!/Remove/.test(await text()), 'Farm hand can remove a farm');
  await signIn(OWNER); await tap('More', '.tiles'); await tap('People', '.page'); await fits('People'); await shot('phone-people');
  const buttons = await b.run(() => [...document.querySelectorAll('.card [aria-label^="Reset password"]')].length); is(buttons === 1, `The owner should be able to reset only the worker, saw ${buttons}`);
  await tap('Reset password for Test Hand'); await sees('Their old password keeps working'); await tap('Make a code', '.modal'); const code = await readCode(); HAND[1] = 'worker-new-1';
  await codeForm({ username: HAND[0], code, newPassword: HAND[1], again: HAND[1] }); await ready(); await sees('Test Hand'); await signIn(HAND); await signIn(OWNER); await tap('More', '.tiles'); await tap('People', '.page'); await tap('Remove Test Hand'); await removeIt(); is(!(await b.run(() => [...document.querySelectorAll('.card b')].some((x) => x.innerText === 'Test Hand'))), 'Still listed');
  await b.run(() => localStorage.clear()); await b.go(BASE); await b.until('the sign-in form', () => !!document.querySelector('[name=password]')); await fill({ username: HAND[0], password: HAND[1] }); await b.run(() => document.querySelector('form').requestSubmit()); await sees('Wrong username or password');
});

// ---- practice data ----
await step('practice data is labelled, and shows real totals', async () => {
  await b.size(...DESK); await signIn(['demo-owner', DEMO]); await sees('Practice data only'); await side('Livestock'); await side('Herd'); await sees('S-014'); await side('Deaths'); const rates = (await text()).match(/\d+\.\d%/g) ?? []; is(rates.some((r) => parseFloat(r) >= 5), `Rates look wrong: ${rates}`); await b.size(...PHONE); await b.go(BASE); await ready(); await sees('Practice data only');
});
await step('signing out clears the farm records', async () => {
  await tap('More', '.tiles'); await tap('Settings', '.page'); await tap('Sign out'); await b.sleep(1200); await sees('Sign in');
  is(!(await b.run(() => localStorage.getItem('farm_token') || localStorage.getItem('farm_last_records'))), 'Records or sign-in left on the device');
});
await step('no page errors', async () => is(!b.errors.length, b.errors.join(' | ')));
await b.close();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
if (CI && !failed) console.log('::notice title=App smoke test::All steps passed against the real backend');
process.exit(failed ? 1 : 0);
