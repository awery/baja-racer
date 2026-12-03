// Dynamic resolution: keeps the frame rate up on slower GPUs by drawing fewer pixels. It finds out
// what the machine can do by trying, and remembers what it found: a resolution that was too much
// is left alone for a while, for twice as long every time it turns out too much again, instead of
// being tried every few seconds (each try costs a couple of slow seconds and two resizes).
// DOM-free: the caller applies `ratio`, the pixel ratio to draw at.
const SLOW = 19.5, VERY_SLOW = 26, FAST = 17.2;      // average frame time (ms)
const CHECK = 2;                                     // seconds between looks at the average
const AFTER_DROP = 25, BETWEEN_RAISES = 6;           // seconds before the next raise
const ON_TRIAL = 12;                                 // a slowdown this soon after a raise is the raise's doing
const LONGEST = 300;                                 // longest wait before a failed resolution is tried again
const FORGET = 180;                                  // seconds one has to hold before its failures are forgotten

export class Resolution {
  constructor(max, min, start = max) {
    this.max = max; this.min = min;
    this.ratio = Math.min(max, Math.max(min, start));
    this.avg = 16; this.timer = 0;
    this.hold = this.ratio < max ? AFTER_DROP : 0;   // (starting from what an earlier visit found out)
    this.before = this.ratio; this.sinceRaise = Infinity;
    this.failed = Infinity;                          // the lowest resolution known to be too much
    this.patience = AFTER_DROP; this.retry = 0;      // how long that one is left alone, and what is left of it
    this.held = 0;                                   // how long it has held after all
  }

  // Call every frame with its length in seconds. `watching`: whether frames say anything about the
  // GPU just now (not while paused or in the background). True when `ratio` has changed.
  frame(dt, watching) {
    this.hold -= dt; this.retry -= dt; this.sinceRaise += dt;
    if (this.ratio >= this.failed) this.held += dt;
    if (this.held > FORGET) { this.failed = Infinity; this.patience = AFTER_DROP; this.held = 0; }
    // a frame that spans a hidden tab (or another long stall) is left out of the average
    if (dt < 0.25) { this.avg += (dt * 1000 - this.avg) * 0.05; this.timer += dt; }
    if (this.timer <= CHECK || !watching) return false;
    this.timer = 0;
    if (this.avg > SLOW && this.ratio > this.min) { this._drop(); return true; }
    return this.avg < FAST && this.ratio < this.max && this.hold <= 0 && this._raise();
  }

  _drop() {
    const r = this.ratio;
    if (r >= this.failed * 0.97) {                   // no better than last time
      this.patience = Math.min(LONGEST, this.patience * 2);
      this.failed = Math.min(this.failed, r);
    } else this.failed = r;
    this.retry = this.patience;
    // a raise that did not work out goes back to what did
    this.ratio = Math.max(this.min, this.sinceRaise < ON_TRIAL ? this.before : r * (this.avg > VERY_SLOW ? 0.8 : 0.9));
    this.hold = AFTER_DROP; this.sinceRaise = Infinity; this.held = 0;
  }

  _raise() {
    const next = Math.min(this.max, this.ratio * 1.06);
    if (next >= this.failed * 0.97 && this.retry > 0) return false;
    this.before = this.ratio; this.ratio = next;
    this.hold = BETWEEN_RAISES; this.sinceRaise = 0;
    return true;
  }
}
