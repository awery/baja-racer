// On-screen controls for touch screens, shown while driving when the screen is what the player
// drives with (Input.device). They write to Input.touch and call Input.press(), so the rest of
// the game cannot tell a finger from a key.
//
//   - steering: a thumb put down anywhere on the left half and slid sideways. Where it lands is
//     the centre, so there is nothing to aim for; slid past full lock, the centre follows it, so
//     turning back answers at once. The bar and its knob are only a picture of that.
//   - pedals: bottom right. A finger that slides from one to the next takes that one instead
//     (throttle to brake without lifting); one that drifts off them all keeps what it had.
//   - commands: small buttons at the top, between the lap panel and the map: a picture each and
//     no caption (what each one did is said on screen when it is pressed). They act as the key
//     named in data-key.
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  pause: svg('<path d="M8 5v14M16 5v14" stroke-width="3.2"/>'),
  camera: svg('<rect x="2.5" y="7" width="13" height="10" rx="2"/><path d="M15.5 10.5l6-3v9l-6-3z"/>'),
  reset: svg('<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5"/><path d="M4 4v4h4"/>'),
  lights: svg('<path d="M9.5 6a6 6 0 0 0 0 12h1.5V6z"/><path d="M14.5 7.5h6M14.5 12h7M14.5 16.5h6"/>'),
  // free drive: sliders (truck setup), LO as on a transfer case's lever (low range), a snail
  // (slow motion), bars like the wheels' in the read-out (gauges)
  setup: svg('<path d="M3.5 6.5h17M3.5 12h17M3.5 17.5h17"/><g fill="currentColor" stroke="none"><circle cx="8.5" cy="6.5" r="2.6"/><circle cx="15.5" cy="12" r="2.6"/><circle cx="10.5" cy="17.5" r="2.6"/></g>'),
  low: svg('<text x="12" y="16.6" text-anchor="middle" font-size="13.5" font-weight="800" font-style="italic" fill="currentColor" stroke="none">LO</text>'),
  slow: svg('<circle cx="14" cy="11" r="5.6"/><path d="M14.2 11.2a1.9 1.9 0 1 0 1.9 1.9"/><path d="M21 18H8a4 4 0 0 1-4-4v-4"/><path d="M4 10L2.4 6.8M4 10l1.9-2.9"/>'),
  gauges: svg('<path d="M6 19v-7M12 19V5M18 19v-10" stroke-width="3.4" stroke-linecap="butt"/>'),
};
const button = (key, label, icon) => `<div class="tb" data-key="${key}" role="button" aria-label="${label}">${ICONS[icon]}</div>`;

export class TouchControls {
  // after: the element the layer follows in the page (the HUD: the menus then lie over it)
  // play: a free-drive course, which has commands of its own
  constructor(after, input, play) {
    this.input = input;
    const root = (this.el = el('div', 'touchpad hidden', `
      <div class="tsteer"><i></i></div>
      <div class="tpedals">
        <div class="tp hb" data-t="handbrake"><b>HAND<br>BRAKE</b></div>
        <div class="tp brk" data-t="brake"><b>BRAKE</b></div>
        <div class="tp gas" data-t="throttle"><b>GAS</b></div>
      </div>
      <div class="tbar">
        ${button('Escape', 'Pause', 'pause')}${button('KeyC', 'Camera', 'camera')}${button('KeyR', 'Reset to track', 'reset')}${button('KeyH', 'Headlights', 'lights')}
        ${play ? `<u></u>${button('KeyV', 'Truck setup', 'setup')}${button('KeyL', 'Low range', 'low')}${button('KeyX', 'Slow motion', 'slow')}${button('KeyG', 'Gauges', 'gauges')}` : ''}
      </div>`));
    after.after(root);
    this.guide = root.querySelector('.tsteer');
    this.knob = this.guide.firstChild;
    this.pads = {};
    root.querySelectorAll('[data-t]').forEach((e) => (this.pads[e.dataset.t] = e));
    this.pedals = new Map();            // pointer id -> the pedal that finger is on
    this.steerId = null;                // the pointer that steers
    this.ox = 0; this.R = 64;           // its centre, and the travel to full lock (px)
    this.visible = false;

    root.addEventListener('pointerdown', (e) => this._down(e));
    root.addEventListener('pointermove', (e) => this._move(e));
    root.addEventListener('pointerup', (e) => this._up(e));
    root.addEventListener('pointercancel', (e) => this._up(e));
    root.addEventListener('contextmenu', (e) => e.preventDefault());      // a long press is not a right click
    addEventListener('blur', () => this.release());
  }

