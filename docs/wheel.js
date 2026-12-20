/* Rolodex wheel: renders a list of cards on a rotary wheel in CSS 3D and spins it.
 * Self-contained so it can be dropped into another app with style.css.
 *
 *   const w = new RolodexWheel(stageEl, wheelEl, rigEl, {
 *     render(card, i) -> html string for the inside of <article class="card">,
 *     cardClass(card) -> extra class names,
 *     onOpen(card, el), onMove(index, count), onTick(), onSnap()
 *   });
 *   w.setList(cards, keepId); w.spinTo(i); w.spinOnto(i) (long showy spin); w.redraw();
 *
 * Only ~14 cards around the front are in the DOM. Everything animates with transform/opacity.
 */
(function () {
const AHEAD = 4, BEHIND = 9;             // cards rendered either side of the front one
const BACK = 10.5, FALL = 76, FALL2 = 5;  // degrees: lean of each card behind, drop of the card just passed, then each after
const PX = 56;                            // finger travel per card
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function angle(d) {                       // d = card index minus wheel position; 0 faces you
  if (d >= 0) return d * BACK;
  if (d >= -1) return d * FALL;
  return -FALL + (d + 1) * FALL2;
}

class RolodexWheel {
  constructor(stage, wheel, rig, opt) {
    this.stage = stage; this.wheel = wheel; this.rig = rig; this.o = opt;
    this.list = []; this.pos = 0; this.nodes = new Map();
    this.raf = 0; this.target = 0; this.vel = 0; this.last = 0; this.w = 0.016; this.zeta = 0.62;
    this.j = 0; this.jv = 0; this.prevVel = 0; this.lastTick = -1; this.tickAt = 0;
    this.drag = null; this.press = 0;
    this.bind();
    new ResizeObserver(() => { this.geom(); this.draw(); }).observe(stage);
    this.geom();
  }
  // ---- layout -------------------------------------------------------------
  geom() {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h) return;
    const W = Math.round(Math.min(w * 0.7, 400, (h - 150) * 0.95));
    const H = Math.round(W * 0.7), R = Math.round(H * 0.13);
    const K = Math.round(W * 0.12), D = Math.round(R * 2.1), baseH = Math.round(W * 0.18);
    const up = R + H + 64, down = R * 1.7 + baseH + 26;        // the object above and below the axle (tabs fan up ~60px)
    const axle = Math.round(up + Math.max(0, h - up - down) * 0.42);
    const s = this.stage.style;
    s.setProperty('--W', W + 'px'); s.setProperty('--H', H + 'px'); s.setProperty('--R', R + 'px');
    s.setProperty('--K', K + 'px'); s.setProperty('--D', D + 'px');
    s.setProperty('--axle', axle + 'px'); s.setProperty('--baseH', baseH + 'px');
    s.setProperty('--po', (axle - R - H - Math.max(700, h * 1.15)) + 'px');   // eye well above, so every tab behind shows
    s.setProperty('--fs', Math.max(14, Math.min(18, W / 21)).toFixed(1) + 'px');
  }
  // ---- drawing ------------------------------------------------------------
  draw() {
    const n = this.list.length, pos = this.pos;
    const lo = Math.max(0, Math.floor(pos) - AHEAD), hi = Math.min(n - 1, Math.ceil(pos) + BEHIND);
    const keep = new Set();
    for (let i = lo; i <= hi; i++) {
      const c = this.list[i]; let el = this.nodes.get(c.id);
      if (!el) {
        el = document.createElement('article');
        el.className = 'card s' + (i % 4) + ' ' + (this.o.cardClass ? this.o.cardClass(c) : '');
        el.innerHTML = this.o.render(c, i);
        this.nodes.set(c.id, el); this.wheel.appendChild(el);
      }
      el.dataset.i = i;
      keep.add(c.id);
      const d = i - pos, a = angle(d);
      el.style.transform = `rotateX(${a.toFixed(2)}deg)`;
      el.style.zIndex = 1000 - Math.round(d * 10);
      el.style.setProperty('--s', (d > 0 ? Math.min(0.62, d * 0.06) : Math.min(0.5, -d * 0.4)).toFixed(3));
      el.style.setProperty('--o', d < 0 ? Math.max(0, 1 + d * 2.6).toFixed(3) : 1);
      el.style.setProperty('--lit', Math.max(0, 1 - Math.abs(d) * 1.6).toFixed(3));
      el.style.opacity = d < -0.25 ? Math.max(0, 1 + (d + 0.25) * 2.2).toFixed(3) : '';   // a card flipped past fades away
      el.style.visibility = a > 95 || d < -0.7 ? 'hidden' : '';
      el.classList.toggle('front', Math.abs(d) < 0.5);
    }
    for (const [id, el] of this.nodes) if (!keep.has(id)) { el.remove(); this.nodes.delete(id); }
    // the knobs' grip ridges travel with the spin; the whole rig squashes and stretches with the jiggle
    this.stage.style.setProperty('--spin', (pos * 11).toFixed(1) + 'px');
    const j = 0.04 * Math.tanh(this.j / 0.04), p = this.press;   // soft limit: never flat-tops
    this.rig.style.transform = (j || p) ? `scale(${(1 + j * 0.55 - p * 0.012).toFixed(4)}, ${(1 - j - p * 0.02).toFixed(4)})` : '';
    this.stage.style.setProperty('--j', j.toFixed(4));
    const idx = Math.round(pos);
    if (idx !== this.lastTick) {
      if (this.lastTick !== -1 && idx >= 0 && idx < n && this.o.onTick) {
        const now = performance.now();
        if (now - this.tickAt > 28) { this.tickAt = now; this.o.onTick(); }
      }
      this.lastTick = idx;
    }
    if (this.o.onMove) this.o.onMove(Math.min(n, Math.max(1, idx + 1)), n);
  }
  setList(list, keepId) {
    const frontId = keepId !== undefined ? keepId : (this.list[Math.round(this.pos)] || {}).id;
    this.list = list;
    const k = frontId == null ? -1 : list.findIndex(c => c.id === frontId);
    this.stop(); this.pos = this.target = k >= 0 ? k : 0; this.lastTick = Math.round(this.pos);
    this.nodes.forEach(el => el.remove()); this.nodes.clear();
    this.draw();
    if (!reduce()) {                       // new deck lands with a little bounce
      this.wheel.classList.remove('deal'); void this.wheel.offsetWidth; this.wheel.classList.add('deal');
      this.kick(0.3);
    }
  }
  redraw() { this.nodes.forEach(el => el.remove()); this.nodes.clear(); this.draw(); }
  front() { return this.list[Math.round(this.raf ? this.target : this.pos)]; }
  // ---- motion -------------------------------------------------------------
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; this.vel = 0; this.w = 0.016; this.zeta = 0.62; }
  clamp(t) { return Math.max(0, Math.min(this.list.length - 1, t)); }
  spinTo(t, v0 = 0) {
    this.target = this.clamp(Math.round(t)); this.vel = v0;
    if (reduce()) { this.zeta = 1; this.w = 0.03; }
    this.loop();
  }
  spinOnto(i) {                            // a showy spin from a few cards away
    const n = this.list.length;
    if (reduce()) { this.pos = i; this.draw(); return; }
    this.pos = i >= 8 ? Math.max(0, i - 16) : Math.min(n - 1, i + 9);
    this.draw(); this.w = 0.0085; this.zeta = 0.7; this.target = i; this.vel = 0; this.loop();
  }
  kick(v) { if (reduce()) return; this.jv += v * 0.002; this.loop(); }
  loop() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(t => this.step(t)); } }
  step(now) {
    const dt = Math.min(32, now - this.last); this.last = now;
    const w = this.w, z = this.zeta;
    const spinning = !this.drag;
    if (spinning) {
      const prev = this.vel;
      this.vel += (-w * w * (this.pos - this.target) - 2 * z * w * this.vel) * dt;
      this.pos += this.vel * dt;
      const acc = (this.vel - prev) / Math.max(1, dt);
      if (!reduce()) this.jv += Math.max(-0.00003, Math.min(0.00003, acc * 0.08)) * dt;   // the body reacts to the wheel's acceleration
    }
    // jiggle spring: squash and stretch with a soft bounce
    const kw = 0.022;
    this.jv += (-kw * kw * this.j - 2 * 0.28 * kw * this.jv) * dt;
    this.j = Math.max(-0.2, Math.min(0.2, this.j + this.jv * dt));
    const settled = Math.abs(this.pos - this.target) < 0.0015 && Math.abs(this.vel) < 0.00008;
    const still = Math.abs(this.j) < 0.0004 && Math.abs(this.jv) < 0.00002;
    if (spinning && settled && !this.snapped) {
      this.pos = this.target; this.vel = 0; this.snapped = true;
      const fc = this.list[this.target], el = fc && this.nodes.get(fc.id);   // a glint of light sweeps the card that landed
      if (el && !reduce()) { el.classList.remove('glint'); void el.offsetWidth; el.classList.add('glint'); }
      if (this.o.onSnap) this.o.onSnap();
    }
    if (!settled) this.snapped = false;
    if ((settled || !spinning) && still && !this.drag) {
      this.j = 0; this.jv = 0; this.raf = 0; this.w = 0.016; this.zeta = 0.62; this.draw(); return;
    }
    this.draw(); this.raf = requestAnimationFrame(t => this.step(t));
  }
  // ---- input --------------------------------------------------------------
  bind() {
    const st = this.stage;
    st.addEventListener('pointerdown', e => {
      if (e.button || !this.list.length) return;
      if (e.target.closest('button,a,input,.empty')) return;
      this.stop();
      this.drag = {x: e.clientX, y: e.clientY, p: this.pos, moved: false, hist: [[performance.now(), this.pos]]};
      this.press = 1; this.draw();
      st.setPointerCapture(e.pointerId);
    });
    st.addEventListener('pointermove', e => {
      const d = this.drag; if (!d) return;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dy, e.clientX - d.x) < 8) return;
      d.moved = true;
      const raw = d.p + dy / PX, n = this.list.length - 1;
      const prev = this.pos;
      this.pos = raw < 0 ? raw * 0.3 : raw > n ? n + (raw - n) * 0.3 : raw;   // rubber band at the ends
      const now = performance.now(); d.hist.push([now, this.pos]);
      while (d.hist.length > 2 && now - d.hist[0][0] > 100) d.hist.shift();
      if (!reduce()) this.jv += Math.max(-0.0004, Math.min(0.0004, (this.pos - prev) * 0.0003));   // stretch as you fling
      this.loop(); this.draw();
    });
    const end = e => {
      const d = this.drag; if (!d) return;
      this.drag = null; this.press = 0;
      if (!d.moved) {
        this.draw();
        if (e.type === 'pointercancel') return;
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.card');
        if (!el) return;
        const i = +el.dataset.i;
        if (i === Math.round(this.pos)) this.open(i, el); else this.spinTo(i);
        return;
      }
      const [t0, p0] = d.hist[0], dt = performance.now() - t0;
      const v = dt > 0 ? (this.pos - p0) / dt : 0;     // cards per ms
      this.spinTo(this.pos + v * 240, v * 0.6);
    };
    st.addEventListener('pointerup', end);
    st.addEventListener('pointercancel', end);
    let wt = 0;
    st.addEventListener('wheel', e => {
      if (!this.list.length) return;
      e.preventDefault(); this.stop();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      this.pos = Math.max(-0.3, Math.min(this.list.length - 0.7, this.pos + dy / 110));
      this.draw();
      clearTimeout(wt); wt = setTimeout(() => this.spinTo(this.pos), 110);
    }, {passive: false});
  }
  key(e) {                                 // call from a document keydown handler
    const i = Math.round(this.raf ? this.target : this.pos);
    const k = e.key;
    if (k === 'ArrowDown' || k === 'PageDown' || k === 'ArrowRight') { e.preventDefault(); this.spinTo(i + (k === 'PageDown' ? 10 : 1)); return true; }
    if (k === 'ArrowUp' || k === 'PageUp' || k === 'ArrowLeft') { e.preventDefault(); this.spinTo(i - (k === 'PageUp' ? 10 : 1)); return true; }
    if (k === 'Enter' && this.list[i]) { e.preventDefault(); this.open(i, this.nodes.get(this.list[i].id)); return true; }
    return false;
  }
  open(i, el) {
    const c = this.list[i]; if (!c) return;
    if (el && !reduce()) { el.classList.remove('lift'); void el.offsetWidth; el.classList.add('lift'); }
    this.kick(-0.6);
    if (this.o.onOpen) setTimeout(() => this.o.onOpen(c, el), reduce() ? 0 : 140);
  }
}
window.RolodexWheel = RolodexWheel;
})();
