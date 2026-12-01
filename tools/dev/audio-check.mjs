// Check the engine sound without ears: renders 13 s of it offline in headless Chrome (idle, a
// flat-out pull to the redline, lift-off, part-throttle cruise, steady full load) and reports,
// per stage, the peak level, loudness (rms), the strongest tones against the expected firing
// frequency (sounded rpm / 15 for a four-stroke V8), how much energy sits above 9 kHz (aliasing
// shows up there), and what gives the sound its weight: the share of its energy in each band
// (below 120 Hz, to 300, to 800, to 2500, above), the centre of its spectrum, and on the steady
// stages how loud the cross-plane rumble is in the two channels added together (what speakers
// give): the tones at 3/8, 1/2 and 5/8 of the firing frequency (engine orders 1.5, 2 and 2.5),
// in dB relative to it.
//
//   node tools/dev/audio-check.mjs [out-prefix]     writes <prefix>.wav and <prefix>.png (spectrogram
//                                                   0-4.5 kHz, time left to right) when a prefix is given
// Healthy: strongest tone = the firing frequency, or one of its rumble tones, at every stage, peak well
// under 1.0 (no clipping), idle roughly 10 dB under full throttle, above-9k share below 1e-3.
// A big V8 has most of its energy below 300 Hz and its rumble within about 10 dB of the firing tone.
// Environment: PORT (default 8377; serve.py is started if nothing answers), CHROME.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.PORT || 8377), prefix = process.argv[2];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async () => { try { return (await fetch(`http://127.0.0.1:${PORT}/index.html`)).ok; } catch { return false; } };

// runs in the page
const PAGE = async () => {
  const { createEngine, ENGINE_PITCH = 1 } = await import('/js/audio.js');
  const sr = 44100, DUR = 13;
  const ctx = new OfflineAudioContext(2, sr * DUR, sr);
  const eng = await createEngine(ctx, ctx.destination);
  const prof = (t) => (t < 2 ? [1300, 0] : t < 5.5 ? [1300 + (7000 - 1300) * (t - 2) / 3.5, 1] : t < 8 ? [7000 - 4000 * (t - 5.5) / 2.5, 0] : t < 11 ? [3500, 0.4] : [4500, 1]);
  for (let t = 0; t < DUR; t += 1 / 60) { const [r, th] = prof(t); eng.set(r, th, true, t); }
  const buf = await ctx.startRendering();
  const x = buf.getChannelData(0), y = buf.getChannelData(1);
  const N = 4096, hop = 1024, win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const fft = (re, im) => {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, vr = re[b] * cr - im[b] * ci, vi = re[b] * ci + im[b] * cr; re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
    }
  };
  const spec = (t0) => { const re = new Float32Array(N), im = new Float32Array(N), o = Math.floor(t0 * sr); for (let i = 0; i < N; i++) re[i] = x[o + i] * win[i]; fft(re, im); const m = new Float32Array(N / 2); for (let i = 0; i < N / 2; i++) m[i] = Math.hypot(re[i], im[i]); return m; };
  const frames = Math.floor((x.length - N) / hop), BINS = 420;
  const c = document.createElement('canvas'); c.width = frames; c.height = BINS;
  const g = c.getContext('2d'), img = g.createImageData(frames, BINS);
  for (let f = 0; f < frames; f++) { const m = spec((f * hop) / sr); for (let b = 0; b < BINS; b++) { const v = Math.max(0, Math.min(255, (20 * Math.log10(m[b] / (N / 4) + 1e-6) + 70) * 4)), o = ((BINS - 1 - b) * frames + f) * 4; img.data[o] = v; img.data[o + 1] = v * 0.8; img.data[o + 2] = 255 - v; img.data[o + 3] = 255; } }
  g.putImageData(img, 0, 0);
  const stats = {};
  // a longer transform for the steady stages: fine enough to tell the engine's orders apart
  const fine = (t0) => { const M = 16384, re = new Float32Array(M), im = new Float32Array(M), o = Math.floor(t0 * sr); for (let i = 0; i < M; i++) re[i] = (x[o + i] + y[o + i]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / M)); fft(re, im); const m = new Float32Array(M / 2); for (let i = 0; i < M / 2; i++) m[i] = Math.hypot(re[i], im[i]); return m; };
  const seg = (name, t0, t1, rpm, steady) => {
    rpm *= ENGINE_PITCH;
    let pk = 0, sq = 0, n = 0;
    for (let i = Math.floor(t0 * sr); i < t1 * sr; i++) { pk = Math.max(pk, Math.abs(x[i]), Math.abs(y[i])); sq += x[i] * x[i]; n++; }
    const m = spec((t0 + t1) / 2), hz = sr / N;
    const top = [...m.keys()].filter((i) => i > 2 && i < 1500 && m[i] > m[i - 1] && m[i] >= m[i + 1]).sort((a, b) => m[b] - m[a]).slice(0, 4).map((i) => Math.round(i * hz));
    let hi = 0, tot = 0; for (let i = 3; i < N / 2; i++) { tot += m[i] * m[i]; if (i * hz > 9000) hi += m[i] * m[i]; }
    const edges = [120, 300, 800, 2500, 1e9], bands = [0, 0, 0, 0, 0]; let cen = 0;
    for (let i = 3; i < N / 2; i++) { const e = m[i] * m[i], f = i * hz; bands[edges.findIndex((b) => f < b)] += e; cen += e * f; }
    stats[name] = { peak: +pk.toFixed(2), rms: +Math.sqrt(sq / n).toFixed(3), firingHz: Math.round(rpm / 15), strongestHz: top, above9k: +(hi / tot).toExponential(1), bands: bands.map((b) => Math.round((100 * b) / tot)), centroid: Math.round(cen / tot) };
    if (steady) {
      const mf = fine((t0 + t1) / 2 - 8192 / sr), fhz = sr / 16384, at = (f) => { const c = Math.round(f / fhz); let v = 0; for (let i = c - 2; i <= c + 2; i++) v = Math.max(v, mf[i]); return v; };
      const fire = at(rpm / 15);
      stats[name].rumble = [0.375, 0.5, 0.625].map((q) => Math.round(20 * Math.log10(at((rpm / 15) * q) / fire)));
    }
  };
  seg('idle 1300 rpm', 0.8, 1.8, 1300, true); seg('pull 4150 rpm', 3.6, 3.9, 4150); seg('redline 6750 rpm', 5.2, 5.5, 6750); seg('overrun 5300 rpm', 6.3, 6.8, 5300); seg('cruise 3500 rpm', 9.5, 10.5, 3500, true); seg('load 4500 rpm', 11.7, 12.7, 4500, true);
  const wav = new DataView(new ArrayBuffer(44 + x.length * 4)), W = (o, s) => { for (let i = 0; i < s.length; i++) wav.setUint8(o + i, s.charCodeAt(i)); };
  W(0, 'RIFF'); wav.setUint32(4, 36 + x.length * 4, true); W(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 2, true); wav.setUint32(24, sr, true); wav.setUint32(28, sr * 4, true); wav.setUint16(32, 4, true); wav.setUint16(34, 16, true); W(36, 'data'); wav.setUint32(40, x.length * 4, true);
  for (let i = 0; i < x.length; i++) { wav.setInt16(44 + i * 4, Math.max(-1, Math.min(1, x[i])) * 32767, true); wav.setInt16(46 + i * 4, Math.max(-1, Math.min(1, y[i])) * 32767, true); }
  let bin = ''; const u = new Uint8Array(wav.buffer); for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return { stats, png: c.toDataURL('image/png'), wav: btoa(bin) };
};

