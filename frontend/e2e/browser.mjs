// Drives the installed Chrome/Edge over its debugging port, so the tests need no extra packages.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const found = [process.env.CHROME_PATH, '/usr/bin/google-chrome', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => p && existsSync(p));

export async function openBrowser(port = 9378) {
  if (!found) throw new Error('No Chrome or Edge found. Set CHROME_PATH.');
  const proc = spawn(found, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'farm-e2e-'))}`, '--no-first-run', '--no-sandbox', 'about:blank'], { stdio: 'ignore' });
  let tabs;
  for (let i = 0; i < 80 && !tabs; i++) { try { tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); } catch { await sleep(250); } }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const waiting = {}; const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) waiting[d.id](d);
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((ok, no) => { waiting[++id] = (d) => (d.error ? no(new Error(`${method}: ${d.error.message}`)) : ok(d.result)); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (fn, ...args) => {
    const r = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (what, fn, ...args) => { for (let i = 0; i < 60; i++) { if (await run(fn, ...args)) return; await sleep(200); } throw new Error(`Timed out waiting for: ${what}`); };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  return {
    send, run, until, errors, sleep,
    size: (width, height, mobile) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: Number(process.env.SCALE || 1), mobile }),
    go: async (url) => { await send('Page.navigate', { url }); await sleep(700); await until('page load', () => document.readyState === 'complete'); },
    offline: (off) => send('Network.emulateNetworkConditions', { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    shot: async (opts = {}) => Buffer.from((await send('Page.captureScreenshot', opts)).data, 'base64'),
    close: async () => { try { await send('Browser.close'); } catch { /* already gone */ } proc.kill(); },
  };
}
