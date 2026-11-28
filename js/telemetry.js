// Gauges: one bar per wheel showing how far its suspension is compressed, coloured by the load
// it carries; the driver's throttle, brake, steering and handbrake; air time, the last and the
// highest jump (kept per course, across sessions); and the body's pitch and roll, drawn as a tiny
// truck seen from the side and from behind, tilting against a level line.
// Toggled with G; on by default on the proving ground.
//
// Wheel colours, from the suspension force compared with what the wheel carries at rest:
//   blue   light   under 40% (about to lift, or just landed on the other wheels)
//   green  normal
//   amber  heavy   over twice the resting load, or into the bump stop (78% of the travel)
//   red    bottomed out (96% of the travel)
//   dim    the wheel is off the ground
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

// Tiny trucks for the attitude display: side view (nose to the right) and rear view. The group
// with class "tilt" is rotated about the middle of the picture.
const SIDE_VIEW = `<svg viewBox="0 0 64 40"><line class="level" x1="2" y1="22" x2="62" y2="22"/><g class="tilt">
  <path d="M7,25 L7,17 L25,17 L30,9.5 L42,9.5 L46.5,17 L57,18.5 L58,25 Z"/><path class="glass" d="M31.5,11.5 L41,11.5 L44,17 L28.5,17 Z"/>
  <circle cx="18" cy="27" r="6.2"/><circle cx="47" cy="27" r="6.2"/><circle class="hub" cx="18" cy="27" r="2.3"/><circle class="hub" cx="47" cy="27" r="2.3"/></g></svg>`;
const REAR_VIEW = `<svg viewBox="0 0 64 40"><line class="level" x1="2" y1="22" x2="62" y2="22"/><g class="tilt">
  <rect x="13" y="19" width="8" height="14.5" rx="2.2"/><rect x="43" y="19" width="8" height="14.5" rx="2.2"/>
  <path d="M19,25 L19,15 L24.5,15 L26.5,7.5 L37.5,7.5 L39.5,15 L45,15 L45,25 Z"/><path class="glass" d="M27.6,9.5 L36.4,9.5 L37.6,14 L26.4,14 Z"/>
  <rect class="lamp" x="20.5" y="17" width="3" height="4.5"/><rect class="lamp" x="40.5" y="17" width="3" height="4.5"/></g></svg>`;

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
    this._marked = false;
  }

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
    if (!this._marked) {
      // tick at ride height (where the suspension sits at rest)
      v.wheels.forEach((w, i) => { this.marks[i].style.bottom = `${(((w.front ? v.spec.front : v.spec.rear).droop / w.travel) * 100).toFixed(0)}%`; });
      this._marked = true;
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
    [pitch, roll].forEach((a, i) => {
      this.tilts[i].setAttribute('transform', `rotate(${(-a).toFixed(1)} 32 22)`);
      const box = this.k[i ? 'rollBox' : 'pitchBox'], cls = 'att' + (Math.abs(a) > 40 ? ' tipping' : Math.abs(a) > 25 ? ' steep' : '');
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
