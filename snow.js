/*
 * Let it snow: an opt-in winter Easter egg.
 *
 * Snow falls with wind and gravity and settles into a drift along the bottom of the screen
 * (CONFIG.surfaces can add elements too). Drag through the drift to scoop up a snowball, throw it
 * or roll it to make it bigger, then drop one onto another to make a snowman (up to four) that watches
 * the pointer and crumbles if another snowball lands on it.
 *
 * Loaded on demand by seasons.js (nav snowflake button or Ctrl+Shift+S) and exposes
 * window.LetItSnow = { start, stop, isOn }. No dependencies; everything is drawn on one fixed
 * <canvas> that never takes pointer events. The page is only touched when a press lands on snow,
 * a snowball or the snowman; then that press is kept from selecting text or clicking a link.
 *
 * Sections of this file:
 *   CONFIG, helpers
 *   SnowAccumulation  heightmaps of settled snow along surfaces           (physics)
 *   SnowfallEngine    falling flakes: gravity, wind, sway, landing         (physics)
 *   Snowball, Puffs   snowball and snow-dust physics                        (physics)
 *   Snowman           the snowman: model, animation and drawing
 *   Renderer          draws piles, flakes, snowballs and dust
 *   SnowMessage       the intro message                                    (DOM)
 *   App               input, the animation loop, start/stop
 */
