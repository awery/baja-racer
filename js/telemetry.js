// Gauges: one bar per wheel showing how far its suspension is compressed, coloured by the load
// it carries; the driver's throttle, brake, steering and handbrake; air time, the last and the
// highest jump (kept per course, across sessions); and the body's pitch and roll, drawn as a tiny
// truck seen from the side and from behind, tilting against a level line. The tiny trucks carry
// the real one's lamps, lit the same way: tail lamps and the high stop bar that brighten under
// braking, reverse lamps, the two dust lights, and the headlights at the level chosen with H
// (off / low / high / full, which adds the roof bar), with the light they throw ahead.
// Toggled with G; on by default on the proving ground.
//
// Wheel colours, from the suspension force compared with what the wheel carries at rest:
//   blue   light   under 40% (about to lift, or just landed on the other wheels)
//   green  normal
//   amber  heavy   over twice the resting load, or into the bump stop (78% of the travel)
//   red    bottomed out (96% of the travel)
//   dim    the wheel is off the ground
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// Tiny trucks for the attitude display, drawn to the real truck's proportions (about 9 units
// per metre from the side, 11 from behind; the ground is y = 34): side view with the nose to the
// right, rear view from behind. Both carry the spare tyres in the bed, which is what makes the
// outline this truck's. The group with class "tilt" is rotated about the middle of the picture.
// Lamps have class "lamp" and a kind (tail, rev, dusta, dustb, head, roof); "beam" is thrown light.
// They sit where the real truck's do (truckModel.js): the stop bar 1.5 m up at the tail, under the
// spares and above the number, the dust lights on the roof.
// What is lit follows the classes update() puts on the picture's box (see the style sheet).
const SIDE_VIEW = `<svg viewBox="0 0 64 40"><line class="level" x1="2" y1="22" x2="62" y2="22"/><g class="tilt">
  <path class="beam head" d="M55.3,25.2 L66,22.4 L66,29.4 Z"/><path class="beam roof" d="M36,15.7 L66,12.6 L66,21 Z"/>
  <line class="bar" x1="27.4" y1="16.2" x2="26.8" y2="5.5"/>
  <path d="M8.7,26.6 L8.7,21 L24,21.1 L26.5,16.1 L36.3,16.3 L40.9,21.3 L50,22.3 L55.3,24.4 L55.3,26.4 L52.4,27.4 A6,6 0 0 0 40.4,28.4 L23.9,28.4 A6,6 0 0 0 11.9,27.6 Z"/>
  <path class="cut" d="M27.3,17.3 L35.7,17.4 L38.9,20.7 L27.3,20.7 Z"/>
  <line class="bar" x1="26.5" y1="16.3" x2="9.3" y2="20.2"/>
  <rect class="part" x="-4.45" y="-1.6" width="8.9" height="3.2" rx="1.5" transform="translate(16.9 18.4) rotate(-24)"/>
  <rect class="part" x="-4.45" y="-1.6" width="8.9" height="3.2" rx="1.5" transform="translate(12.6 19.3) rotate(-21)"/>
  <circle class="part" cx="17.9" cy="29.55" r="4.45"/><circle class="part" cx="46.4" cy="29.55" r="4.45"/>
  <circle class="cut" cx="17.9" cy="29.55" r="1.9"/><circle class="cut" cx="46.4" cy="29.55" r="1.9"/>
  <rect class="lamp tail" x="8.2" y="21.9" width="1.1" height="2.5"/><rect class="lamp rev" x="8.2" y="24.7" width="1.1" height="1"/>
  <rect class="lamp tail" x="9" y="20.2" width="1.3" height="0.8"/><circle class="lamp dustb" cx="25.4" cy="15.4" r="0.8"/>
  <rect class="lamp head" x="54.4" y="24.5" width="1.1" height="1.5"/><rect class="lamp roof" x="34.1" y="15.2" width="1.9" height="0.9"/></g></svg>`;
