// Fully synthesised audio (Web Audio): V8 engine, wind, tyre/gravel noise, slides, impacts, beeps,
// on tarmac the hum of knobbly tyres and their squeal,
// the desert wind in gusts and a far-off train horn.

// The engine: js/engineWorklet.js produces the raw exhaust pulses of the two banks; here they go
// through what the pipes and the ear add. The resonances are fixed frequencies (a pipe does not
// change length with the revs), then mild saturation and a low-pass that opens with the throttle.
// Returns { set(rpm, throttle, active, time) }. Also used with an OfflineAudioContext by the tests.
//
// The engine sounds at ENGINE_PITCH times the revs the gearbox and the HUD work with. Those run
// to 7200 rpm, where eight cylinders fire 480 times a second: the note of a small, busy engine.
// A big V8 is heard lower than that (about 385 Hz at the top here, 70 Hz at idle).
export const ENGINE_PITCH = 0.8;
// The synthesiser on the main thread, for a page that gets no AudioWorklet. Browsers keep
// worklets for secure pages, and the game opened by this machine's address on the network (a
// phone trying it over plain http) is not one. The worklet's module is loaded here instead, with
// the two names it expects from a worklet defined for the moment, and its processor fills the
// buffers of a ScriptProcessorNode: the same sound, some 40 ms later, and at the mercy of
// whatever else the main thread is doing. Nothing is computed while the engine is not heard.
let MainThreadEngine = null;
async function mainThreadEngine(ctx) {
  if (!MainThreadEngine) {
    const g = globalThis, had = [g.AudioWorkletProcessor, g.registerProcessor];
    g.AudioWorkletProcessor = class {}; g.registerProcessor = (name, cls) => { MainThreadEngine = cls; };
    try { await import('./engineWorklet.js'); } finally { [g.AudioWorkletProcessor, g.registerProcessor] = had; }
  }
  const proc = new MainThreadEngine();
  proc.sr = ctx.sampleRate;
  const N = 2048, node = ctx.createScriptProcessor(N, 1, 2), rpmA = new Float32Array(N), loadA = [0];
  const ease = 1 - Math.exp(-1 / (ctx.sampleRate * 0.03));
  let rpmNow = 1000, rpmTo = 1000, loadTo = 0, heard = false, tail = 0;
  node.onaudioprocess = (e) => {
    const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
    // (a few more buffers after the engine is switched off, while its volume fades)
    tail = heard ? 12 : tail - 1;
    if (tail < 0) { L.fill(0); R.fill(0); return; }
    for (let i = 0; i < N; i++) { rpmNow += (rpmTo - rpmNow) * ease; rpmA[i] = rpmNow; }
    loadA[0] += (loadTo - loadA[0]) * 0.65;
    proc.process(null, [[L, R]], { rpm: rpmA, load: loadA });
  };
  return { node, rpm: { setTargetAtTime: (v) => { rpmTo = v; } }, load: { setTargetAtTime: (v) => { loadTo = v; } }, hear: (on) => { heard = on; } };
}