(() => {
  'use strict';
  if (window.LetItSnow) return;

  /* ====================== CONFIG ====================== */
  const CONFIG = {
    // Elements snow settles on, besides the bottom of the screen. Empty: only the bottom drift.
    // (e.g. '.card, .btn' would let it settle on cards and buttons too.)
    surfaces: '',
    col: 4,                 // heightmap column width, px
    density: 120,           // flakes per 1600×1000 px of screen
    surfaceMax: 9,          // tallest pile on an element, px (kept low so it never covers content)
    groundMax: 24,          // tallest drift along the bottom of the screen, px
    plowAt: 0.7,            // the snowplow comes when the drift averages this share of groundMax
    gain: 2.4,              // how much one flake adds where it lands
    gravity: 1500,          // px/s², snowballs and the snowman
    maxBalls: 10,
    maxRadius: 46,
    maxSnowmen: 4,          // a fifth snowman makes the oldest one crumble
    message: 'Let it snow! ❄ Collect some snow and build your own snowman.'
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ====================== SnowAccumulation ====================== */
  // One surface = one element's top edge (or the bottom of the screen) with a heightmap of snow.
  class Surface {
    constructor(el) {
      this.el = el;                 // null for the ground
      this.inNav = !!(el && el.closest('nav'));
      this.h = null;                // Float32Array, one column per CONFIG.col px
      this.r = null;                // last measured rect, viewport px
      this.max = CONFIG.surfaceMax;
    }
    get ground() { return !this.el; }
    // Re-read the rect; resize the heightmap (keeping its snow) when the width changed.
    measure(W, H) {
      const r = this.el ? this.el.getBoundingClientRect() : { left: 0, right: W, top: H, bottom: H, width: W };
      this.r = r;
      if (r.width < 8) return false;
      const n = Math.ceil(r.width / CONFIG.col) + 1;
      if (!this.h || this.h.length !== n) {
        const old = this.h, h = new Float32Array(n);
        if (old) for (let i = 0; i < n; i++) h[i] = old[Math.floor(i * old.length / n)];
        this.h = h;
      }
      this.max = this.ground ? CONFIG.groundMax : clamp(r.width / 26, 4, CONFIG.surfaceMax);
      return r.bottom > -40 && r.top < H + 60;
    }
    idx(x) { return Math.round((x - this.r.left) / CONFIG.col); }
    covers(x) { return x >= this.r.left && x <= this.r.right; }
    depth(x) { const i = this.idx(x); return i < 0 || i >= this.h.length ? 0 : this.h[i]; }
    top(x) { return this.r.top - this.depth(x); } // y of the snow's surface at x
    // Add snow around x, spread over a few columns so a single flake makes a soft lump.
    add(x, amount) {
      const i = this.idx(x), h = this.h;
      for (let k = -2; k <= 2; k++) {
        const j = i + k;
        if (j >= 0 && j < h.length) h[j] = Math.min(this.max, h[j] + amount / (1 + k * k));
      }
    }
    // Remove the snow within radius of x; returns the area taken, px².
    take(x, radius, keep = 0) {
      const a = Math.max(0, this.idx(x - radius)), b = Math.min(this.h.length - 1, this.idx(x + radius));
      let got = 0;
      for (let i = a; i <= b; i++) if (this.h[i] > keep) { got += this.h[i] - keep; this.h[i] = keep; }
      return got * CONFIG.col;
    }
    // Settled snow slumps: a column much taller than its neighbour sheds into it.
    relax() {
      const h = this.h;
      for (let i = 0; i < h.length - 1; i++) {
        const d = h[i] - h[i + 1];
        if (d > 1.3 || d < -1.3) { const m = (d - Math.sign(d) * 1.3) * 0.25; h[i] -= m; h[i + 1] += m; }
      }
    }
    // A light, uneven dusting so the page looks snowed-on the moment it starts.
    dust(level) {
      const h = this.h, ph = Math.random() * 6;
      for (let i = 0; i < h.length; i++)
        h[i] = Math.min(this.max, level * (0.65 + 0.25 * Math.sin(i * 0.23 + ph) + 0.2 * Math.random()));
    }
  }

  class SnowAccumulation {
    constructor() { this.list = []; this.ground = new Surface(null); this.live = []; }
    // Find the elements snow can sit on. Keeps the snow already on elements found before.
    collect() {
      const old = new Map(this.list.map(s => [s.el, s]));
      this.list = [...(CONFIG.surfaces ? document.querySelectorAll(CONFIG.surfaces) : [])]
        .filter(el => (el.tagName !== 'SECTION' || parseFloat(getComputedStyle(el).borderTopWidth) > 0))
        .map(el => old.get(el) || new Surface(el));
    }
    // Measure every surface; `live` keeps the ones on screen, ground last. Surfaces that have
    // scrolled up under the sticky nav (navBottom) drop out until they come back into view.
    measure(W, H, navBottom = 0) {
      this.live = this.list.filter(s => s.measure(W, H) && (s.inNav || s.r.top >= navBottom));
      this.ground.measure(W, H);
      this.live.push(this.ground);
      return this.live;
    }
    // The surface a point is resting on or falling onto: the highest snow top at x below y0.
    under(x, y0) {
      let best = null, bt = Infinity;
      for (const s of this.live) {
        if (!s.covers(x)) continue;
        const t = s.top(x);
        if (t >= y0 - 1 && t < bt) { bt = t; best = s; }
      }
      return best;
    }
    dustAll(level, groundLevel) {
      for (const s of this.list) if (s.h) s.dust(level);
      if (this.ground.h) this.ground.dust(groundLevel);
    }
    clear() { for (const s of [...this.list, this.ground]) if (s.h) s.h.fill(0); }
    relax() { for (const s of this.live) s.relax(); }
  }

  /* ====================== SnowfallEngine ====================== */
  class SnowfallEngine {
    constructor(acc) { this.acc = acc; this.flakes = []; this.wind = 0; }
    resize(W, H) {
      const n = clamp(Math.round(CONFIG.density * W * H / 1.6e6), 24, 170);
      this.flakes = Array.from({ length: n }, () => this.spawn({}, W, H, true));
    }
    // Depth z (0 far … 1 near) sets size, speed, sway and opacity together, so the snow has depth.
    spawn(f, W, H, anywhere) {
      const z = Math.random() ** 1.7;   // mostly small, distant flakes
      f.z = z;
      f.r = (0.8 + z * 2.6) * rnd(0.8, 1.2);
      f.fall = (28 + z * 75) * rnd(0.85, 1.15); // terminal fall speed, px/s
      f.a = (0.5 + z * 0.45) * rnd(0.8, 1);
      f.shape = Math.floor(Math.random() * 8);   // one of a few irregular ice-chip shapes
      f.rot = Math.random() * 6.28; f.spin = rnd(-1.6, 1.6);  // flakes tumble as they fall
      f.sway = rnd(0.5, 1.4); f.amp = 6 + z * 16; f.ph = Math.random() * 6.28;
      f.x = rnd(-20, W + 20); f.y = anywhere ? rnd(-10, H) : rnd(-40, -6);
      f.vx = 0; f.vy = f.fall;
      return f;
    }
    // ptr: { x, y, vx, vy, on } pointer state; moving the pointer stirs nearby flakes.
    step(dt, t, W, H, ptr) {
      // Wind: slow gusts from a few summed sines (cheap smooth noise), stronger on near flakes.
      this.wind = 16 * Math.sin(t * 0.11) + 10 * Math.sin(t * 0.29 + 1.7) + 6 * Math.sin(t * 0.73 + 0.4);
      const live = this.acc.live, kx = Math.min(1, dt * 1.6), ky = Math.min(1, dt * 2.5);
      for (const f of this.flakes) {
        let tx = this.wind * (0.35 + 0.65 * f.z) + Math.cos(t * f.sway + f.ph) * f.amp * f.sway;
        let ty = f.fall * (1 + 0.22 * Math.sin(t * 1.7 * f.sway + f.ph * 2)); // flutter: speeds up and slows
        f.rot += f.spin * dt;
        if (ptr.on) {
          const dx = f.x - ptr.x, dy = f.y - ptr.y, d2 = dx * dx + dy * dy;
          if (d2 < 8100) { const k = 1 - Math.sqrt(d2) / 90; tx += ptr.vx * k * 0.8; ty += ptr.vy * k * 0.5; }
        }
        f.vx += (tx - f.vx) * kx;       // air drag pulls each flake toward the wind
        f.vy += (ty - f.vy) * ky;       // and toward its terminal speed (gravity vs drag)
        const py = f.y;
        f.x += f.vx * dt; f.y += f.vy * dt;
        if (f.x < -30) f.x += W + 60; else if (f.x > W + 30) f.x -= W + 60;
        if (f.y > H + 10 || f.y < -60) { this.spawn(f, W, H, false); continue; }
        // Landing: did it cross the top of any snow it's above?
        for (const s of live) {
          if (!s.covers(f.x)) continue;
          const top = s.top(f.x);
          if (py <= top && f.y >= top) { s.add(f.x, f.r * CONFIG.gain); this.spawn(f, W, H, false); break; }
        }
      }
    }
  }

  /* ====================== Snowball, Puffs ====================== */
  class Snowball {
    constructor(x, y, area) {
      this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.rot = 0;
      this.area = area;     // the snow it's made of, px²; radius follows from it
      this.on = null;       // resting: { s: Surface, rx } or stacked: { ball }
      this.held = false;
      this.born = performance.now();
    }
    get r() { return clamp(Math.sqrt(this.area / Math.PI), 3, CONFIG.maxRadius); }
    grow(a) { this.area = Math.min(Math.PI * CONFIG.maxRadius ** 2, this.area + a); }
    get moving() { return this.held || !this.on || Math.abs(this.vx) > 2; }
  }

  // Snow dust: little particles for impacts, scooping and the snowman.
  class Puffs {
    constructor() { this.p = []; }
    burst(x, y, n, speed, up = 1) {
      for (let i = 0; i < n && this.p.length < 320; i++) {
        const a = -Math.PI / 2 + rnd(-1.3, 1.3) * up, v = rnd(0.3, 1) * speed;
        this.p.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rnd(0.6, 1.8), life: 1, fade: rnd(1.1, 1.8) });
      }
    }
    step(dt) {
      const d = Math.pow(0.15, dt);
      this.p = this.p.filter(q => (q.life -= dt * q.fade) > 0);
      for (const q of this.p) { q.vx *= d; q.vy = q.vy * d + 520 * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
    }
  }

  /* ====================== Snowman ====================== */
  // A simple two-ball snowman: coal eyes, a carrot nose and twig arms. Its face turns to look at
  // the pointer. The packed-snow balls are painted once into a sprite and reused every frame.
  class Snowman {
    constructor(radii, x, y) {
      this.r = radii;                 // [body, head]
      this.x = x; this.y = y;         // body centre
      this.vy = 0; this.on = null; this.held = false;
      this.phase = Math.random() * 6.28;
      this.seed = Math.random() * 1000;
      this.blinkAt = 0; this.nextBlink = performance.now() / 1000 + rnd(2, 4);
      this.dustIn = rnd(0.6, 1.4);
      this.look = { x: 0.8, y: 0.1 };  // where the face points, -1..1; starts looking right
      this.sprite = {};               // per theme
    }
    // Ball centres, bottom to top; the head sinks a little into the body.
    centres() {
      const [a, c] = this.r;
      return [[this.x, this.y, a], [this.x, this.y - a - c * 0.72, c]];
    }
    hit(px, py) { return this.centres().some(([x, y, r]) => (px - x) ** 2 + (py - y) ** 2 < (r + 4) ** 2); }
    // Physics: rest on a surface (moving with it as the page scrolls), fall when dropped.
    step(dt, acc, gravity) {
      if (this.held) return;
      if (this.on) {
        const s = this.on.s;
        this.x = s.r.left + this.on.rx;
        if (!s.covers(this.x)) { this.on = null; this.vy = 0; }
        else { this.y = s.top(this.x) - this.r[0] + 2; return; }
      }
      const prev = this.y + this.r[0];
      this.vy += gravity * dt; this.y += this.vy * dt;
      const s = acc.under(this.x, prev - 1);
      if (s && this.y + this.r[0] >= s.top(this.x)) { this.on = { s, rx: this.x - s.r.left }; this.vy = 0; return 'landed'; }
    }
    // Turn the face toward the pointer (eased); returns true while it is still turning.
    aim(ptr, dt, still) {
      const [, [hx, hy, c]] = this.centres();
      let tx = 0.8, ty = 0.1;                       // nobody around: look off to the right
      if (ptr.x > -1e3) {
        const dx = ptr.x - hx, dy = ptr.y - hy, d = Math.hypot(dx, dy) || 1;
        const k = Math.min(1, d / (c * 3));           // close to the face: look more straight ahead
        tx = clamp(dx / d * k, -1, 1); ty = clamp(dy / d * k, -0.8, 0.8);
      }
      const e = still ? 1 : 1 - Math.pow(0.0005, dt);
      this.look.x += (tx - this.look.x) * e; this.look.y += (ty - this.look.y) * e;
      return Math.abs(tx - this.look.x) + Math.abs(ty - this.look.y) > 0.01;
    }
    body(dark) {
      const key = dark ? 'd' : 'l';
      return this.sprite[key] || (this.sprite[key] = Renderer.snowmanSprite(this.r, dark, this.seed));
    }
    draw(ctx, t, dark, still) {
      const [[x0, y0, a], [x2, y2, c]] = this.centres();
      const sway = still ? 0 : Math.sin(t * 0.9 + this.phase) * 0.025;  // a gentle lean
      // contact shadow
      ctx.fillStyle = dark ? 'rgba(0,0,0,.35)' : 'rgba(42,27,18,.13)';
      ctx.beginPath(); ctx.ellipse(x0 + 3, y0 + a - 1, a * 0.95, 3.2, 0, 0, 6.28); ctx.fill();
      ctx.save();
      ctx.translate(x0, y0 + a); ctx.rotate(sway); ctx.translate(-x0, -(y0 + a));
      // twig arms, angled up from the sides of the body, with a small fork at the end
      const wave = still ? 0 : Math.sin(t * 1.4 + this.phase) * 0.1;
      ctx.strokeStyle = dark ? '#6B4A35' : '#2A1B12'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.5, a * 0.07);
      for (const side of [-1, 1]) {
        const ang = side < 0 ? Math.PI + 0.55 - wave : -0.55 + wave;
        const sx = x0 + side * a * 0.78, sy = y0 - a * 0.25, len = a * 0.75;
        const ex = sx + Math.cos(ang) * len, ey = sy + Math.sin(ang) * len;
        ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey);
        const fx = sx + Math.cos(ang) * len * 0.65, fy = sy + Math.sin(ang) * len * 0.65;
        ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(ang - side * 0.8) * len * 0.3, fy + Math.sin(ang - side * 0.8) * len * 0.3);
        ctx.stroke();
      }
      const sp = this.body(dark);
      ctx.drawImage(sp.cv, x0 - sp.ox, y0 - sp.oy, sp.w, sp.h);
      // The face, turned toward the pointer.
      const lx = this.look.x, ly = this.look.y;
      const fx = x2 + lx * c * 0.32, fy = y2 + ly * c * 0.25;
      if (!still && t > this.nextBlink) { this.blinkAt = t; this.nextBlink = t + rnd(2.5, 6); }
      const k = still ? 1 : clamp(Math.abs(t - this.blinkAt - 0.08) / 0.08, 0.08, 1);
      const squeeze = 1 - Math.abs(lx) * 0.25;  // eyes sit closer together as the head turns
      ctx.fillStyle = '#1C1410';
      for (const side of [-1, 1]) {
        const ex = fx + side * c * 0.3 * squeeze, ew = c * 0.1 * (side * lx > 0.4 ? 0.8 : 1);
        ctx.beginPath(); ctx.ellipse(ex, fy - c * 0.14, ew, c * 0.11 * k, 0, 0, 6.28); ctx.fill();
      }
      // carrot nose: a cone pointing where it looks, foreshortened when it looks straight out
      const nx = fx + lx * c * 0.08, ny = fy + c * 0.16;
      const tipx = nx + lx * c * 0.82, tipy = ny + ly * c * 0.5 + c * 0.05;
      const len = Math.hypot(tipx - nx, tipy - ny) || 1, px = -(tipy - ny) / len, py = (tipx - nx) / len;
      const w = c * 0.12;
      ctx.fillStyle = '#F26B1D';
      ctx.beginPath(); ctx.moveTo(nx + px * w, ny + py * w); ctx.lineTo(tipx, tipy); ctx.lineTo(nx - px * w, ny - py * w);
      ctx.arc(nx, ny, w, Math.atan2(-py, -px), Math.atan2(-py, -px) + Math.PI, lx < 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(150,60,10,.55)'; ctx.lineWidth = 0.7; ctx.beginPath();
      for (const f of [0.35, 0.6]) { const qx = nx + (tipx - nx) * f, qy = ny + (tipy - ny) * f, ww = w * (1 - f) * 0.9; ctx.moveTo(qx + px * ww, qy + py * ww); ctx.lineTo(qx - px * ww * 0.3, qy - py * ww * 0.3); }
      ctx.stroke();
      ctx.restore();
    }
  }

  /* ====================== Snowplow ====================== */
  // When the bottom drift gets too deep a snowplow drives across, right to left: its blade scrapes
  // the drift up, snow heaps against the blade and spills over, and the dump bed fills as it goes.
  // Snowmen in its way collapse and are swept up too.
  // Wheels turn with the distance driven, the body rocks on its springs, the beacon flashes and
  // the exhaust puffs. Drawn in code in local units (front of the blade at x 0, ground at y 0).
  class Snowplow {
    constructor(W, H) {
      this.s = clamp(Math.min(W / 1500, H / 950), 0.5, 0.8);
      this.len = 232 * this.s;
      this.x = W + 30;          // front of the blade, viewport px
      this.v = 30; this.dist = 0; this.t = 0;
      this.blade = 0;           // snow heaped against the blade, px²
      this.bed = 0;             // snow in the dump bed, px²
      this.cap = W * CONFIG.groundMax * 0.55;
      this.smoke = []; this.smokeIn = 0; this.bounce = 0; this.bv = 0;
    }
    get done() { return this.x < -this.len - 40; }
    step(dt, G, puffs) {
      this.t += dt;
      // pull away, cruise (a little slower when the blade is loaded), keep rolling off screen
      const load = clamp(this.blade / 1800, 0, 1), vmax = 230 - 70 * load;
      this.v += clamp(vmax - this.v, -260 * dt, 120 * dt);
      const dx = this.v * dt;
      this.x -= dx; this.dist += dx;
      // scrape the drift under the blade
      const s = this.s, a = this.x - 2 * s, b = this.x + 24 * s;
      if (G.h && b > 0) {
        const got = G.take((a + b) / 2, (b - a) / 2, 0.5);
        this.blade += got;
        if (got > 2 && Math.random() < 0.8) { // spray off the top of the heap
          const hh = (8 + 26 * clamp(this.blade / 1800, 0, 1)) * s;
          puffs.burst(this.x - 4 * s, G.r.top - hh, 2 + Math.min(4, got / 40), 60 + this.v * 0.5, 0.9);
        }
      }
      // snow works its way from the blade into the bed
      const move = this.blade * Math.min(1, dt * 1.2);
      this.blade -= move; this.bed = Math.min(this.cap, this.bed + move);
      // springs: the load and the road jiggle the body
      const kick = (Math.sin(this.dist * 0.11) + Math.sin(this.dist * 0.047 + 1.3)) * 0.6;
      this.bv += (-60 * this.bounce - 6 * this.bv + kick * 40) * dt; this.bounce += this.bv * dt;
      // exhaust
      if ((this.smokeIn -= dt) < 0) {
        this.smokeIn = 0.07;
        this.smoke.push({ x: this.x + 111 * s, y: G.r.top - 100 * s, vx: rnd(10, 30), vy: rnd(-40, -25), r: 2.5 * s, life: 1 });
      }
      for (const q of this.smoke) { q.x += q.vx * dt; q.y += q.vy * dt; q.r += 9 * s * dt; q.life -= dt * 0.9; }
      this.smoke = this.smoke.filter(q => q.life > 0);
    }
    draw(ctx, G, dark) {
      const s = this.s, gy = G.r.top;   // the road: the bottom of the screen
      for (const q of this.smoke) {
        ctx.fillStyle = `rgba(${dark ? '150,150,155' : '110,110,118'},${0.28 * q.life})`;
        ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.28); ctx.fill();
      }
      ctx.save();
      ctx.translate(this.x, gy); ctx.scale(s, s);
      const by = -this.bounce * 1.2 - 1;     // body offset from the springs
      const orange = (y0, y1, light = '#FFA53A', mid = '#F28A1A', deep = '#C9650C') => {
        const g = ctx.createLinearGradient(0, y0, 0, y1);
        g.addColorStop(0, light); g.addColorStop(0.45, mid); g.addColorStop(1, deep); return g;
      };
      // ground shadow
      ctx.fillStyle = dark ? 'rgba(0,0,0,.45)' : 'rgba(30,25,20,.22)';
      ctx.beginPath(); ctx.ellipse(118, -1, 118, 5, 0, 0, 6.28); ctx.fill();
      // chassis rail and blade push-frame
      ctx.fillStyle = '#2A2E35';
      ctx.fillRect(36, by - 34, 192, 11);
      ctx.fillRect(16, by - 26, 26, 6); ctx.fillRect(16, by - 14, 26, 5);
      ctx.fillStyle = '#4A505A'; ctx.fillRect(36, by - 34, 192, 2);
      // ---- dump bed ----
      const bx0 = 118, bx1 = 228, bt = by - 88, bb = by - 34;
      // the snow load, heaped above the rim
      const fill = clamp(this.bed / this.cap, 0, 1);
      if (fill > 0.01) {
        const hh = 4 + 30 * fill;
        const g = ctx.createLinearGradient(0, bt - hh, 0, bt + 4);
        g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, dark ? '#C4CFDD' : '#DCE6F1');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(bx0 + 4, bt + 2);
        for (let i = 0; i <= 12; i++) {
          const x = bx0 + 4 + (bx1 - bx0 - 8) * i / 12, k = Math.sin(Math.PI * i / 12) ** 0.7;
          ctx.lineTo(x, bt + 2 - hh * k * (0.88 + 0.12 * Math.sin(i * 2.1)));
        }
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(120,145,175,.35)'; ctx.lineWidth = 1; ctx.stroke();
      }
      ctx.fillStyle = orange(bt, bb);
      ctx.beginPath(); ctx.moveTo(bx0, bt); ctx.lineTo(bx1, bt - 2); ctx.lineTo(bx1 - 4, bb); ctx.lineTo(bx0 + 2, bb); ctx.closePath(); ctx.fill();
      // ribs
      ctx.fillStyle = 'rgba(150,70,5,.28)';
      for (let x = bx0 + 10; x < bx1 - 8; x += 18) ctx.fillRect(x, bt + 7, 9, bb - bt - 12);
      ctx.fillStyle = 'rgba(255,220,170,.35)';
      for (let x = bx0 + 10; x < bx1 - 8; x += 18) ctx.fillRect(x, bt + 7, 2, bb - bt - 12);
      // rim and cab guard
      ctx.fillStyle = '#E07A12'; ctx.fillRect(bx0 - 2, bt - 3, bx1 - bx0 + 4, 5);
      ctx.fillStyle = orange(bt - 10, bt); ctx.beginPath(); ctx.moveTo(bx0 - 2, bt - 2); ctx.lineTo(bx0 - 12, bt - 10); ctx.lineTo(bx0 + 14, bt - 10); ctx.lineTo(bx0 + 18, bt - 2); ctx.closePath(); ctx.fill();
      // exhaust stack
      const st = ctx.createLinearGradient(108, 0, 114, 0);
      st.addColorStop(0, '#9AA0A8'); st.addColorStop(0.5, '#E4E7EB'); st.addColorStop(1, '#7C828A');
      ctx.fillStyle = st; ctx.fillRect(108, by - 100, 6, 64);
      ctx.fillStyle = '#3A3F47'; ctx.fillRect(107, by - 102, 8, 3);
      // ---- cab ----
      const ct = by - 92, cb = by - 30;
      ctx.fillStyle = orange(ct, cb);
      ctx.beginPath();
      ctx.moveTo(44, cb); ctx.lineTo(42, by - 58); ctx.lineTo(58, by - 60); ctx.lineTo(62, ct + 4);
      ctx.quadraticCurveTo(63, ct, 68, ct); ctx.lineTo(102, ct); ctx.quadraticCurveTo(106, ct, 106, ct + 4); ctx.lineTo(106, cb); ctx.closePath(); ctx.fill();
      // roof light bar shading and door seam
      ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(66, ct + 1, 38, 3);
      ctx.strokeStyle = 'rgba(120,55,5,.45)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(66, by - 56); ctx.lineTo(66, cb - 2); ctx.moveTo(66, by - 56); ctx.lineTo(102, by - 56); ctx.stroke();
      ctx.fillStyle = '#2A2E35'; ctx.fillRect(90, by - 50, 8, 2.2); // door handle
      // windows
      const wg = ctx.createLinearGradient(0, ct + 6, 0, by - 60);
      wg.addColorStop(0, '#6F87A6'); wg.addColorStop(1, '#2D3A4E');
      ctx.fillStyle = wg;
      ctx.beginPath(); ctx.moveTo(66, ct + 7); ctx.lineTo(101, ct + 7); ctx.lineTo(101, by - 61); ctx.lineTo(66, by - 61); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(63, ct + 9); ctx.lineTo(62, by - 61); ctx.lineTo(58, by - 61); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(74, by - 63); ctx.lineTo(86, ct + 9); ctx.stroke();
      ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(81, by - 63); ctx.lineTo(91, ct + 9); ctx.stroke();
      // mirror
      ctx.fillStyle = '#2A2E35'; ctx.fillRect(55, by - 76, 3, 14); ctx.fillRect(53, by - 78, 4, 9);
      // hood front: grille, bumper, headlight with a soft beam
      ctx.fillStyle = '#3A3F47'; ctx.fillRect(41, by - 52, 4, 16);
      ctx.fillStyle = '#2A2E35'; ctx.fillRect(38, by - 34, 12, 6);
      const lamp = ctx.createRadialGradient(42, by - 44, 0, 42, by - 44, 26);
      lamp.addColorStop(0, 'rgba(255,240,180,.55)'); lamp.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = lamp; ctx.beginPath(); ctx.moveTo(43, by - 46); ctx.lineTo(10, by - 58); ctx.lineTo(10, by - 30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#FFF3C4'; ctx.fillRect(41, by - 47, 3.5, 6);
      // beacon on the roof, flashing
      const on = (Math.sin(this.t * 9) + 1) / 2;
      ctx.fillStyle = '#3A3F47'; ctx.fillRect(78, ct - 3, 14, 3);
      ctx.fillStyle = `rgb(255,${150 + 60 * on},${30 + 40 * on})`;
      ctx.beginPath(); ctx.moveTo(80, ct - 3); ctx.lineTo(81, ct - 10); ctx.quadraticCurveTo(85, ct - 13, 89, ct - 10); ctx.lineTo(90, ct - 3); ctx.closePath(); ctx.fill();
      const glow = ctx.createRadialGradient(85, ct - 7, 0, 85, ct - 7, 26);
      glow.addColorStop(0, `rgba(255,190,60,${0.5 * on})`); glow.addColorStop(1, 'rgba(255,190,60,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(85, ct - 7, 26, 0, 6.28); ctx.fill();
      // ---- wheels (turn with the distance driven) ----
      const turn = -this.dist / (17 * s);
      for (const wx of [80, 168, 196]) {
        ctx.fillStyle = '#1B1D21'; ctx.beginPath(); ctx.arc(wx, by - 18, 21, Math.PI, 0); ctx.fill(); // arch
        const wy = -17;
        ctx.fillStyle = '#1F2226'; ctx.beginPath(); ctx.arc(wx, wy, 17, 0, 6.28); ctx.fill();
        ctx.strokeStyle = '#33373D'; ctx.lineWidth = 3;
        for (let i = 0; i < 12; i++) { const a = turn + i * Math.PI / 6; ctx.beginPath(); ctx.moveTo(wx + Math.cos(a) * 13.5, wy + Math.sin(a) * 13.5); ctx.lineTo(wx + Math.cos(a) * 16.5, wy + Math.sin(a) * 16.5); ctx.stroke(); }
        const rim = ctx.createRadialGradient(wx - 3, wy - 3, 1, wx, wy, 10);
        rim.addColorStop(0, '#C9CED5'); rim.addColorStop(1, '#6E747C');
        ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(wx, wy, 9.5, 0, 6.28); ctx.fill();
        ctx.fillStyle = '#3A3F47';
        for (let i = 0; i < 6; i++) { const a = turn + i * Math.PI / 3; ctx.beginPath(); ctx.arc(wx + Math.cos(a) * 6, wy + Math.sin(a) * 6, 1.3, 0, 6.28); ctx.fill(); }
        ctx.beginPath(); ctx.arc(wx, wy, 2.6, 0, 6.28); ctx.fill();
        // snow caught in the tread
        ctx.fillStyle = 'rgba(255,255,255,.6)';
        for (let i = 0; i < 3; i++) { const a = turn * 1 + i * 2.1; ctx.beginPath(); ctx.arc(wx + Math.cos(a) * 15.5, wy + Math.sin(a) * 15.5, 1.4, 0, 6.28); ctx.fill(); }
      }
      // mud flap
      ctx.fillStyle = '#1B1D21'; ctx.fillRect(220, by - 26, 4, 18);
      // ---- blade, with the snow heaped against it ----
      const k = clamp(this.blade / 1800, 0, 1), hh = 8 + 26 * k;
      if (this.x + 30 * s > 0) {
        const g = ctx.createLinearGradient(0, -hh, 0, 0);
        g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, dark ? '#C4CFDD' : '#DCE6F1');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(10, 0);
        const w = 14 + 22 * k;
        ctx.quadraticCurveTo(6, -hh * 1.05, -w * 0.35, -hh * 0.8);
        ctx.quadraticCurveTo(-w * 0.9, -hh * 0.5, -w, 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(120,145,175,.35)'; ctx.lineWidth = 1; ctx.stroke();
      }
      // the curved moldboard
      ctx.fillStyle = orange(by - 52, -2, '#FFB04A', '#F28A1A', '#B85A0A');
      ctx.beginPath(); ctx.moveTo(8, by - 50); ctx.lineTo(22, by - 50); ctx.lineTo(22, -3);
      ctx.lineTo(4, -3); ctx.quadraticCurveTo(14, by - 24, 8, by - 50); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(9, by - 50, 13, 2.5);
      ctx.fillStyle = '#2A2E35'; ctx.fillRect(3, -4, 19, 4);   // steel cutting edge
      ctx.restore();
    }
  }

  /* ====================== Renderer ====================== */
  const Renderer = {
    // A pile of settled snow: smoothed, uneven top; soft shading; ends rounded off.
    pile(ctx, s, dark) {
      const h = s.h, n = h.length, L = s.r.left, T = s.r.top, Wd = s.r.width;
      let peak = 0;
      for (let i = 0; i < n; i++) if (h[i] > peak) peak = h[i];
      if (peak < 0.35) return;
      const edge = i => s.ground ? 1 : Math.min(1, (i + 0.6) / 2.5, (n - i - 0.4) / 2.5);
      const g = ctx.createLinearGradient(0, T - peak, 0, T + 2);
      g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, dark ? '#C9D4E2' : '#E3EBF4');
      ctx.fillStyle = g;
      ctx.shadowColor = dark ? 'rgba(0,0,0,.45)' : 'rgba(42,27,18,.2)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
      // The snow's upper outline, smoothed through column midpoints.
      const top = () => {
        let px = L - 1.5, py = T - h[0] * edge(0);
        ctx.lineTo(px, py);
        for (let i = 1; i < n; i++) {
          const x = L + Math.min(i * CONFIG.col, Wd) + (i === n - 1 ? 1.5 : 0), y = T - h[i] * edge(i);
          ctx.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
          px = x; py = y;
        }
        ctx.lineTo(px, py);
      };
      ctx.beginPath(); ctx.moveTo(L - 1.5, T + 2); top(); ctx.lineTo(L + Wd + 1.5, T + 2); ctx.closePath(); ctx.fill();
      ctx.shadowColor = 'transparent';
      if (!dark) { // a faint blue-grey edge so white snow still reads on a white page
        ctx.strokeStyle = 'rgba(120,142,170,.38)'; ctx.lineWidth = 0.75;
        ctx.beginPath(); ctx.moveTo(L - 1.5, T + 2); top(); ctx.lineTo(L + Wd + 1.5, T + 2); ctx.stroke();
      }
    },
    // A snowball: blue-white shading lit from the top left, a few flecks that turn as it rolls.
    // Packed snow for a snowman: lumpy outline, soft light from the top left, bluish shade and
    // bounce light from the snow below, a shadow where the head sits, grain, clumps and glints.
    // Painted once per snowman per theme at 2x, then drawn as an image.
    snowmanSprite([a, c], dark, seed) {
      const S = 2, pad = 6, hy = a + c * 0.72;   // hy: body centre to head centre
      const cv = document.createElement('canvas');
      cv.width = Math.ceil((a + pad) * 2 * S); cv.height = Math.ceil((a + hy + c + pad * 2) * S);
      const g = cv.getContext('2d'); g.scale(S, S);
      let n = seed;
      const R = () => { n = (n * 9301 + 49297) % 233280; return n / 233280; };
      const ox = pad + a, oy = pad + hy + c;   // body centre inside the sprite
      const lump = (cx, cy, r, ph) => {        // an irregular, hand-packed outline
        g.beginPath();
        for (let i = 0; i <= 72; i++) {
          const t = i / 72 * 6.283, k = 1 + 0.022 * Math.sin(t * 3 + ph) + 0.016 * Math.sin(t * 7 + ph * 2) + 0.01 * Math.sin(t * 13 + ph * 3);
          const px = cx + Math.cos(t) * r * k, py = cy + Math.sin(t) * r * k;
          i ? g.lineTo(px, py) : g.moveTo(px, py);
        }
        g.closePath();
      };
      const shade = (cx, cy, r) => {
        const L = g.createRadialGradient(cx - r * 0.4, cy - r * 0.45, r * 0.05, cx - r * 0.1, cy - r * 0.1, r * 1.15);
        L.addColorStop(0, '#FFFFFF'); L.addColorStop(0.45, dark ? '#EEF2F7' : '#F5F8FB');
        L.addColorStop(0.8, dark ? '#C6D0DD' : '#DCE5EF'); L.addColorStop(1, dark ? '#9FADBF' : '#C3CFDC');
        g.fillStyle = L; g.fill();
      };
      const texture = (cx, cy, r) => {
        g.save(); g.clip();
        // bounce light from the snow underneath
        const B = g.createLinearGradient(0, cy + r * 0.4, 0, cy + r);
        B.addColorStop(0, 'rgba(230,240,255,0)'); B.addColorStop(1, 'rgba(230,240,255,.35)');
        g.fillStyle = B; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        // packed clumps: each lit on its upper left, shaded on its lower right
        for (let i = 0; i < Math.round(r * 0.9); i++) {
          const ang = R() * 6.283, d = Math.sqrt(R()) * r * 0.92, x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d, s = 1 + R() * r * 0.09;
          g.fillStyle = 'rgba(105,128,160,.12)'; g.beginPath(); g.ellipse(x + s * 0.35, y + s * 0.35, s, s * 0.8, R(), 0, 6.283); g.fill();
          g.fillStyle = 'rgba(255,255,255,.55)'; g.beginPath(); g.ellipse(x - s * 0.2, y - s * 0.2, s * 0.8, s * 0.6, R(), 0, 6.283); g.fill();
        }
        // fine grain
        for (let i = 0; i < r * r * 0.35; i++) {
          const x = cx + (R() * 2 - 1) * r, y = cy + (R() * 2 - 1) * r;
          g.fillStyle = R() < 0.55 ? 'rgba(100,122,155,.16)' : 'rgba(255,255,255,.7)';
          g.fillRect(x, y, 0.5 + R() * 0.6, 0.5 + R() * 0.6);
        }
        // glints where the light catches ice crystals
        for (let i = 0; i < r * 0.5; i++) {
          const ang = 3.6 + R() * 1.9, d = r * (0.2 + R() * 0.65), x = cx + Math.cos(ang) * d, y = cy + Math.sin(ang) * d;
          g.fillStyle = R() < 0.5 ? '#FFFFFF' : 'rgba(205,228,255,.95)';
          g.beginPath(); g.arc(x, y, 0.35 + R() * 0.45, 0, 6.283); g.fill();
        }
        // core shadow on the far side
        const C = g.createRadialGradient(cx - r * 0.35, cy - r * 0.35, r * 0.6, cx - r * 0.2, cy - r * 0.2, r * 1.3);
        C.addColorStop(0, 'rgba(70,95,130,0)'); C.addColorStop(1, dark ? 'rgba(40,55,80,.35)' : 'rgba(70,95,130,.22)');
        g.fillStyle = C; g.fillRect(cx - r, cy - r, r * 2, r * 2);
        g.restore();
      };
      const hx = ox, hcy = oy - hy;
      lump(ox, oy, a, R() * 6); shade(ox, oy, a); texture(ox, oy, a);
      // the head's shadow on the body
      g.save(); lump(ox, oy, a, 0); g.clip();
      const D = g.createRadialGradient(hx + c * 0.1, hcy + c * 0.75, c * 0.2, hx + c * 0.1, hcy + c * 0.85, c * 1.05);
      D.addColorStop(0, 'rgba(60,85,120,.32)'); D.addColorStop(1, 'rgba(60,85,120,0)');
      g.fillStyle = D; g.fillRect(ox - a, oy - a, a * 2, a);
      g.restore();
      lump(hx, hcy, c, R() * 6); shade(hx, hcy, c); texture(hx, hcy, c);
      return { cv, w: cv.width / S, h: cv.height / S, ox, oy };
    },
    ball(ctx, x, y, r, rot, dark) {
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.08, x, y, r);
      g.addColorStop(0, '#FFFFFF'); g.addColorStop(0.65, dark ? '#E9EEF4' : '#F3F6FA'); g.addColorStop(1, dark ? '#B9C5D3' : '#D3DDE8');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
      ctx.strokeStyle = dark ? 'rgba(255,255,255,.22)' : 'rgba(80,100,125,.22)'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.fillStyle = 'rgba(120,135,155,.3)';
      for (let k = 0; k < 5; k++) {
        const a = rot + k * 1.9, d = r * (0.25 + 0.13 * k);
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.9, Math.max(0.7, r * 0.04), 0, 6.28); ctx.fill();
      }
    },
    // Each flake is one of a few small, irregular ice chips (crisp, matte, slightly elongated),
    // painted once per theme and drawn turned and scaled. Light blue on the light theme (sampled
    // from the Claude app's snow), white on dark. Flakes fade in over the top of the screen.
    flakeSprites(dark) {
      const key = dark ? 'd' : 'l';
      if (this.sprites && this.sprites[key]) return this.sprites[key];
      const list = [];
      for (let k = 0; k < 8; k++) {
        const cv = document.createElement('canvas'); cv.width = cv.height = 32;
        const c = cv.getContext('2d'), n = 5 + (k % 3), stretch = rnd(1.05, 1.45);
        c.fillStyle = dark ? '#FFFFFF' : '#A8C4E4';
        c.beginPath();
        for (let i = 0; i < n; i++) {
          const t = i / n * 6.283 + rnd(-0.3, 0.3), rr = 13 * rnd(0.65, 1);
          const x = 16 + Math.cos(t) * rr, y = 16 + Math.sin(t) * rr / stretch;
          i ? c.lineTo(x, y) : c.moveTo(x, y);
        }
        c.closePath(); c.fill();
        list.push(cv);
      }
      (this.sprites || (this.sprites = {}))[key] = list;
      return list;
    },
    flakes(ctx, flakes, dark, fade = 1) {
      const sp = this.flakeSprites(dark), m = ctx.getTransform(), k = m.a;
      for (const f of flakes) {
        if (f.y < -4) continue;
        const size = 3.6 + f.r * 1.9, c = Math.cos(f.rot) * size * k, s = Math.sin(f.rot) * size * k;
        ctx.globalAlpha = (dark ? Math.min(1, f.a * 1.1) : 0.72 + 0.28 * f.z) * clamp(f.y / 140, 0, 1) * fade;
        ctx.setTransform(c, s, -s, c, m.e + k * f.x, m.f + k * f.y);
        ctx.drawImage(sp[f.shape], -0.5, -0.5, 1, 1);
      }
      ctx.setTransform(m);
      ctx.globalAlpha = 1;
    },
    dust(ctx, puffs, dark) {
      ctx.fillStyle = dark ? '#FFFFFF' : '#A8C4E4';
      for (const q of puffs) {
        ctx.globalAlpha = q.life * 0.9; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.28); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  };

  /* ====================== SnowMessage ====================== */
  // The short line shown when the snow starts (and when a snowman is finished).
  class SnowMessage {
    constructor() {
      const el = this.el = document.createElement('div');
      el.className = 'lis-toast';
      el.setAttribute('role', 'status');
      document.body.append(el);
    }
    say(text) {
      this.el.textContent = text;
      this.el.classList.add('on');
      clearTimeout(this.tt);
      this.tt = setTimeout(() => this.el.classList.remove('on'), 4200);
    }
    remove() { clearTimeout(this.tt); this.el.remove(); }
  }

  /* ====================== App ====================== */
  const App = {
    on: false, balls: [], snowmen: [],

    start() {
      if (this.on) { // turned back on while melting: stop the melt and carry on
        if (this.melt != null) { this.melt = null; dispatchEvent(new CustomEvent('letitsnow', { detail: { on: true } })); this.kick(); }
        return;
      }
      this.on = true; this.melt = null;
      this.still = matchMedia('(prefers-reduced-motion: reduce)');
      this.ac = new AbortController();
      const sig = { signal: this.ac.signal };
      const cv = this.cv = document.createElement('canvas');
      cv.className = 'lis-canvas'; cv.setAttribute('aria-hidden', 'true');
      document.body.append(cv);
      this.ctx = cv.getContext('2d');
      this.acc = new SnowAccumulation();
      this.snow = new SnowfallEngine(this.acc);
      this.puffs = new Puffs();
      this.msg = new SnowMessage();
      this.ptr = { x: -1e4, y: -1e4, vx: 0, vy: 0, on: false, hist: [] };
      this.grab = null; this.eat = false; this.last = 0; this.raf = 0;
      this.resize();
      this.acc.dustAll(this.still.matches ? 5 : 2.2, this.still.matches ? 14 : 8);

      addEventListener('resize', () => { clearTimeout(this.rt); this.rt = setTimeout(() => this.resize(), 120); }, sig);
      addEventListener('scroll', () => this.kick(), { passive: true, ...sig });
      document.addEventListener('visibilitychange', () => this.kick(), sig);
      this.still.addEventListener('change', () => this.kick(), sig);
      addEventListener('pointermove', e => this.move(e), { passive: true, ...sig });
      addEventListener('pointerdown', e => this.down(e), { capture: true, ...sig });
      addEventListener('pointerup', e => this.up(e), sig);
      addEventListener('pointercancel', e => this.up(e), sig);
      // Stop the page scrolling only while a touch is carrying snow.
      addEventListener('touchstart', e => { if (this.grab) e.preventDefault(); }, { passive: false, ...sig });
      addEventListener('touchmove', e => { if (this.grab) e.preventDefault(); }, { passive: false, ...sig });
      // A press that picked up snow must not also click or select what's underneath.
      addEventListener('click', e => { if (this.eat) { e.preventDefault(); e.stopPropagation(); this.eat = false; } }, { capture: true, ...sig });
      addEventListener('selectstart', e => { if (this.grab) e.preventDefault(); }, sig);
      document.addEventListener('pointerleave', () => { this.ptr.on = false; }, sig);
      // Theme switches recolour the canvas.
      this.mo = new MutationObserver(() => this.kick());
      this.mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

      this.msg.say(CONFIG.message);
      dispatchEvent(new CustomEvent('letitsnow', { detail: { on: true } }));
      this.kick();
    },

    // Remove everything the snow added; seasons.js hears 'letitsnow' and updates the nav button.
    // Turning off melts everything away (about two seconds), then removes it all. With reduced
    // motion it goes at once.
    stop() {
      if (!this.on || this.melt != null) return;
      if (this.still.matches || document.hidden) { this.teardown(); return; }
      this.melt = 0;
      if (this.grab) { if (this.grab.ball) this.grab.ball.held = false; if (this.grab.man) this.grab.man.held = false; this.grab = null; }
      document.documentElement.classList.remove('lis-grabbing');
      dispatchEvent(new CustomEvent('letitsnow', { detail: { on: false } }));
      this.kick();
    },
    teardown() {
      const quiet = this.melt != null; // the 'off' event already went out when the melt began
      this.on = false; this.melt = null;
      cancelAnimationFrame(this.raf); this.raf = 0;
      clearTimeout(this.rt);
      this.ac.abort(); this.mo.disconnect();
      this.cv.remove(); this.msg.remove();
      this.balls = []; this.snowmen = []; this.grab = null; this.plow = null;
      document.documentElement.classList.remove('lis-grabbing');
      if (!quiet) dispatchEvent(new CustomEvent('letitsnow', { detail: { on: false } }));
    },

    isOn() { return this.on && this.melt == null; },

    resize() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      this.W = innerWidth; this.H = innerHeight;
      this.cv.width = this.W * dpr; this.cv.height = this.H * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.acc.collect();
      this.acc.measure(this.W, this.H);
      this.snow.resize(this.W, this.H);
      this.kick();
    },

    /* ---------- loop ---------- */
    // Run the loop only while something moves: falling snow, a moving ball, dust, the snowman's
    // idle animation. Otherwise draw once on demand (scroll, resize, theme change).
    busy() {
      if (document.hidden) return false;
      const still = this.still.matches;
      return !still || this.melt != null || this.plow || this.grab || this.puffs.p.length
        || this.balls.some(b => b.moving) || this.turning
        || this.snowmen.some(m => !still || m.held || !m.on);
    },
    kick() { if (this.on && !this.raf && !document.hidden) this.raf = requestAnimationFrame(ts => this.frame(ts)); },

    frame(ts) {
      this.raf = 0;
      if (!this.on) return;
      const dt = this.last && ts - this.last < 200 ? Math.min(0.033, (ts - this.last) / 1000) : 0.016;
      this.last = ts;
      const t = ts / 1000, still = this.still.matches, { W, H, ctx } = this;
      // The sticky nav's bottom edge: snow below it is clipped there so it never paints over the nav.
      let nav = 0;
      for (const n of document.querySelectorAll('nav')) { const b = n.getBoundingClientRect(); if (b.width && b.top <= 1 && b.bottom > nav) nav = b.bottom; }
      this.acc.measure(W, H, nav);
      // Melting: settled snow sinks away, snowballs shrink, everything fades; then it's all removed.
      let melt = 0;
      if (this.melt != null) {
        melt = this.melt = Math.min(1, this.melt + dt / 2);
        if (melt >= 1) { this.teardown(); return; }
        for (const s of this.acc.live) { const h = s.h; for (let i = 0; i < h.length; i++) h[i] = Math.max(0, h[i] - dt * (5 + h[i] * 1.4)); }
        for (const b of this.balls) b.area *= Math.pow(0.3, dt);
      }
      if (!still) this.snow.step(dt, t, W, H, this.ptr);
      this.stepBalls(dt);
      this.hitSnowmen();
      this.stepPlow(dt, t, still);
      this.turning = false;
      for (const m of this.snowmen) this.stepSnowman(m, dt, t, still);
      this.puffs.step(dt);
      this.acc.relax();
      // ---- draw ----
      const dark = document.documentElement.dataset.theme === 'dark';
      ctx.clearRect(0, 0, W, H);
      for (const s of this.acc.live) if (s.inNav) Renderer.pile(ctx, s, dark);
      ctx.save(); ctx.beginPath(); ctx.rect(0, nav, W, H - nav); ctx.clip();
      for (const s of this.acc.live) if (!s.inNav) Renderer.pile(ctx, s, dark);
      if (this.plow) this.plow.draw(ctx, this.acc.ground, dark);  // in front of the drift, behind the snowmen
      for (const m of this.snowmen) {
        if (!melt) { m.draw(ctx, t, dark, still); continue; }
        // slump: squashed down onto its base and fading out
        const base = m.y + m.r[0];
        ctx.save(); ctx.globalAlpha = 1 - melt;
        ctx.translate(m.x, base); ctx.scale(1 + 0.25 * melt, 1 - 0.6 * melt); ctx.translate(-m.x, -base);
        m.draw(ctx, t, dark, still);
        ctx.restore();
      }
      if (melt) ctx.globalAlpha = 1 - melt;
      for (const b of this.balls) {
        if (b.held) continue;
        if (b.on) { ctx.fillStyle = dark ? 'rgba(0,0,0,.3)' : 'rgba(42,27,18,.12)'; ctx.beginPath(); ctx.ellipse(b.x + 2, b.y + b.r - 1, b.r * 0.85, 2.4, 0, 0, 6.28); ctx.fill(); }
        Renderer.ball(ctx, b.x, b.y, b.r, b.rot, dark);
      }
      ctx.restore();
      Renderer.flakes(ctx, this.snow.flakes, dark, 1 - melt);
      Renderer.dust(ctx, this.puffs.p, dark);
      const g = this.grab;
      if (g && g.ball) Renderer.ball(ctx, g.ball.x, g.ball.y, g.ball.r, g.ball.rot, dark);
      if (this.busy()) this.kick();
    },

    /* ---------- snowballs ---------- */
    stepBalls(dt) {
      const acc = this.acc, W = this.W, g = CONFIG.gravity, balls = this.balls;
      for (const b of balls) {
        if (b.held) continue;
        if (b.on && b.on.ball) { // stacked: ride on the ball below
          const B = b.on.ball;
          if (!balls.includes(B) || B.held) { b.on = null; b.vy = 0; }
          else { b.x = B.x; b.y = B.y - B.r - b.r * 0.8; b.vx = 0; continue; }
        }
        if (b.on) { // rolling or resting on snow: moves with its element as the page scrolls
          const s = b.on.s;
          b.on.rx += b.vx * dt;
          b.x = s.r.left + b.on.rx;
          if (!s.covers(b.x)) { b.on = null; b.vy = 0; continue; } // rolled off the edge
          b.vx *= Math.pow(0.3, dt);      // snow is sticky
          if (Math.abs(b.vx) < 2) b.vx = 0;
          b.rot += b.vx * dt / b.r;
          // Rolling picks up the snow it passes over, so the ball grows.
          if (b.vx) b.grow(s.take(b.x, b.r * 0.5, 0.6));
          b.y = s.top(b.x) - b.r + 1.5;
          if (b.x < b.r || b.x > W - b.r) { b.vx = -b.vx * 0.5; b.on.rx = clamp(b.x, b.r, W - b.r) - s.r.left; }
          continue;
        }
        // flying
        const prevBottom = b.y + b.r;
        b.vy += g * dt; b.vx *= Math.pow(0.85, dt);
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.rot += b.vx * dt / b.r * 0.5;
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.5; }
        else if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.5; }
        const s = acc.under(b.x, prevBottom - 2);
        if (s && b.y + b.r >= s.top(b.x) && b.vy > 0) {
          const top = s.top(b.x), hit = b.vy;
          b.y = top - b.r + 1.5;
          if (hit > 340) { // bounce, kicking up snow
            b.vy = -hit * 0.3; b.vx *= 0.75;
            this.puffs.burst(b.x, top, 6 + Math.min(14, hit / 60 | 0), Math.min(260, hit * 0.35));
          } else {
            b.vy = 0; b.on = { s, rx: b.x - s.r.left };
            if (hit > 140) this.puffs.burst(b.x, top, 4, 90);
          }
        }
      }
      // Ball against ball: stack a smaller ball dropped on a bigger one, otherwise bounce apart.
      for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i], c = balls[j];
        if (a.held || c.held || (a.on && a.on.ball === c) || (c.on && c.on.ball === a)) continue;
        const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy), min = a.r + c.r;
        if (d >= min || d < 0.01) continue;
        const nx = dx / d, ny = dy / d;
        const [top, bot] = a.y < c.y ? [a, c] : [c, a];
        const rel = Math.hypot(top.vx - bot.vx, top.vy - bot.vy);
        if (bot.on && !top.on && Math.abs(ny) > 0.7 && top.r < bot.r * 1.2 && rel < 1100 && !this.stackedOn(bot, top)) {
          top.on = { ball: bot }; top.vx = top.vy = 0;
          this.puffs.burst(top.x, top.y + top.r, 5, 80);
          this.checkSnowman(top);
          continue;
        }
        // separate (resting balls only slide sideways) and exchange momentum
        const ma = a.r * a.r, mc = c.r * c.r, over = min - d;
        const pa = mc / (ma + mc), pc = ma / (ma + mc);
        if (a.on) { if (a.on.s) a.on.rx -= nx * over * pa; } else { a.x -= nx * over * pa; a.y -= ny * over * pa; }
        if (c.on) { if (c.on.s) c.on.rx += nx * over * pc; } else { c.x += nx * over * pc; c.y += ny * over * pc; }
        const vn = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
        if (vn < 0) {
          const imp = -(1 + 0.4) * vn / (1 / ma + 1 / mc);
          a.vx -= imp * nx / ma; c.vx += imp * nx / mc;
          if (!a.on) a.vy -= imp * ny / ma;
          if (!c.on) c.vy += imp * ny / mc;
          if (-vn > 200) this.puffs.burst(a.x + nx * a.r, a.y + ny * a.r, 8, Math.min(240, -vn * 0.4));
        }
      }
    },
    stackedOn(bot, top) { for (let b = bot; b && b.on; b = b.on.ball) if (b === top) return true; return false; },

    // The snowplow: called when the drift is too deep; sweeps up snowballs and knocks down snowmen.
    stepPlow(dt, t, still) {
      const G = this.acc.ground;
      if (!this.plow) {
        if (this.melt != null || !G.h || t < (this.plowNext || 0)) return;
        let sum = 0; for (const v of G.h) sum += v;
        if (sum / G.h.length < CONFIG.groundMax * CONFIG.plowAt) return;
        this.plowNext = t + 20;
        if (still) { G.take(this.W / 2, this.W, 0.5); return; } // reduced motion: just clear it
        this.plow = new Snowplow(this.W, this.H);
      }
      const p = this.plow;
      p.step(dt, G, this.puffs);
      // A snowman in its path collapses as the blade hits it, and its snow goes in with the rest.
      for (const m of this.snowmen) {
        if (m.held || !(m.on && m.on.s === G) || m.x + m.r[0] * 0.8 < p.x) continue;
        this.crumble(m);
        p.blade += Math.PI * (m.r[0] ** 2 + m.r[1] ** 2) * 0.5;
      }
      for (const b of this.balls) {
        if (b.held || !(b.on && b.on.s === G)) continue;
        if (b.x + b.r > p.x - 4 && b.x - b.r < p.x + 24 * p.s) {   // scooped up by the blade
          this.puffs.burst(b.x, b.y, 10, b.r * 6);
          p.blade += b.area;
          this.balls = this.balls.filter(o => o !== b && !(o.on && o.on.ball === b));
        }
      }
      if (p.done) { this.plow = null; this.plowNext = t + 12; }
    },

    // A loose ball that lands on or hits a snowman knocks it over: both crumble into snow.
    hitSnowmen() {
      for (const b of this.balls) {
        if (b.held || (b.on && !b.on.ball && Math.abs(b.vx) < 30)) continue;
        const m = this.snowmen.find(m => !m.held && m.centres().some(([x, y, r]) => (b.x - x) ** 2 + (b.y - y) ** 2 < (r + b.r * 0.9) ** 2));
        if (!m) continue;
        this.crumble(m, b);
        return;
      }
    },
    crumble(m, ball) {
      const [[x0, y0, a], [x1, y1, c]] = m.centres();
      for (const [x, y, r] of [[x0, y0, a], [x1, y1, c]]) {
        this.puffs.burst(x, y - r * 0.3, 26, r * 9, 1.6);
        this.puffs.burst(x, y, 14, r * 4, 2.5);
      }
      if (ball) {
        this.puffs.burst(ball.x, ball.y, 12, ball.r * 7, 1.6);
        this.balls = this.balls.filter(b => b !== ball && !(b.on && b.on.ball === ball));
      }
      // the snow lands in a heap where it stood
      const s = m.on && m.on.s || this.acc.under(x0, y0) || this.acc.ground;
      if (s.h) {
        const total = (a * a + c * c) * 0.06 + (ball ? ball.r * ball.r * 0.04 : 0);
        for (let i = 0; i < 9; i++) s.add(x0 + rnd(-a * 1.3, a * 1.3), total / 9);
      }
      this.snowmen = this.snowmen.filter(o => o !== m);
      this.kick();
    },

    // One ball stacked on another that sits on snow: that's a snowman.
    checkSnowman(top) {
      const base = top.on && top.on.ball;
      if (!base || !base.on || !base.on.s) return;
      this.makeSnowman([base, top]);
    },

    makeSnowman(two) {
      two.sort((p, q) => q.r - p.r);
      const [b0] = two;
      // The head is a little smaller than the body.
      const r0 = Math.max(14, two[0].r), r1 = Math.max(10, Math.min(two[1].r, r0 * 0.8));
      const surf = b0.on && b0.on.s ? b0.on.s : this.acc.under(b0.x, b0.y) || this.acc.ground;
      const m = new Snowman([r0, r1], clamp(b0.x, r0, this.W - r0), b0.y);
      m.on = { s: surf, rx: m.x - surf.r.left };
      this.snowmen.push(m);
      if (this.snowmen.length > CONFIG.maxSnowmen) this.crumble(this.snowmen[0]);
      this.balls = this.balls.filter(b => !two.includes(b) && !(b.on && two.includes(b.on.ball)));
      this.puffs.burst(m.x, m.y - r0, 16, 160);
      this.msg.say('You built a snowman! ⛄ Drag it to move it.');
    },

    stepSnowman(m, dt, t, still) {
      if (m.aim(this.ptr, dt, still)) this.turning = true;
      if (m.step(dt, this.acc, CONFIG.gravity) === 'landed') this.puffs.burst(m.x, m.y + m.r[0], 10, 140);
      // Now and then a little snow dust falls off its shoulders.
      if (!still && !m.held && (m.dustIn -= dt) < 0) {
        m.dustIn = rnd(0.7, 1.8);
        const [, [x1, y1, b]] = m.centres();
        this.puffs.burst(x1 + rnd(-b, b) * 0.6, y1 - b * 0.7, 2, 30);
      }
    },

    /* ---------- input ---------- */
    move(e) {
      const p = this.ptr, now = performance.now();
      p.hist.push([now, e.clientX, e.clientY]);
      while (p.hist.length > 2 && now - p.hist[0][0] > 90) p.hist.shift();
      const [t0, x0, y0] = p.hist[0], span = Math.max(16, now - t0) / 1000;
      p.vx = (e.clientX - x0) / span; p.vy = (e.clientY - y0) / span;
      p.x = e.clientX; p.y = e.clientY; p.on = e.pointerType === 'mouse' || !!this.grab;
      const g = this.grab;
      if (!g) { if (this.snowmen.length) this.kick(); return; } // snowmen watch the pointer
      if (g.ball) {
        g.ball.x = p.x; g.ball.y = p.y;
        g.ball.rot += p.vx * 0.0015;
        const got = this.scoop(p.x, p.y, Math.max(10, g.ball.r * 0.9));
        if (got) g.ball.grow(got);
      } else if (g.man) { g.man.x = clamp(p.x + g.dx, g.man.r[0], this.W - g.man.r[0]); g.man.y = p.y + g.dy; }
      this.kick();
    },

    // Take the settled snow near (x, y). A new press (`strict`) must land on the snow itself, never
    // more than a few px inside the element under it, so buttons and links keep their clicks.
    scoop(x, y, radius, strict) {
      let got = 0;
      for (const s of this.acc.live) {
        if (x < s.r.left - radius || x > s.r.right + radius) continue;
        const d = s.depth(clamp(x, s.r.left, s.r.right));
        if (d < 0.6) continue;
        if (strict ? y > s.r.top + strict || y < s.r.top - d - 10 : Math.abs(y - (s.r.top - d / 2)) > radius + d / 2 + 6) continue;
        got += s.take(x, radius);
      }
      if (got > 4) this.puffs.burst(x, y, 2, 70);
      return got;
    },

    hitBall(x, y) {
      for (let i = this.balls.length - 1; i >= 0; i--) {
        const b = this.balls[i];
        if ((x - b.x) ** 2 + (y - b.y) ** 2 < (b.r + 8) ** 2) return b;
      }
      return null;
    },

    down(e) {
      if (this.melt != null) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const x = e.clientX, y = e.clientY, touch = e.pointerType !== 'mouse';
      this.move(e);
      let grab = null;
      const m = this.snowmen.slice().reverse().find(m => m.hit(x, y));
      if (m) {
        m.held = true; m.on = null;
        grab = { man: m, dx: m.x - x, dy: m.y - y };
      } else {
        const b = this.hitBall(x, y);
        if (b) {
          b.held = true; b.on = null;
          for (const o of this.balls) if (o.on && o.on.ball === b) { o.on = null; o.vy = 0; } // what sat on it tumbles
          grab = { ball: b };
        } else if (this.balls.length < CONFIG.maxBalls + 2) {
          const got = this.scoop(x, y, touch ? 18 : 12, touch ? 6 : 3);
          if (got > 6) {
            const nb = new Snowball(x, y, Math.max(30, got));
            nb.held = true;
            this.balls.push(nb);
            grab = { ball: nb };
            this.trim();
          }
        }
      }
      if (!grab) return;
      this.grab = grab;
      this.eat = true;
      e.preventDefault();
      document.documentElement.classList.add('lis-grabbing');
      this.kick();
    },

    up() {
      const g = this.grab;
      if (!g) return;
      this.grab = null;
      setTimeout(() => { this.eat = false; }); // the click (if any) has fired by now
      document.documentElement.classList.remove('lis-grabbing');
      const p = this.ptr, still = this.still.matches, now = performance.now();
      // Throw speed: how far the pointer went over the last ~90 ms. Holding still before letting go
      // (no recent moves) just drops the ball.
      const recent = p.hist.filter(h => now - h[0] < 90);
      if (recent.length < 2) p.vx = p.vy = 0;
      else { const [t0, x0, y0] = recent[0], span = Math.max(16, now - t0) / 1000; p.vx = (p.x - x0) / span; p.vy = (p.y - y0) / span; }
      if (g.ball) { // throw with the pointer's recent velocity
        const b = g.ball;
        b.held = false;
        b.vx = still ? 0 : clamp(p.vx, -1800, 1800);
        b.vy = still ? 0 : clamp(p.vy, -1800, 1800);
        this.settle(b.x, b.y, b.r, (top, s) => { b.y = top - b.r + 1.5; b.vy = 0; if (Math.abs(b.vx) < 120) { b.vx = 0; b.on = { s, rx: b.x - s.r.left }; } });
      }
      if (g.man) {
        const m = g.man; m.held = false; m.vy = 0;
        this.settle(m.x, m.y, m.r[0], (top, s) => { m.y = top - m.r[0] + 2; m.on = { s, rx: m.x - s.r.left }; });
      }
      if (!this.ptr.on) this.ptr.x = this.ptr.y = -1e4;
      this.kick();
    },

    // Let go with a ball sunk into the snow it was scooped from: lift it onto that surface rather
    // than let it drop through to whatever is below.
    settle(x, y, r, put) {
      for (const s of this.acc.live) {
        if (!s.covers(x)) continue;
        const top = s.top(x);
        if (top > y - r && top < y + r) { put(top, s); return; }
      }
    },

    // Keep the number of loose snowballs in check: the oldest crumbles.
    trim() {
      const loose = this.balls.filter(b => !b.held);
      if (loose.length <= CONFIG.maxBalls) return;
      const old = loose.sort((p, q) => p.born - q.born)[0];
      this.puffs.burst(old.x, old.y, 10, old.r * 5);
      this.balls = this.balls.filter(b => b !== old && !(b.on && b.on.ball === old));
    }
  };

  // Turn the styles on with the script, so pages pay nothing until the snow is wanted.
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = (document.currentScript && document.currentScript.dataset.css) || 'snow.css';
  document.head.append(css);

  window.LetItSnow = { start: () => App.start(), stop: () => App.stop(), isOn: () => App.isOn() };
})();