const REAR_VIEW = `<svg viewBox="0 0 64 40"><line class="level" x1="2" y1="22" x2="62" y2="22"/><g class="tilt">
  <line class="bar" x1="38.6" y1="12.2" x2="38.9" y2="3.5"/>
  <line class="axle" x1="20.5" y1="29.5" x2="43.5" y2="29.5"/>
  <rect class="part" x="18.6" y="23" width="4" height="11" rx="1.5"/><rect class="part" x="41.4" y="23" width="4" height="11" rx="1.5"/>
  <path d="M22.2,18 L24.3,12.1 L39.7,12.1 L41.8,18 Z"/><path class="cut" d="M25.6,13.3 L38.4,13.3 L39.6,16.9 L24.4,16.9 Z"/>
  <rect class="part" x="26" y="11.6" width="12" height="6.9" rx="3"/>
  <rect x="22.2" y="18" width="19.6" height="7.2" rx="1.2"/>
  <rect class="lamp tail" x="23.4" y="19.2" width="1.5" height="2.5"/><rect class="lamp tail" x="39.1" y="19.2" width="1.5" height="2.5"/>
  <rect class="lamp rev" x="23.4" y="21.9" width="1.5" height="1"/><rect class="lamp rev" x="39.1" y="21.9" width="1.5" height="1"/>
  <rect class="lamp tail" x="29.75" y="18.55" width="4.5" height="0.8"/>
  <circle class="lamp dusta" cx="28.3" cy="11.5" r="0.8"/><circle class="lamp dustb" cx="35.7" cy="11.5" r="0.8"/>
  <rect class="cut" x="29.3" y="19.6" width="5.4" height="3.6" rx="0.6" opacity="0.35"/>
  <line class="bar" x1="24" y1="26.1" x2="40" y2="26.1"/></g></svg>`;

const jumpKey = (id) => 'bajadust.jump.' + id;
const jumpText = (j) => `${j.h.toFixed(1)} m high · ${j.t.toFixed(2)} s · ${j.d.toFixed(0)} m`;

export class Telemetry {
  // trackId: the highest jump is remembered per course
  constructor(root, trackId = 'mesa') {
    this.trackId = trackId;
    this.best = null;            // highest jump so far: { h (m above the ground below), t (s in the air), d (m covered) }
    try { const b = JSON.parse(localStorage.getItem(jumpKey(trackId))); if (b && b.h > 0) this.best = b; } catch { /* no storage */ }
    const bar = (name) => `<div class="w"><i></i><em></em><span>${name}</span></div>`;
    this.box = el('div', 'telemetry hidden', `
      <div class="wheels">${bar('FL')}${bar('FR')}${bar('RL')}${bar('RR')}</div>
      <div class="inputs">
        <div class="pedals"><div class="p brk"><i></i><span>B</span></div><div class="p thr"><i></i><span>T</span></div></div>
        <div class="steer"><i></i></div>
        <div class="hb" data-k="hb">HANDBRAKE</div>
      </div>
      <div class="attitude">
        <div class="att" data-k="pitchBox">${SIDE_VIEW}<b data-k="pitch">0°</b></div>
        <div class="att" data-k="rollBox">${REAR_VIEW}<b data-k="roll">0°</b></div>
      </div>
      <div class="rows">
        <div><span>AIR</span><b data-k="air">0.00 s</b></div>
        <div><span>LAST JUMP</span><b data-k="jump">—</b></div>
        <div><span>HIGHEST</span><b data-k="best">—</b></div>
        <div class="slow hidden" data-k="slow">SLOW MOTION</div>
      </div>`);
    root.append(this.box);
    this.fills = [...this.box.querySelectorAll('.w i')];
    this.cells = [...this.box.querySelectorAll('.w')];
    this.marks = [...this.box.querySelectorAll('.w em')];
    this.thr = this.box.querySelector('.thr i'); this.brk = this.box.querySelector('.brk i'); this.steer = this.box.querySelector('.steer i');
    this.loads = [1, 1, 1, 1];   // smoothed load of each wheel, relative to its load at rest
    this.tilts = [...this.box.querySelectorAll('.tilt')];      // [side view, rear view]
    this.k = {};
    this.box.querySelectorAll('[data-k]').forEach((e) => (this.k[e.dataset.k] = e));
    this.visible = false;
    this._last = {};
    this._air = null;            // jump in progress: { x, z, t, h }
    this._marked = null;         // rest position the ride-height ticks were last drawn for
    this.headlights = 2;         // 0 off, 1 low, 2 high, 3 full: as the real truck's (it starts on high)
  }

  setHeadlights(level) { this.headlights = level; }

  // the truck was put somewhere else: a jump in progress did not end in a landing
  cancelJump() { this._air = null; }

  setVisible(on) { this.visible = on; this.box.classList.toggle('hidden', !on); }
  toggle() { this.setVisible(!this.visible); return this.visible; }
  setSlow(on) { this.k.slow.classList.toggle('hidden', !on); }

