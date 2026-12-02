// Engine sound, computed sample by sample (AudioWorklet): the exhaust note of a big cross-plane V8.
// (Where a page gets no AudioWorklet, audio.js runs this same class on the main thread: it then
// sets `sr`, the sample rate, which a worklet has as a global.)
//
// Each cylinder that fires sends a pressure pulse down the exhaust: a sharp rise, a quick decay and
// a weaker suction behind it. The eight cylinders fire at even crank intervals, but in an order
// that alternates unevenly between the two banks (L R R L R L L R), and each bank has its own
// pipe: within a bank the pulses come 90, 180, 270 and 180 degrees apart, which is the V8 rumble
// (tones at 3/8 and 5/8 of the firing frequency).
//
// If the two banks were mirror images of each other that rumble would only exist as a difference
// between left and right, and would cancel wherever the two are heard together (speakers, a
// room). They are not, in an engine or here:
//   - a cylinder that fires 90 degrees after its neighbour blows into a pipe that is still full,
//     and one that fires after a 270 degree pause into one that has emptied: weaker and stronger
//   - a pipe does not carry twice the pressure for two pulses at once: each bank is compressed
//     by itself, so pulses that overlap come out differently from ones that stand alone
//   - the two pipes are not the same length: one bank arrives a little later than the other
// Output is the two pipes' pressure, left and right; audio.js adds the pipe resonances.
// The pulses are placed by crank angle but shaped in real time, so the pitch follows the revs
// while the character of each pulse does not speed up like a tape.
const BANK = [0, 1, 1, 0, 1, 0, 0, 1];
// crank slots (90 degrees each) since the same bank last fired, and what that does to a pulse
const GAP = [2, 2, 1, 3, 2, 2, 1, 3], FILL = [0, 0.62, 1, 1.3];
const LAG = 0.0007;                                  // how much later the right bank's pipe delivers (s)

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 1000, minValue: 300, maxValue: 9500, automationRate: 'a-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor() {
    super();
    this.angle = 0;                                  // position in the 720-degree cycle, 0..1
    this.g = new Float32Array(8).fill(1);            // strength of each cylinder's current pulse
    this.base = [1, 0.9, 0.96, 0.88, 0.98, 0.91, 0.94, 0.87];
    this.seed = 12345;
    this.lp = 0;                                     // noise low-pass state
    this.hpL = 0; this.hpR = 0; this.xL = 0; this.xR = 0;
    this.ring = new Float32Array(256); this.ri = 0;  // the right bank on its way down the longer pipe
  }

  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  process(inputs, outputs, params) {
    const out = outputs[0], L = out[0], R = out[1] || out[0];
    const rpmA = params.rpm, load = params.load[0];
    const sr = this.sr || sampleRate, g = this.g, base = this.base, ring = this.ring;
    const TA = 0.00032;                              // pulse rise time (s): fixed, so no "chipmunk" at high revs
    const hp = Math.exp((-2 * Math.PI * 22) / sr);   // DC blocker
    const lag = Math.min(250, Math.round(LAG * sr));
    const squash = 0.45 + 0.45 * load;               // how hard each pipe is driven
    let angle = this.angle, ri = this.ri;
    for (let i = 0; i < L.length; i++) {
      const rpm = rpmA.length > 1 ? rpmA[i] : rpmA[0];
      const cycle = 120 / rpm;                       // seconds per 720 degrees
      const slotBefore = (angle * 8) | 0;
      angle += 1 / (cycle * sr);
      if (angle >= 1) angle -= 1;
      const slot = (angle * 8) | 0;
      if (slot !== slotBefore) {
        // a cylinder fires: no two combustions are alike, and off the throttle some barely fire
        // (the faster it turns, the less time a pipe has to fill or empty: the difference fades)
        const even = Math.min(1, Math.max(0.35, 1.25 - rpm / 6000));
        let a = base[slot] * (1 + (FILL[GAP[slot]] - 1) * even) * (0.86 + 0.28 * this.rnd());
        if (load < 0.12) { const r = this.rnd(); a *= r < 0.2 ? 0.35 : r > 0.93 ? 1.7 : 0.8; }
        g[slot] = a;
      }
      // decay: partly a fixed time, partly a share of the interval between firings
      const TD = 0.0015 + 0.24 * (cycle / 8);
      let l = 0, r = 0;
      for (let k = 0; k < 8; k++) {
        let a = angle - k / 8; if (a < 0) a += 1;
        const t = a * cycle;                         // seconds since cylinder k fired
        if (t > TD * 9) continue;
        const rise = 1 - Math.exp(-t / TA);
        const p = g[k] * rise * (Math.exp(-t / TD) - 0.42 * Math.exp(-t / (TD * 3.2)));
        if (BANK[k] === 0) l += p; else r += p;
      }
      // each pipe by itself: pressure peaks are squashed, the suction behind them is not
      if (l > 0) l /= 1 + squash * l;
      if (r > 0) r /= 1 + squash * r;
      ring[ri] = r; r = ring[(ri - lag) & 255]; ri = (ri + 1) & 255;
      // turbulence riding on the pulses: the rasp under load
      const w = this.rnd() * 2 - 1;
      this.lp += 0.35 * (w - this.lp);
      const rasp = this.lp * (0.05 + 0.2 * load);
      l *= 1 + rasp * 1.6; r *= 1 + rasp * 1.6;
      const amp = (0.55 + 0.45 * load) * 1.25;
      const mixL = (l * 0.74 + r * 0.5) * amp, mixR = (r * 0.74 + l * 0.5) * amp;
      // remove the standing pressure offset
      this.hpL = hp * (this.hpL + mixL - this.xL); this.xL = mixL;
      this.hpR = hp * (this.hpR + mixR - this.xR); this.xR = mixR;
      L[i] = this.hpL; if (R !== L) R[i] = this.hpR;
    }
    this.angle = angle; this.ri = ri;
    return true;
  }
}

registerProcessor('v8-exhaust', EngineProcessor);
