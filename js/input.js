// Keyboard + gamepad + touch input, merged into one analog control state.
// (The touch controls are drawn and read in touch.js, which writes `touch` here and calls press().)
//
// Two kinds of key, so that the game works on any keyboard layout (AZERTY, QWERTZ, Dvorak...):
//   - the driving cluster (throttle / brake / steer, and the look keys either side of throttle) goes
//     by the key's position on the keyboard. On AZERTY that is Z Q S D with A and E, without any
//     setting. `labels` says what is printed on those keys, for the on-screen help.
//   - one-letter commands (M mute, H headlights, ...) go by the letter printed on the key.
const KEYS = {
  throttle: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], handbrake: ['Space'],
};

const POSITIONAL = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE'];
// A key's name by what is printed on it: 'KeyM' for the key that types m, wherever it sits.
// Keys that type no Latin letter keep their positional name (Enter, arrows, and every key of a
// non-Latin layout such as Cyrillic) - except a letter position that types punctuation, like the
// comma where QWERTY has M on AZERTY, which must not count as that letter.
function byLabel(e) {
  const k = e.key || '';
  if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase();
  if (k.length === 1 && k.charCodeAt(0) < 128 && e.code.startsWith('Key')) return 'Char' + k;
  return e.code;
}

export class Input {
  constructor() {
    this.down = new Set();              // held keys, by position
    this.downLabel = new Set();         // held keys, by label
    this.pressed = new Set();           // key presses by label, edge-triggered, cleared each frame
    this.labels = Object.fromEntries(POSITIONAL.map((c) => [c, c.slice(3)]));
    this.onLabels = null;               // called with `labels` when they turn out to differ
    // look: where the camera should sit around the truck, in radians from straight behind
    // (positive = round to the truck's left side, +-PI = in front of it, looking back)
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false, look: 0 };
    this._lookSide = 1;
    this.kbSteer = 0;
    this.usingGamepad = false;
    this._padPrev = [];
    this._padAt = [0, 0, 0];            // stick and triggers where they last counted as used
    // what the fingers on the screen ask for (steering is analog, like a stick's)
    this.touch = { steering: false, steer: 0, throttle: 0, brake: 0, handbrake: false };
    // what the player is driving with, by what was used last: 'keys' | 'pad' | 'touch'. The
    // on-screen controls show for 'touch' only. A phone or tablet starts there; a laptop with a
    // touch screen (a mouse or trackpad is its first pointer) only once the screen is touched.
    this.device = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.device = 'touch'; }, true);
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.device = 'keys';
      this.down.add(e.code); this.downLabel.add(byLabel(e)); this.pressed.add(byLabel(e));
      // Enter on a menu button reached with Tab presses that button: it is not a command as well
      if (e.key === 'Enter' && e.target.closest?.('button')) return;
      // browsers without the layout API: learn the labels as the keys get used
      if (POSITIONAL.includes(e.code) && /^[a-z]$/i.test(e.key)) this._setLabels({ [e.code]: e.key.toUpperCase() });
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.down.delete(e.code); this.downLabel.delete(byLabel(e)); });
    addEventListener('blur', () => { this.down.clear(); this.downLabel.clear(); });
    // Chromium can say up front what is printed on each key
    navigator.keyboard?.getLayoutMap?.().then((map) => {
      const found = {};
      for (const c of POSITIONAL) { const k = map.get(c); if (k && /^[a-z]$/i.test(k)) found[c] = k.toUpperCase(); }
      this._setLabels(found);
    }).catch(() => {});
  }

  _setLabels(found) {
    let changed = false;
    for (const [c, k] of Object.entries(found)) if (this.labels[c] !== k) { this.labels[c] = k; changed = true; }
    if (changed && this.onLabels) this.onLabels(this.labels);
  }

  any(list) { for (const k of list) if (this.down.has(k)) return true; return false; }
  // a command from somewhere other than the keyboard (an on-screen button), under its key's name
  press(code) { this.pressed.add(code); }
  // true once per key press
  hit(...codes) { for (const c of codes) if (this.pressed.has(c)) return true; return false; }

  update(dt) {
    const s = this.state;
    let thr = this.any(KEYS.throttle) ? 1 : 0, brk = this.any(KEYS.brake) ? 1 : 0;
    const dir = (this.any(KEYS.left) ? 1 : 0) - (this.any(KEYS.right) ? 1 : 0);
    // keyboard steering eases in and snaps back a little faster
    const rate = dir === 0 ? 5.5 : (Math.sign(dir) !== Math.sign(this.kbSteer) && this.kbSteer !== 0 ? 9 : 3.6);
    const d = dir - this.kbSteer;
    this.kbSteer += Math.sign(d) * Math.min(Math.abs(d), rate * dt);
    let steer = this.kbSteer, hand = this.any(KEYS.handbrake);
    // held keys: the two either side of throttle swing the camera to the truck's left / right side,
    // B (or both together) to the front
    const lq = this.down.has('KeyQ'), le = this.down.has('KeyE');
    if (lq !== le) this._lookSide = lq ? 1 : -1;
    let look = (this.downLabel.has('KeyB') || (lq && le)) ? Math.PI * this._lookSide : lq ? Math.PI / 2 : le ? -Math.PI / 2 : 0;

    const p = this._pad();
    if (p) {
      const ax = Math.abs(p.axes[0]) > 0.08 ? p.axes[0] : 0;
      const rt = p.buttons[7] ? p.buttons[7].value : 0, lt = p.buttons[6] ? p.buttons[6].value : 0;
      if (ax !== 0 || rt > 0.05 || lt > 0.05) this.usingGamepad = true;
      // the pad is what the player drives with once something on it moves, not while a worn stick
      // or trigger rests off centre, and not under a finger that is driving: the on-screen
      // controls would go from under it
      const at = [ax, rt, lt], f = this.touch;
      if (!(f.steering || f.throttle || f.brake || f.handbrake) && at.some((v, i) => Math.abs(v - this._padAt[i]) > 0.15)) { this._padAt = at; this.device = 'pad'; }
      if (this.usingGamepad && dir === 0) steer = -Math.sign(ax) * Math.pow(Math.abs(ax), 1.6);
      thr = Math.max(thr, rt); brk = Math.max(brk, lt);
      // right stick: orbit the camera, half way = side view, full = front view. Only on pads with
      // the standard layout: on others axes[2] can be a trigger resting at -1, which would hold the
      // camera on the front view
      const rx = p.mapping === 'standard' && p.axes.length > 2 && Math.abs(p.axes[2]) > 0.15 ? p.axes[2] : 0;
      if (rx !== 0 && look === 0) look = -Math.sign(rx) * ((Math.abs(rx) - 0.15) / 0.85) * Math.PI;
      if (p.buttons[0]?.pressed || p.buttons[5]?.pressed) hand = true;      // A / RB
    }
    const t = this.touch;
    if (t.steering && dir === 0) steer = t.steer;
    thr = Math.max(thr, t.throttle); brk = Math.max(brk, t.brake); hand = hand || t.handbrake;
    s.throttle = thr; s.brake = brk; s.steer = steer; s.handbrake = hand; s.look = look;
    return s;
  }

  // the first connected pad
  _pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  // Gamepad command buttons, as presses like the keys' (Y = R, Start = Enter, X = C, Back = Escape,
  // LB = H, D-pad up = Backspace, D-pad down = low range, under its own name so it does not change the menu's lighting). Call at the start of a frame, before the presses are read: endFrame() clears them.
  pollPad() {
    const p = this._pad();
    if (!p) return;
    const edge = (i, code) => { const now = !!p.buttons[i]?.pressed; if (now && !this._padPrev[i]) { this.pressed.add(code); this.device = 'pad'; } this._padPrev[i] = now; };
    edge(3, 'KeyR'); edge(9, 'Enter'); edge(2, 'KeyC'); edge(8, 'Escape'); edge(4, 'KeyH'); edge(12, 'Backspace'); edge(13, 'PadLow');
  }

  endFrame() { this.pressed.clear(); }
}