export async function createEngine(ctx, dest) {
  let node, rpm, load, hear = null;
  if (ctx.audioWorklet) {
    await ctx.audioWorklet.addModule(new URL('./engineWorklet.js', import.meta.url));
    node = new AudioWorkletNode(ctx, 'v8-exhaust', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    rpm = node.parameters.get('rpm'); load = node.parameters.get('load');
  } else ({ node, rpm, load, hear } = await mainThreadEngine(ctx));
  const peak = (f, q, db) => { const b = ctx.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = q; b.gain.value = db; return b; };
  const boom = peak(85, 0.9, 6), body = peak(230, 1.2, 4), bark = peak(750, 1.6, 1);
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(1.7 * x) / Math.tanh(1.7); }
  shaper.curve = curve; shaper.oversample = '2x';
  const pre = ctx.createGain(); pre.gain.value = 0.55;
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 1200; tone.Q.value = 0.5;
  const gain = ctx.createGain(); gain.gain.value = 0;
  node.connect(boom).connect(body).connect(bark).connect(pre).connect(shaper).connect(tone).connect(gain).connect(dest);
  return {
    set(r, thr, active, t) {
      rpm.setTargetAtTime(Math.max(500, r * ENGINE_PITCH), t, 0.03);
      load.setTargetAtTime(thr, t, 0.04);
      bark.gain.setTargetAtTime(1 + 5 * thr, t, 0.05);
      tone.frequency.setTargetAtTime(800 + r * 0.33 + thr * 2600, t, 0.05);
      gain.gain.setTargetAtTime(active ? 0.7 + 0.32 * thr + 0.14 * (r / 7200) : 0, t, 0.08);
      if (hear) hear(!!active);
    },
  };
}
// A freight locomotive's five-chime horn, heard from a kilometre or two away. The chord is the
// one most North American freights carry (D#, F#, G#, B and D# an octave up); each blast starts a
// little flat and settles. Air takes the top off a sound with distance, so the far horn is mellow;
// `echo` (a node, or null) is where the basin's walls send it back from. Blasts are [seconds on,
// seconds off] from `t0`, which already includes the sound's travel time. Returns the end time
// and the call's output node (disconnect it to silence the call).
export function hornCall(ctx, dest, echo, t0, { dist, pan = 0, doppler = 1, blasts }) {
  const env = ctx.createGain(), lp = ctx.createBiquadFilter(), out = ctx.createGain();
  env.gain.value = 0;
  // (louder than a horn a kilometre off would really be over a race engine, and brighter: its
  // harmonics above 1 kHz, where the engine is quiet, are what lets it be heard over it)
  lp.type = 'lowpass'; lp.Q.value = 0.4; lp.frequency.value = Math.min(3500, Math.max(1200, 3500 * 700 / dist));
  out.gain.value = 1.2 * Math.min(1, 450 / dist);
  let node = out;
  if (ctx.createStereoPanner) { node = ctx.createStereoPanner(); node.pan.value = pan; out.connect(node); }
  env.connect(lp).connect(out);
  node.connect(dest); if (echo) node.connect(echo);
  let t = t0;
  for (const [on, off] of blasts) {
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.09);
    env.gain.setValueAtTime(1, t + on);
    env.gain.linearRampToValueAtTime(0, t + on + 0.18);
    t += on + off;
  }
  const end = t + 0.3;
  for (const f of [311.1, 370.0, 415.3, 493.9, 622.3]) {
    const o = ctx.createOscillator(), g = ctx.createGain(), ff = f * doppler * (1 + (Math.random() - 0.5) * 0.004);
    o.type = 'sawtooth'; g.gain.value = 0.2;
    let tb = t0;
    for (const [on, off] of blasts) { o.frequency.setValueAtTime(ff * 0.96, tb); o.frequency.exponentialRampToValueAtTime(ff, tb + 0.16); tb += on + off; }
    o.connect(g).connect(env); o.start(t0); o.stop(end);
  }
  return { end, out: node };
}