  show(on) {
    if (on === this.visible) return;
    this.visible = on;
    this.el.classList.toggle('hidden', !on);
    if (!on) this.release();
  }

  // let go of everything (the layer was hidden, or the page lost the fingers)
  release() {
    this.pedals.clear();
    this.steerId = null;
    this._apply();
  }

  _down(e) {
    e.preventDefault();
    const hit = e.target.closest('[data-key], [data-t]');
    if (hit && hit.dataset.key) {
      this.input.press(hit.dataset.key);
      hit.classList.add('on'); setTimeout(() => hit.classList.remove('on'), 150);
      return;
    }
    // a finger keeps its job wherever it goes (also off the layer, onto a panel lying over it)
    try { this.el.setPointerCapture(e.pointerId); } catch { /* not a live pointer */ }
    if (hit) this.pedals.set(e.pointerId, hit.dataset.t);
    else if (this.steerId === null && e.clientX < innerWidth * 0.55) {
      this.steerId = e.pointerId;
      this.ox = e.clientX;
      this.R = Math.max(52, Math.min(84, innerWidth * 0.075));
      // the picture sits above the thumb, not under it
      this.guide.style.top = Math.max(60, e.clientY - 76) + 'px';
      this._steer(e.clientX);
    }
    this._apply();
  }

  _move(e) {
    if (e.pointerId === this.steerId) { this._steer(e.clientX); return; }
    const on = this.pedals.get(e.pointerId);
    if (!on) return;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const hit = under && this.el.contains(under) ? under.closest('[data-t]') : null;
    if (hit && hit.dataset.t !== on) { this.pedals.set(e.pointerId, hit.dataset.t); this._apply(); }
  }

  _up(e) {
    if (e.pointerId === this.steerId) this.steerId = null;
    else if (!this.pedals.delete(e.pointerId)) return;
    this._apply();
  }

  _steer(x) {
    const R = this.R;
    let dx = x - this.ox;
    if (dx > R) { this.ox = x - R; dx = R; } else if (dx < -R) { this.ox = x + R; dx = -R; }
    // fine near the centre, as for a stick (to the right on screen is a negative steer)
    const u = dx / R;
    this.input.touch.steer = -Math.sign(u) * Math.pow(Math.abs(u), 1.4);
    this.guide.style.setProperty('--r', R + 'px');
    this.guide.style.left = this.ox + 'px';
    this.knob.style.transform = `translateX(${dx.toFixed(1)}px)`;
  }

  _apply() {
    const t = this.input.touch;
    let thr = 0, brk = 0, hb = false;
    for (const p of this.pedals.values()) { if (p === 'throttle') thr = 1; else if (p === 'brake') brk = 1; else hb = true; }
    t.throttle = thr; t.brake = brk; t.handbrake = hb;
    this.pads.throttle.classList.toggle('on', thr > 0);
    this.pads.brake.classList.toggle('on', brk > 0);
    this.pads.handbrake.classList.toggle('on', hb);
    t.steering = this.steerId !== null;
    this.guide.classList.toggle('on', t.steering);
    if (!t.steering) {
      // back to its resting place, bottom left (the style sheet's)
      t.steer = 0;
      this.guide.style.left = this.guide.style.top = '';
      this.knob.style.transform = '';
    }
  }
}
