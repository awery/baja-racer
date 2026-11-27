// Fully synthesised audio (Web Audio): V8 engine loop, wind, tyre/gravel noise, slides, impacts, beeps.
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

    // ---- engine: a few crank cycles of a cross-plane V8, looped; playbackRate follows the revs
    const BASE_RPM = 3000, CYCLES = 6;
    const cycleLen = Math.round(sr * (120 / BASE_RPM));
    const make = (harsh) => {
      const buf = ctx.createBuffer(1, cycleLen * CYCLES, sr);
      const d = buf.getChannelData(0), L = d.length;
      let seed = harsh ? 17 : 29;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const bank = [1, 0.72, 0.9, 0.66, 0.96, 0.7, 0.86, 0.62];      // uneven pulses = the V8 burble
      const offs = [0, 0.012, -0.008, 0.016, 0, -0.012, 0.009, -0.015];
      for (let c = 0; c < CYCLES; c++) for (let k = 0; k < 8; k++) {
        const start = Math.round((c + k / 8 + offs[k] / 8) * cycleLen);
        const amp = bank[k] * (0.9 + 0.2 * rnd());
        const f1 = (harsh ? 150 : 105) * (0.94 + 0.12 * rnd()), f2 = f1 * (harsh ? 2.9 : 2.1), tau = sr * (harsh ? 0.0048 : 0.007);
        const n = Math.round(tau * 7);
        for (let i = 0; i < n; i++) {
          const t = i / sr, env = Math.exp(-i / tau) * Math.min(1, i / 6);
          const s = Math.sin(2 * Math.PI * f1 * t) + (harsh ? 0.55 : 0.25) * Math.sin(2 * Math.PI * f2 * t + 0.6) + (harsh ? 0.28 : 0.08) * (rnd() * 2 - 1);
          d[(start + i) % L] += amp * env * s;
        }
      }
      let peak = 0; for (let i = 0; i < L; i++) peak = Math.max(peak, Math.abs(d[i]));
      for (let i = 0; i < L; i++) d[i] /= peak;
      return buf;
    };
    const loop = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    this.engOn = loop(make(true)); this.engOff = loop(make(false));
    this.engOnGain = ctx.createGain(); this.engOffGain = ctx.createGain();
    this.engOnGain.gain.value = 0; this.engOffGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 900; this.engFilter.Q.value = 0.7;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 511.5) - 1; curve[i] = Math.tanh(2.2 * x); }
    shaper.curve = curve;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engOn.connect(this.engOnGain).connect(shaper);
    this.engOff.connect(this.engOffGain).connect(shaper);
    shaper.connect(this.engFilter).connect(this.engGain).connect(this.master);
    this.baseRpm = BASE_RPM;

    // ---- noise sources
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
    this.nbuf = nbuf;
    this.ready = true;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  update(v, active) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, k = 0.045;
    const rpm = v.rpm, thr = v.throttle;
    const rate = Math.max(0.2, rpm / this.baseRpm);
    this.engOn.playbackRate.setTargetAtTime(rate, t, 0.03);
    this.engOff.playbackRate.setTargetAtTime(rate, t, 0.03);
    this.engOnGain.gain.setTargetAtTime(0.15 + 0.85 * thr, t, k);
    this.engOffGain.gain.setTargetAtTime(0.75 - 0.5 * thr, t, k);
    this.engFilter.frequency.setTargetAtTime(500 + rpm * 0.32 + thr * 2600, t, k);
    this.engGain.gain.setTargetAtTime(active ? 0.26 + 0.2 * thr + 0.1 * (rpm / 7200) : 0.0, t, 0.08);

    const speed = Math.hypot(v.vel.x, v.vel.y, v.vel.z);
    const on = active ? 1 : 0;
    this.wind.g.gain.setTargetAtTime(on * Math.min(0.2, speed * speed * 0.00009), t, 0.1);
    this.wind.f.frequency.setTargetAtTime(350 + speed * 14, t, 0.1);
    const grounded = v.groundedWheels / 4;
    this.gravel.g.gain.setTargetAtTime(on * grounded * Math.min(0.34, speed * 0.011) * (1 + 0.5 * v.surfaceOff), t, 0.05);
    this.gravel.f.frequency.setTargetAtTime(260 + speed * 16, t, 0.05);
    let slip = 0;
    for (const w of v.wheels) if (w.contact) slip += Math.abs(w.slipLat) + (w.spinning ? 4 : 0) + (w.locked ? Math.min(6, speed) : 0);
    this.skid.g.gain.setTargetAtTime(on * Math.min(0.22, Math.max(0, slip - 5) * 0.011), t, 0.06);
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