// The wind out in the desert, apart from the rush of driving through the air: two decorrelated
// bands of noise, one in each ear, that swell and rise in pitch with the gusts (the flags'
// gusts, at the listener), and a thin whistle through the scrub in the strong ones. `strength`
// scales it all (1 for an ordinary breezy day).
export function createBreeze(ctx, dest, nbuf) {
  const band = (pan, freq, q) => {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = nbuf; src.loop = true; src.playbackRate.value = 0.7 + Math.random() * 0.5;
    f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
    let n = src.connect(f).connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; n = n.connect(p); }
    n.connect(dest);
    src.start(0, Math.random() * 1.9);
    return { f, g };
  };
  const L = band(-0.7, 400, 0.6), R = band(0.7, 400, 0.6), whistle = band(0.2, 900, 7);
  return {
    set(on, gust, strength, t) {
      const g3 = gust * gust * gust, a = on * strength * (0.04 + 0.35 * g3);
      // the two ears hear slightly different gusts, so the wind moves about
      L.g.gain.setTargetAtTime(a * (0.85 + 0.15 * Math.sin(t * 0.7)), t, 0.25);
      R.g.gain.setTargetAtTime(a * (0.85 + 0.15 * Math.cos(t * 0.53)), t, 0.25);
      L.f.frequency.setTargetAtTime(240 + 420 * gust, t, 0.4);
      R.f.frequency.setTargetAtTime(260 + 400 * gust, t, 0.4);
      // the whistle comes as a gust builds; in a storm's steady gale (gust above 1) it mostly drops
      // out under the roar instead of holding one note
      const w = Math.min(1, Math.max(0, (gust - 0.62) / 0.3)) * Math.min(1, Math.max(0.25, (1.2 - gust) / 0.25));
      whistle.g.gain.setTargetAtTime(on * strength * 0.15 * w * w, t, 0.4);
      whistle.f.frequency.setTargetAtTime(760 + 520 * gust + 60 * Math.sin(t * 1.3), t, 0.3);
    },
  };
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
  }

  // Must be called from a user gesture
  start() {
    // (not running: suspended, or "interrupted", which is what a phone call leaves behind on iOS)
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const sr = ctx.sampleRate;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);

    // ---- engine: built asynchronously (the synthesiser is a worklet module)
    this.engine = null;
    createEngine(ctx, this.master).then((e) => { this.engine = e; }).catch((err) => console.warn('engine sound unavailable: ' + err));

    // ---- noise sources
    const loop = (buf) => { const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.start(); return src; };
    const nbuf = ctx.createBuffer(1, sr * 2, sr);
    { const d = nbuf.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.6 + b * 2.4; } }
    const noise = (type, freq, q) => {
      const src = loop(nbuf), f = ctx.createBiquadFilter(), g = ctx.createGain();
      f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
      src.playbackRate.value = 0.8 + Math.random() * 0.4;
      src.connect(f).connect(g).connect(this.master);
      return { f, g };
    };
    this.wind = noise('bandpass', 500, 0.5);
    this.gravel = noise('lowpass', 420, 0.6);
    this.skid = noise('bandpass', 1500, 1.6);
    // tarmac: the drone of the tread blocks, pitched by the speed, and a squeal when the tyres slide
    this.hum = noise('bandpass', 300, 5);
    this.squeal = noise('bandpass', 1100, 11);
    // helicopter: low noise chopped at the blade-passing rate (three blades, about 6.5 turns a second)
    {
      const src = loop(nbuf), lp = ctx.createBiquadFilter(), chop = ctx.createGain(), out = ctx.createGain();
      lp.type = 'lowpass'; lp.frequency.value = 210; lp.Q.value = 0.9;
      chop.gain.value = 0.5; out.gain.value = 0;
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.type = 'sawtooth'; lfo.frequency.value = 19.5; depth.gain.value = 0.5;
      lfo.connect(depth).connect(chop.gain); lfo.start();
      src.connect(lp).connect(chop).connect(out).connect(this.master);
      this.heli = out;
    }
    this.water = noise('bandpass', 1100, 0.45);        // wading: rush of water round the wheels
    this.mud = noise('lowpass', 240, 1.2);             // churning through mud
    this.breeze = createBreeze(ctx, this.master, nbuf);
    // the basin's echo for far sounds: a late, darker repeat, and a fainter one after it
    {
      const d = ctx.createDelay(3), lp = ctx.createBiquadFilter(), fb = ctx.createGain(), out = ctx.createGain();
      d.delayTime.value = 1.35; lp.type = 'lowpass'; lp.frequency.value = 900; fb.gain.value = 0.3; out.gain.value = 0.35;
      // far sounds (horns and their echo) go through `far`, which is shut when the game is not heard
      this.far = ctx.createGain(); this.far.connect(this.master);
      d.connect(lp); lp.connect(out).connect(this.far); lp.connect(fb).connect(d);
      this.echo = d;
      this.horns = [];                                 // calls not over yet: { end, out }
    }
    this.nbuf = nbuf;
    this.ready = true;
  }

  // while the tab is hidden: nothing updates the sound levels then, so the clock is stopped
  setHidden(hidden) {
    if (!this.ctx) return;
    (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {});
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  // heliDist: metres from the camera to the helicopter; gust: the gust where the camera is (0.1
  // to 1); wind: how windy the day is (1 ordinary)
  update(v, active, heliDist = 1e4, gust = 0.5, wind = 1) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, k = 0.045;
    const rpm = v.rpm, thr = v.throttle;
    if (this.engine) this.engine.set(rpm, thr, active, t);

    const speed = Math.hypot(v.vel.x, v.vel.y, v.vel.z);
    const on = active ? 1 : 0;
    this.heli.gain.setTargetAtTime(on * Math.min(0.5, 9 / Math.max(9, heliDist)) * 1.4, t, 0.15);
    this.wind.g.gain.setTargetAtTime(on * Math.min(0.2, speed * speed * 0.00009), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(350 + speed * 14, t, 0.1);
    const grounded = v.groundedWheels / 4;
    // (on tarmac the rumble of loose ground gives way to the tyres' hum, and the scrub of a slide to a squeal)
    const tar = v.surfacePaved || 0;
    this.gravel.g.gain.setTargetAtTime(on * grounded * Math.min(0.34, speed * 0.011) * (1 + 0.5 * v.surfaceOff) * (1 - 0.8 * tar), t, 0.05);
    this.gravel.f.frequency.setTargetAtTime(260 + speed * 16, t, 0.05);
    let slip = 0, scrub = 0;
    for (const w of v.wheels) {
      if (!w.contact) continue;
      slip += Math.abs(w.slipLat) + (w.spinning ? 4 : 0) + (w.locked ? Math.min(6, speed) : 0);
      // (a tyre squeals by its slip angle: near its limit and beyond)
      scrub += Math.max(0, Math.atan2(Math.abs(w.slipLat), Math.abs(w.vlong) + 1.5) - 0.2) + (w.locked ? Math.min(0.15, speed * 0.02) : 0);
    }
    this.skid.g.gain.setTargetAtTime(on * Math.min(0.22, Math.max(0, slip - 5) * 0.011) * (1 - 0.65 * tar), t, 0.06);
    this.hum.g.gain.setTargetAtTime(on * grounded * tar * Math.min(0.2, speed * 0.0045), t, 0.08);
    this.hum.f.frequency.setTargetAtTime(90 + speed * 11, t, 0.08);        // a tread block every 9 cm or so
    this.squeal.g.gain.setTargetAtTime(on * tar * Math.min(0.2, scrub * 0.9), t, 0.05);
    this.squeal.f.frequency.setTargetAtTime(950 + Math.min(450, scrub * 900), t, 0.1);
    let wet = 0, mud = 0;
    for (const w of v.wheels) if (w.contact) { wet += w.water; mud += w.mud * (w.spinning ? 1.6 : 0.6); }
    this.water.g.gain.setTargetAtTime(on * Math.min(0.3, wet * (0.02 + speed * 0.012)), t, 0.06);
    this.water.f.frequency.setTargetAtTime(700 + speed * 45, t, 0.1);
    this.mud.g.gain.setTargetAtTime(on * Math.min(0.3, mud * (0.03 + speed * 0.012)), t, 0.08);
    this.breeze.set(on, gust, wind, t);
    // a horn still blowing, or still on its way, is cut off by a pause or the menu (it does not
    // pick up again afterwards); the echo's tail is faded out with it
    this.far.gain.setTargetAtTime(on, t, 0.05);
    if (!on) for (const h of this.horns) h.out.disconnect();
    this.horns = on ? this.horns.filter((h) => h.end > t) : [];
  }

  // a train's horn `dist` metres away; see hornCall. Sound takes dist / 343 s to get here.
  horn(dist, pan, doppler, blasts) {
    if (!this.ready || this.muted) return;
    this.horns.push(hornCall(this.ctx, this.far, this.echo, this.ctx.currentTime + dist / 343, { dist, pan, doppler, blasts }));
  }

  thump(strength) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = Math.min(1, strength);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(95, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.22);
    g.gain.setValueAtTime(0.55 * s, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.32);
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
    n.buffer = this.nbuf; f.type = 'lowpass'; f.frequency.value = 700 + 1500 * s;
    ng.gain.setValueAtTime(0.4 * s, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    n.connect(f).connect(ng).connect(this.master); n.start(t, Math.random()); n.stop(t + 0.26);
  }

  // a wheel rim meeting the ground through a squashed tyre: a dull metallic clank
  rim(strength) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime, s = Math.min(1, strength);
    for (const [f, v, d] of [[310, 0.22, 0.2], [867, 0.12, 0.12], [1490, 0.06, 0.07]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.94, t + d);
      g.gain.setValueAtTime(v * s, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + d + 0.02);
    }
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
    n.buffer = this.nbuf; f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 1.2;
    ng.gain.setValueAtTime(0.25 * s, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    n.connect(f).connect(ng).connect(this.master); n.start(t, Math.random()); n.stop(t + 0.06);
    this.thump(0.5 * s);
  }

  // a wheel hitting water
  splash(strength) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime, s = Math.min(1, strength);
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = this.nbuf; f.type = 'bandpass'; f.Q.value = 0.5;
    f.frequency.setValueAtTime(2600, t); f.frequency.exponentialRampToValueAtTime(600, t + 0.5);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2 + 0.4 * s, t + 0.03); g.gain.exponentialRampToValueAtTime(0.001, t + 0.55 + 0.35 * s);
    n.connect(f).connect(g).connect(this.master); n.start(t, Math.random()); n.stop(t + 1);
  }

  beep(freq, dur = 0.14, vol = 0.2) {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + dur - 0.03); g.gain.linearRampToValueAtTime(0, t + dur);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
    o.connect(f).connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
}
