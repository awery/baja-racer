// Fully synthesised audio (Web Audio): V8 engine, wind, tyre/gravel noise, slides, impacts, beeps.

// The engine: js/engineWorklet.js produces the raw exhaust pulses of the two banks; here they go
// through what the pipes and the ear add. The resonances are fixed frequencies (a pipe does not
// change length with the revs), then mild saturation and a low-pass that opens with the throttle.
// Returns { set(rpm, throttle, active, time) }. Also used with an OfflineAudioContext by the tests.
//
// The engine sounds at ENGINE_PITCH times the revs the gearbox and the HUD work with. Those run
// to 7200 rpm, where eight cylinders fire 480 times a second: the note of a small, busy engine.
// A big V8 is heard lower than that (about 385 Hz at the top here, 70 Hz at idle).
export const ENGINE_PITCH = 0.8;
export async function createEngine(ctx, dest) {
  await ctx.audioWorklet.addModule(new URL('./engineWorklet.js', import.meta.url));
  const node = new AudioWorkletNode(ctx, 'v8-exhaust', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
  const rpm = node.parameters.get('rpm'), load = node.parameters.get('load');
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
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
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

  // heliDist: metres from the camera to the helicopter
  update(v, active, heliDist = 1e4) {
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
    this.gravel.g.gain.setTargetAtTime(on * grounded * Math.min(0.34, speed * 0.011) * (1 + 0.5 * v.surfaceOff), t, 0.05);
    this.gravel.f.frequency.setTargetAtTime(260 + speed * 16, t, 0.05);
    let slip = 0;
    for (const w of v.wheels) if (w.contact) slip += Math.abs(w.slipLat) + (w.spinning ? 4 : 0) + (w.locked ? Math.min(6, speed) : 0);
    this.skid.g.gain.setTargetAtTime(on * Math.min(0.22, Math.max(0, slip - 5) * 0.011), t, 0.06);
    let wet = 0, mud = 0;
    for (const w of v.wheels) if (w.contact) { wet += w.water; mud += w.mud * (w.spinning ? 1.6 : 0.6); }
    this.water.g.gain.setTargetAtTime(on * Math.min(0.3, wet * (0.02 + speed * 0.012)), t, 0.06);
    this.water.f.frequency.setTargetAtTime(700 + speed * 45, t, 0.1);
    this.mud.g.gain.setTargetAtTime(on * Math.min(0.3, mud * (0.03 + speed * 0.012)), t, 0.08);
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
