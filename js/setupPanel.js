// Truck setup panel: sliders that change the truck while you drive (Proving Ground only, so lap
// times on the race courses stay comparable). The values are multipliers of the stock truck (see
// Vehicle.applySetup); the panel keeps them in the browser between sessions.
import { STOCK_SETUP, DIFF_OPEN, DIFF_LSD, DIFF_LOCKED } from './vehicle.js';

const pct = (v) => Math.round(v * 100) + '%';
const DIFFS = [[DIFF_OPEN, 'Open'], [DIFF_LSD, 'LSD'], [DIFF_LOCKED, 'Locked']];
const DIFF_TIP = 'Open: both wheels get the same drive, so the one with less grip (or in the air) sets it for both, but the axle turns freely. LSD (stock): each wheel puts down what it can. Locked: both wheels turn together, so drive goes where the grip is, but the axle scrubs in turns and pushes the truck wide.';
// Sliders: key, label, min, max, step, how to show the value, what it does (tooltip).
// Choices: key, label, null, [[value, name], ...], tooltip.
const PARAMS = [
  ['springs', 'Springs', 0.5, 2, 0.05, pct, 'Spring stiffness. Soft soaks up bumps but bottoms out and wallows; stiff stays flat but skips over rough ground.'],
  ['damping', 'Dampers', 0.4, 2, 0.05, pct, 'Shock absorber strength. Low lets the truck bounce after a bump; high holds it down but passes the hits on.'],
  ['rideHeight', 'Ride height', -0.1, 0.12, 0.01, (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + ' cm', 'Where in its travel the suspension rests. Higher gives more room to compress and clears rocks, but tips over more easily.'],
  ['antiRoll', 'Anti-roll bars', 0, 2.5, 0.05, pct, 'How strongly the left and right wheels are tied together. More keeps the body level in corners; less lets each wheel follow the ground.'],
  ['power', 'Engine power', 0.5, 1.5, 0.05, pct, 'Engine output. From rest the tyres are the limit, so more power mostly shows at speed and on climbs.'],
  ['finalDrive', 'Final drive', 3.73, 5.38, 0.01, (v) => v.toFixed(2) + ' : 1', 'Axle ratio. Shorter (a higher number) pulls harder at low speed and climbs better, but shifts sooner and runs out of revs at the top: 5.38 tops out at about 155 km/h. Stock (3.73) already reaches the truck\'s top speed, so there is nothing to gain going longer.'],
  ['frontDrive', 'Drive to front', 0, 1, 0.05, (v) => (v === 0 ? 'rear only' : v === 1 ? 'front only' : pct(v)), 'Share of the drive sent to the front wheels. 0% is rear-wheel drive: slides and spins its wheels. The stock truck sends 30% forward.'],
  ['frontDiff', 'Front diff', null, DIFFS, DIFF_TIP],
  ['rearDiff', 'Rear diff', null, DIFFS, DIFF_TIP],
  ['aids', 'Stability aid', null, [[1, 'On'], [0, 'Off']], 'On (stock): the truck straightens itself as soon as it starts to slide, and spinning wheels keep their side grip. Off: it slides as far as you drive it to, and wheelspin breaks the driven wheels loose, so it can power-slide and drift (and spin). Only a slide past about 30 degrees is still reined in.'],
  ['grip', 'Tyre grip', 0.7, 1.3, 0.05, pct, 'How much the tyres hold, on every surface.'],
  ['pressure', 'Tyre pressure', 8, 40, 1, (v) => `${v} psi · ${(v * 0.0689).toFixed(1)} bar`, 'Aired down, the tyres float over sand and mud and pull away where hard tyres dig in, but they steer lazily and roll harder on hard ground, and big hits squash them to the rim. Pumped up, they are sharp on the lake bed and bog down in soft ground. Stock is 22 psi.'],
];
const isChoice = (p) => p[2] === null;
const PRESETS = [
  ['Stock', {}],
  ['Soft', { springs: 0.7, damping: 0.75, antiRoll: 0.5, rideHeight: 0.03 }],
  ['Stiff', { springs: 1.6, damping: 1.4, antiRoll: 1.6, rideHeight: -0.04 }],
  ['Crawler', { springs: 0.85, damping: 1.1, antiRoll: 0.3, rideHeight: 0.1, power: 0.8, frontDrive: 0.5, grip: 1.15, pressure: 12, finalDrive: 5.38, frontDiff: DIFF_LOCKED, rearDiff: DIFF_LOCKED }],
  ['Sand', { springs: 0.85, rideHeight: 0.04, power: 1.15, frontDrive: 0.4, pressure: 12, finalDrive: 4.11 }],
  ['Rear-drive', { frontDrive: 0, power: 1.2, antiRoll: 1.3, rearDiff: DIFF_LOCKED, aids: 0 }],
];
const KEY = 'bajadust.setup';

export class SetupPanel {
  // onChange(setup) is called with the full setup whenever a value changes
  constructor(root, onChange) {
    this.onChange = onChange;
    this.values = { ...STOCK_SETUP };
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      for (const p of PARAMS) {
        const k = p[0], v = saved && saved[k];
        if (typeof v !== 'number' || !isFinite(v)) continue;
        if (isChoice(p)) { if (p[3].some(([c]) => c === v)) this.values[k] = v; }
        else this.values[k] = Math.min(p[3], Math.max(p[2], v));
      }
    } catch { /* no storage, or nothing saved */ }
    const box = (this.box = document.createElement('div'));
    box.className = 'setup hidden';
    const row = (p) => isChoice(p)
      ? `<div class="row" title="${p[4]}"><span>${p[1]}</span><div class="seg">${p[3].map(([v, name]) => `<button data-c="${p[0]}" data-v="${v}" tabindex="-1">${name}</button>`).join('')}</div></div>`
      : `<label class="row" title="${p[6]}"><span>${p[1]}</span><input type="range" data-k="${p[0]}" min="${p[2]}" max="${p[3]}" step="${p[4]}" tabindex="-1"><i data-t="${p[0]}"></i></label>`;
    box.innerHTML = `<div class="hd"><b>TRUCK SETUP</b><span data-close><kbd>V</kbd> close</span></div>
      ${PARAMS.map(row).join('')}
      <div class="presets">${PRESETS.map(([name], i) => `<button data-preset="${i}" tabindex="-1">${name}</button>`).join('')}</div>
      <div class="note">Changes apply as you drive. Races always use the stock truck.</div>`;
    root.append(box);
    this.inputs = {}; this.texts = {};
    box.querySelectorAll('input').forEach((e) => (this.inputs[e.dataset.k] = e));
    box.querySelectorAll('[data-t]').forEach((e) => (this.texts[e.dataset.t] = e));
    box.addEventListener('input', (e) => {
      const k = e.target.dataset.k;
      if (!k) return;
      this.values[k] = Number(e.target.value);
      this._show(); this._emit();
    });
    // hand the keyboard back to the driving as soon as a control is let go
    box.addEventListener('change', (e) => e.target.blur());
    box.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]'), b = e.target.closest('[data-preset]');
      if (e.target.closest('[data-close]')) { this.setVisible(false); return; }      // (the way out on a touch screen)
      if (c) { this.values[c.dataset.c] = Number(c.dataset.v); c.blur(); }
      else if (b) { this.values = { ...STOCK_SETUP, ...PRESETS[Number(b.dataset.preset)][1] }; b.blur(); }
      else return;
      this._show(); this._emit();
    });
    this.visible = false;
    this._show();
  }

  get isStock() { return PARAMS.every(([k]) => Math.abs(this.values[k] - STOCK_SETUP[k]) < 1e-6); }
  setVisible(on) { this.visible = on; this.box.classList.toggle('hidden', !on); }
  toggle() { this.setVisible(!this.visible); return this.visible; }

  _show() {
    for (const p of PARAMS) {
      const k = p[0], changed = Math.abs(this.values[k] - STOCK_SETUP[k]) > 1e-6;
      if (isChoice(p)) {
        this.box.querySelectorAll(`[data-c="${k}"]`).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === this.values[k]));
        this.box.querySelector(`[data-c="${k}"]`).parentNode.classList.toggle('changed', changed);
      } else {
        this.inputs[k].value = this.values[k];
        this.texts[k].textContent = p[5](this.values[k]);
        this.texts[k].classList.toggle('changed', changed);
      }
    }
  }

  _emit() {
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* no storage */ }
    this.onChange({ ...this.values });
  }
}
