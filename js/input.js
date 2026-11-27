// Keyboard + gamepad input, merged into one analog control state.
const KEYS = {
  throttle: ['KeyW', 'ArrowUp'], brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], handbrake: ['Space'],
};

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set();           // edge-triggered, cleared each frame
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.kbSteer = 0;
    this.usingGamepad = false;
    this._padPrev = [];
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.down.add(e.code); this.pressed.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
  }

  any(list) { for (const k of list) if (this.down.has(k)) return true; return false; }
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

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = Math.abs(p.axes[0]) > 0.08 ? p.axes[0] : 0;
      const rt = p.buttons[7] ? p.buttons[7].value : 0, lt = p.buttons[6] ? p.buttons[6].value : 0;
      if (ax !== 0 || rt > 0.05 || lt > 0.05) this.usingGamepad = true;
      if (this.usingGamepad && dir === 0) steer = -Math.sign(ax) * Math.pow(Math.abs(ax), 1.6);
      thr = Math.max(thr, rt); brk = Math.max(brk, lt);
      if (p.buttons[0]?.pressed || p.buttons[5]?.pressed) hand = true;      // A / RB
      const edge = (i, code) => { const now = !!p.buttons[i]?.pressed; if (now && !this._padPrev[i]) this.pressed.add(code); this._padPrev[i] = now; };
      edge(3, 'KeyR'); edge(9, 'Enter'); edge(2, 'KeyC'); edge(8, 'Escape'); edge(4, 'KeyH');      // LB: headlights
      break;
    }
    s.throttle = thr; s.brake = brk; s.steer = steer; s.handbrake = hand;
    return s;
  }

  endFrame() { this.pressed.clear(); }
}
