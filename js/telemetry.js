// Suspension read-out: one bar per wheel showing how far its suspension is compressed, plus
// air time, the last and the highest jump (kept per course, across sessions), and the body's
// pitch and roll. Toggled with G; on by default on the
// proving ground.
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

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
      <div class="rows">
        <div><span>AIR</span><b data-k="air">0.00 s</b></div>
        <div><span>LAST JUMP</span><b data-k="jump">—</b></div>
        <div><span>HIGHEST</span><b data-k="best">—</b></div>
        <div><span>PITCH / ROLL</span><b data-k="att">0° / 0°</b></div>
        <div class="slow hidden" data-k="slow">SLOW MOTION</div>
      </div>`);
    root.append(this.box);
    this.fills = [...this.box.querySelectorAll('.w i')];
    this.cells = [...this.box.querySelectorAll('.w')];
    this.marks = [...this.box.querySelectorAll('.w em')];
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
  // after the finish), whose jumps are shown but do not set records.
  update(v, terrain, counts = true) {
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
      const state = !w.contact ? 'air' : f > 0.96 ? 'max' : '';
      if (this.cells[i]._state !== state) { this.cells[i]._state = state; this.cells[i].className = 'w ' + state; }
    }
    const R = v.R;
    const deg = (s) => { const d = Math.round(Math.asin(Math.max(-1, Math.min(1, s))) * 57.2958); return (d > 0 ? '+' : '') + d + '°'; };
    this._set('air', `${v.airTime.toFixed(2)} s`);
    this._set('jump', this._jump || '—');
    this._set('best', this.best ? jumpText(this.best) : '—');
    this._set('att', `${deg(R[5])} / ${deg(-R[3])}`);
    return record;
  }
}