let server = null;
if (!(await up())) { server = spawn('python3', [path.join(ROOT, 'serve.py'), String(PORT)], { stdio: 'ignore' }); for (let i = 0; i < 40 && !(await up()); i++) await sleep(150); }
const dbg = 9300 + Math.floor(Math.random() * 600), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bajadust-chrome-'));
const chrome = spawn(process.env.CHROME || '/usr/bin/google-chrome', ['--headless=new', `--remote-debugging-port=${dbg}`, '--no-first-run', `--user-data-dir=${profile}`, '--mute-audio', 'about:blank'], { stdio: 'ignore' });
let ok = false;
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ } }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable'); await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/tools/dev/blank.html` }); await sleep(800);
  const r = await send('Runtime.evaluate', { expression: `(${PAGE.toString()})()`, awaitPromise: true, returnByValue: true });
  const v = r.result?.result?.value;
  if (!v) console.log('render failed:', JSON.stringify(r.result).slice(0, 1200));
  else {
    ok = true;
    for (const [k, s] of Object.entries(v.stats)) {
      const near = (f) => Math.abs(s.strongestHz[0] - f) <= Math.max(6, f * 0.03);
      const hit = [1, 0.5, 0.375, 0.625].some((q) => near(s.firingHz * q));
      if (!hit || s.peak >= 0.98) ok = false;
      console.log(`${k.padEnd(18)} peak ${s.peak}  rms ${s.rms}  firing ${s.firingHz} Hz  strongest ${s.strongestHz.join(', ')} Hz ${hit ? '' : ' <-- neither the firing frequency nor a rumble tone'}  above 9 kHz ${s.above9k}`);
      console.log(`${''.padEnd(18)} energy <120 / -300 / -800 / -2500 / above: ${s.bands.join(' / ')} %   centre ${s.centroid} Hz${s.rumble ? `   rumble at 3/8, 1/2, 5/8 of firing: ${s.rumble.join(', ')} dB` : ''}`);
    }
    if (prefix) { fs.writeFileSync(prefix + '.png', Buffer.from(v.png.split(',')[1], 'base64')); fs.writeFileSync(prefix + '.wav', Buffer.from(v.wav, 'base64')); console.log('wrote', prefix + '.wav', 'and', prefix + '.png'); }
  }
  ws.close();
} finally {
  chrome.kill('SIGKILL'); if (server) server.kill('SIGTERM');
  await sleep(200); fs.rmSync(profile, { recursive: true, force: true });
}
console.log(ok ? 'engine sound looks healthy' : 'engine sound: CHECK THE NUMBERS ABOVE');
process.exit(ok ? 0 : 1);