  _set(key, text) { if (this._last[key] !== text) { this._last[key] = text; this.k[key].textContent = text; } }

  // terrain: for the height above ground during a jump. Returns true when a jump has just set a
  // new height record worth announcing. `counts`: false while the autopilot is driving (menu,
  // after the finish), whose jumps are shown but do not set records. `input`: what the driver is
  // asking for ({ throttle, brake, steer (+1 = full left), handbrake }).
  update(v, terrain, counts = true, input = null) {
    let record = false;
    // jumps are tracked even while hidden, so the read-out is right when it is switched on
    if (v.airTime > 0) {
      if (!this._air) this._air = { x: v.pos.x, z: v.pos.z, t: 0, h: 0 };
      this._air.t = v.airTime;
      this._air.h = Math.max(this._air.h, v.pos.y - v.spec.cgHeight - terrain.heightAt(v.pos.x, v.pos.z));
    } else if (this._air) {
      const a = this._air; this._air = null;
      if (a.t > 0.25) {
        const j = { h: a.h, t: a.t, d: Math.hypot(v.pos.x - a.x, v.pos.z - a.z) };
        this._jump = jumpText(j);
        if (counts && (!this.best || j.h > this.best.h + 0.05)) {
          record = j.h >= 1;                       // small hops are not news
          this.best = j;
          try { localStorage.setItem(jumpKey(this.trackId), JSON.stringify(j)); } catch { /* no storage */ }
        }
      }
    }
    if (!this.visible) return record;
    if (this._marked !== v.wheels[0].rest) {
      // tick at ride height (where the suspension sits at rest; the setup panel can move it)
      v.wheels.forEach((w, i) => { this.marks[i].style.bottom = `${((w.rest / w.travel) * 100).toFixed(0)}%`; });
      this._marked = v.wheels[0].rest;
    }
    for (let i = 0; i < 4; i++) {
      const w = v.wheels[i], f = Math.min(1, Math.max(0, w.compVis / w.travel));
      this.fills[i].style.height = `${(f * 100).toFixed(1)}%`;
      const load = (this.loads[i] += ((w.contact ? w.fs / w.staticLoad : 0) - this.loads[i]) * 0.35);
      const state = !w.contact ? 'air' : f > 0.96 ? 'max' : load > 2 || f > 0.78 ? 'over' : load < 0.4 ? 'under' : '';
      if (this.cells[i]._state !== state) { this.cells[i]._state = state; this.cells[i].className = 'w ' + state; }
    }
    // attitude: pitch is positive nose-up, roll positive leaning to the truck's left. Both pictures
    // turn anticlockwise for positive values (the side view faces right, the rear view is seen from behind).
    const R = v.R;
    const angle = (s) => Math.asin(Math.max(-1, Math.min(1, s))) * 57.2958;
    const pitch = angle(R[5]), roll = angle(-R[3]);
    // lamps: the same conditions as the real truck's (truckModel.js)
    const lamps = (v.brake > 0.05 ? ' braking' : '') + (v.gear < 0 ? ' reversing' : '') + ' hl' + this.headlights;
    [pitch, roll].forEach((a, i) => {
      this.tilts[i].setAttribute('transform', `rotate(${(-a).toFixed(1)} 32 22)`);
      const box = this.k[i ? 'rollBox' : 'pitchBox'], cls = 'att' + (Math.abs(a) > 40 ? ' tipping' : Math.abs(a) > 25 ? ' steep' : '') + lamps;
      if (box.className !== cls) box.className = cls;
      const d = Math.round(a);
      this._set(i ? 'roll' : 'pitch', (d > 0 ? '+' : '') + d + '°');
    });
    if (input) {
      this.thr.style.height = `${(Math.min(1, Math.max(0, input.throttle)) * 100).toFixed(0)}%`;
      this.brk.style.height = `${(Math.min(1, Math.max(0, input.brake)) * 100).toFixed(0)}%`;
      this.steer.style.left = `${(50 - Math.max(-1, Math.min(1, input.steer)) * 50).toFixed(1)}%`;
      const hb = input.handbrake ? 'hb on' : 'hb';
      if (this.k.hb.className !== hb) this.k.hb.className = hb;
    }
    this._set('air', `${v.airTime.toFixed(2)} s`);
    this._set('jump', this._jump || '—');
    this._set('best', this.best ? jumpText(this.best) : '—');
    return record;
  }
}
