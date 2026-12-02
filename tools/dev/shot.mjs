// Screenshot the running game in headless Chrome (DevTools protocol, no dependencies), optionally
// after evaluating some JavaScript in the page. Prints console errors and the evaluated value.
//
//   node tools/dev/shot.mjs "<url query>" out.png [waitMs=2500] [width=1280] [height=720] ["<js>"]
//
//   "<url query>"  e.g. "track=proving&light=night&nomenu&nohud"   (flags: see the run-game skill)
//   "<js>"         evaluated after waitMs; may be an async IIFE; its value is printed as `eval:`
//
// Environment:
//   GL=gpu (default) | swiftshader   real GPU, or software rendering where there is none
//   PORT=8377                        a server on this port is used if one is running; otherwise
//                                    serve.py is started for the duration of the call
//   HOST=127.0.0.1                   the address the page is opened by. This machine's address on
//                                    the network gives the page a phone would get: not a secure
//                                    one (no AudioWorklet); serve.py is then started with `lan`
//   CHROME=/usr/bin/google-chrome
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const [query = '', out = 'shot.png', waitMs = '2500', W = '1280', H = '720', evalJs = ''] = process.argv.slice(2);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PORT || 8377), HOST = process.env.HOST || '127.0.0.1';
const gl = process.env.GL || 'gpu';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/index.html`)).ok; } catch { return false; } };

let server = null;
if (!(await up())) {
  server = spawn('python3', [path.join(ROOT, 'serve.py'), String(PORT), ...(HOST === '127.0.0.1' ? [] : ['lan'])], { stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await up()); i++) await sleep(150);
}
const dbg = 9300 + Math.floor(Math.random() * 600);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bajadust-chrome-'));
const chrome = spawn(process.env.CHROME || '/usr/bin/google-chrome', [
  '--headless=new', `--remote-debugging-port=${dbg}`, `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${profile}`, '--hide-scrollbars', '--mute-audio', '--ignore-gpu-blocklist', '--enable-webgl',
  '--autoplay-policy=no-user-gesture-required',
  ...(gl === 'gpu' ? ['--use-angle=gl', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), 'about:blank',
], { stdio: 'ignore' });
let ws;
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ }
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(), logs = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === 'Log.entryAdded') logs.push('LOG: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: +W, height: +H, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://${HOST}:${PORT}/index.html?${query}` });
  const t0 = Date.now();
  for (;;) {
    const r = await send('Runtime.evaluate', { expression: 'window.__ready === true && (window.__frames||0) > 2' });
    if (r.result?.result?.value) break;
    if (Date.now() - t0 > 90000) { console.log('TIMEOUT waiting for the game to load'); break; }
    await sleep(300);
  }
  console.log('ready after', Date.now() - t0, 'ms');
  await sleep(+waitMs);
  if (evalJs) {
    const r = await send('Runtime.evaluate', { expression: evalJs, awaitPromise: true, returnByValue: true });
    console.log('eval:', JSON.stringify(r.result?.result?.value ?? r.result));
    await sleep(600);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  for (const l of logs.slice(0, 40)) console.log(l.slice(0, 600));
} finally {
  try { ws?.close(); } catch { /* already closed */ }
  chrome.kill('SIGKILL');
  if (server) server.kill('SIGTERM');
  await sleep(200);
  fs.rmSync(profile, { recursive: true, force: true });
}
