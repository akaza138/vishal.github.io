/*
 * Seasonal effects: one <canvas> over the hero, snow caps on [data-snowcap], and a nav toggle.
 * A page with <body data-season-target="viewport"> gets one fixed canvas over the whole viewport instead.
 * Reads window.SEASONS_CONFIG (seasons.config.js), which must load first.
 * Test a season with ?season=winter|pongal|monsoon|diwali|none (or #season-winter where query strings are stripped).
 */
(() => {
  const C = window.SEASONS_CONFIG;
  if (!C) return;
  // Viewport mode: one fixed canvas over the whole window (used on the case-study pages).
  const full = document.body.dataset.seasonTarget === 'viewport';
  // Otherwise the page has separate desktop and mobile heroes; use whichever is showing.
  const pickHero = () => full ? document.body
    : C.targets.map(s => document.querySelector(s)).find(e => e && e.offsetHeight) || null;
  let hero = pickHero();
  if (!hero) return;

  /* ---------- pick the season ---------- */
  const pad = n => String(n).padStart(2, '0');
  const now = new Date();
  const md = pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  const ymd = now.getFullYear() + '-' + md;
  // String compare works because both sides are zero-padded. "MM-DD" ranges may wrap the year.
  const hit = ([a, b]) => a.length > 5 ? ymd >= a && ymd <= b
    : a <= b ? md >= a && md <= b : md >= a || md <= b;
  const forced = new URLSearchParams(location.search).get('season')
    || (location.hash.match(/^#season-(\w+)$/) || [])[1];
  const season = forced
    ? C.seasons.find(s => s.id === forced) || null
    : C.seasons.find(s => s.enabled && s.ranges.some(hit)) || null;
  if (!season) return;

  /* ---------- state ---------- */
  const store = {
    get() { try { return localStorage.getItem(C.storageKey) !== 'off'; } catch { return true; } },
    set(v) { try { localStorage.setItem(C.storageKey, v ? 'on' : 'off'); } catch {} }
  };
  let on = store.get(), visible = !document.hidden, inView = true, running = false, raf = 0, last = 0;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const small = matchMedia('(max-width: 640px)');
  const rnd = ([a, b]) => a + Math.random() * (b - a);
  const pick = a => a[Math.random() * a.length | 0];

  /* ---------- canvas ---------- */
  const cv = document.createElement('canvas');
  cv.className = full ? 'season-fx season-fx-full' : 'season-fx';
  cv.setAttribute('aria-hidden', 'true');
  hero.append(cv);
  const io = new IntersectionObserver(([e]) => { inView = e.isIntersecting; sync(); });
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, parts = [], dark = false;

  // Diya glow is drawn once to a small sprite and stamped, far cheaper than shadowBlur per frame.
  const glow = {};
  const sprite = col => glow[col] || (glow[col] = (() => {
    const s = document.createElement('canvas'); s.width = s.height = 32;
    const g = s.getContext('2d'), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, '#FFF7E0'); r.addColorStop(0.18, col); r.addColorStop(1, 'rgba(249,115,22,0)');
    g.fillStyle = r; g.fillRect(0, 0, 32, 32); return s;
  })());

  // Each particle gets a fresh start; `first` scatters the initial batch over the whole hero.
  function spawn(p, first) {
    const id = season.id, dur = rnd(season.duration);
    p.size = rnd(season.size); p.a = rnd(season.alpha); p.c = pick(season.colors);
    p.x = Math.random() * W;
    p.v = (H + 40) / dur;                 // px per second
    p.ph = Math.random() * 6.28;          // sway phase
    p.sw = id === 'monsoon' ? 0 : rnd([6, 18]); // sway amplitude
    p.f = rnd([0.3, 0.8]);                // sway speed
    p.ox = p.vx = p.vy = 0;               // pointer push: offset and velocity
    p.rot = Math.random() * 6.28; p.leaf = id === 'pongal' && Math.random() < 0.6;
    if (season.layers) { // depth layers: far flakes are small, faint and slow; near ones big and quick
      let k = Math.random() * season.layers.reduce((s, L) => s + L.weight, 0), L = season.layers[0];
      for (const l of season.layers) if ((k -= l.weight) < 0) { L = l; break; }
      p.size = 2 * rnd(L.r); p.a = L.alpha; p.c = '#FFFFFF';
      p.v = H / L.fall;                   // one screen height per `fall` seconds, whatever the screen
      p.sw = L.swayPx * Math.min(1, W / 1600) + 4; p.f = Math.PI / L.sway; // full sway cycle: 2 × sway s
    }
    if (id === 'diwali') p.y = first ? Math.random() * H : H + 10;
    else p.y = first ? Math.random() * H : -20;
    return p;
  }

  function resize() {
    const h = pickHero();
    if (h && h !== hero) { io.unobserve(hero); hero = h; hero.append(cv); io.observe(hero); } // crossed the breakpoint
    const dpr = Math.min(2, devicePixelRatio || 1);
    W = full ? innerWidth : hero.clientWidth; H = full ? innerHeight : hero.clientHeight;
    cv.width = W * dpr; cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = season.density // flakes per 1600×1000 of screen, so phones and big monitors look equally snowy
      ? Math.max(18, Math.round(season.density * W * H / 1.6e6))
      : Math.round(rnd(small.matches ? season.countMobile : season.count));
    parts = Array.from({ length: still.matches ? Math.round(n / 3) : n }, () => spawn({}, true));
    if (!running) frame(0);
  }

  function draw(p, t) {
    const x = p.x + p.ox + Math.sin(t * p.f + p.ph) * p.sw;
    ctx.globalAlpha = p.a;
    switch (season.id) {
      case 'monsoon': // thin diagonal streak, falling left to right
        ctx.strokeStyle = p.c; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, p.y); ctx.lineTo(x + p.size * 0.35, p.y + p.size); ctx.stroke();
        break;
      case 'diwali': { // fades out as it rises
        ctx.globalAlpha = p.a * Math.max(0, Math.min(1, p.y / H));
        const s = p.size * 6;
        ctx.drawImage(sprite(p.c), x - s / 2, p.y - s / 2, s, s);
        break;
      }
      case 'pongal':
        ctx.fillStyle = p.c;
        if (p.leaf) { // slim sugarcane leaf, slowly turning
          ctx.save(); ctx.translate(x, p.y); ctx.rotate(p.rot + t * 0.3);
          ctx.beginPath(); ctx.ellipse(0, 0, p.size * 0.28, p.size * 1.3, 0, 0, 6.28); ctx.fill(); ctx.restore();
        } else { ctx.beginPath(); ctx.arc(x, p.y, p.size * 0.35, 0, 6.28); ctx.fill(); } // kolam dot
        break;
      default: // snow: plain white at night; in the light theme a thin blue-grey rim keeps it readable
        ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(x, p.y, p.size / 2, 0, 6.28); ctx.fill();
        if (!dark) { ctx.strokeStyle = '#90A9C1'; ctx.lineWidth = 0.6; ctx.stroke(); }
    }
  }

  /* ---------- interaction ---------- */
  // Pointer is tracked on window (the canvas never takes events). Particles near it are nudged away
  // and ease back; a press inside the hero throws a small puff. Both are off with reduced motion.
  const R = 110, PUSH = 900;              // push radius (px) and strength
  const ptr = { x: -1e4, y: -1e4 };
  let puffs = [];
  const local = e => { if (full) return [e.clientX, e.clientY]; const b = hero.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') [ptr.x, ptr.y] = local(e); }, { passive: true });
  document.addEventListener('pointerleave', () => { ptr.x = ptr.y = -1e4; });
  addEventListener('pointerdown', e => {
    const [x, y] = local(e);
    if (!running || season.id === 'monsoon' || x < 0 || y < 0 || x > W || y > H) return;
    for (let i = 0; i < 12; i++) {
      const p = spawn({}, true), a = Math.random() * 6.28, sp = rnd([90, 260]);
      Object.assign(p, { x, y, sw: 0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, base: p.a, size: p.size * 0.8 });
      puffs.push(p);
    }
  }, { passive: true });

  function frame(ts) {
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
    const t = ts / 1000, up = season.id === 'diwali', damp = Math.pow(0.03, dt);
    ctx.clearRect(0, 0, W, H);
    for (const P of piles) P.rect = P.el.getBoundingClientRect();
    dark = document.documentElement.dataset.theme === 'dark';
    if (on && !(still.matches && season.id === 'monsoon')) {
      for (const p of parts) {
        p.y += (up ? -p.v : p.v) * dt;
        if (season.id !== 'monsoon') { // rain just falls through
          const dx = p.x + p.ox - ptr.x, dy = p.y - ptr.y, d = Math.hypot(dx, dy);
          if (d < R && d > 0.1) { const k = PUSH * (1 - d / R) * dt / d; p.vx += dx * k; p.vy += dy * k; }
          p.vx -= p.ox * 2 * dt;          // spring back toward its own column
          p.vx *= damp; p.vy *= damp; p.ox += p.vx * dt; p.y += p.vy * dt;
        }
        if (up ? p.y < -20 : p.y > H + 20) spawn(p, false);
        else if (piles.length && land(p.x + p.ox + Math.sin(t * p.f + p.ph) * p.sw, p.y, p.size)) spawn(p, false);
        draw(p, t);
      }
      stream(dt);
      // Puffs: fly out, slow down, drift with the season (snow sinks, diyas rise) and fade.
      puffs = puffs.filter(p => (p.life -= dt * (p.decay || 0.9)) > 0);
      for (const p of puffs) {
        p.vx *= damp; p.vy = p.vy * damp + (p.g ?? (up ? -40 : 40)) * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.a = p.base * p.life;
        draw(p, t);
      }
    }
    ctx.globalAlpha = 1;
    if (on && piles.length) { stepPiles(dt); drawPiles(); }
    if (running) raf = requestAnimationFrame(frame);
  }

  // Animate only when on, motion allowed, tab visible and hero on screen.
  function sync() {
    const go = on && visible && inView && !still.matches;
    if (go && !running) { running = true; last = 0; raf = requestAnimationFrame(frame); }
    if (!go && running) { running = false; cancelAnimationFrame(raf); }
    if (!go) { last = 0; frame(0); } // one static frame (or a clear canvas when off)
  }

  /* ---------- snow caps ---------- */
  // A lumpy pile drawn at the element's real width so lumps don't stretch.
  function capPath(w, h) {
    const n = Math.max(3, Math.round(w / 26)), pts = [];
    for (let i = 0; i <= n; i++) pts.push([w * i / n, 3 + Math.random() * 4]);
    let d = `M0 ${h} C-1 ${h - 4} 0 ${pts[0][1] + 2} 4 ${pts[0][1]}`;
    for (let i = 1; i <= n; i++) {
      const [xa, ya] = pts[i - 1], [xb, yb] = pts[i];
      d += ` Q${(xa + xb) / 2} ${Math.min(ya, yb) - 4} ${i === n ? w - 4 : xb} ${yb}`;
    }
    return d + ` C${w} ${pts[n][1] + 2} ${w + 1} ${h - 4} ${w} ${h} Q${w / 2} ${h - 3} 0 ${h}Z`;
  }
  function caps() {
    makePiles();
    document.querySelectorAll('.snowcap').forEach(e => e.remove());
    if (!on || !season.snowcaps) return;
    for (const el of document.querySelectorAll('[data-snowcap]')) {
      if (!el.offsetWidth) continue; // hidden layout (desktop vs mobile); redone on resize
      addCap(el); bindCap(el);
    }
  }
  function addCap(el) {
    const cs = getComputedStyle(el);
    if (cs.position === 'static') el.style.position = 'relative'; // cap is positioned against el
    // Sit on the flat part of the top edge: pull in from rounded corners, overhang 3px each side.
    const inset = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, 24) * 0.55;
    const w = Math.round(el.offsetWidth - 2 * inset + 6), h = 15;
    el.insertAdjacentHTML('afterbegin',
      `<svg class="snowcap" aria-hidden="true" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="left:${inset - 3}px;top:${4 - h}px"><path d="${capPath(w, h)}"/></svg>`);
    return el.firstElementChild;
  }

  /* ---------- hover snow (LeetCode-style) ---------- */
  // Hovering a button, chip or capped element with a mouse puts a cap on it (if it has none) and
  // keeps a thin stream of tiny flakes falling from its bottom edge until the pointer leaves.
  const HOVER = C.hoverTargets || '[data-snowcap], .btn, .chip';
  let streamEl = null, tempCap = null, acc = 0;
  function startStream(el) {
    streamEl = el; acc = 0;
    if (!el.querySelector(':scope > .snowcap')) {
      tempCap = addCap(el);
      if (!still.matches) tempCap.animate([{ opacity: 0, scale: '1 0' }, { opacity: 1, scale: '1 1' }], { duration: 350, easing: 'ease-out' });
    }
  }
  function stopStream() {
    const cap = tempCap; streamEl = tempCap = null;
    if (!cap) return;
    if (still.matches) return cap.remove();
    cap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).onfinish = () => cap.remove();
  }
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse' || !on || !season.snowcaps) return;
    const el = e.target.closest(HOVER);
    if (el === streamEl) return;
    stopStream();
    if (el && el.offsetWidth) startStream(el);
  }, { passive: true });
  document.addEventListener('pointerleave', stopStream);
  // Called from frame(): emit ~45 flakes a second along the hovered element's bottom edge.
  function stream(dt) {
    if (!streamEl || !streamEl.isConnected) return;
    const b = streamEl.getBoundingClientRect(), o = full ? { left: 0, top: 0 } : hero.getBoundingClientRect();
    for (acc += dt * 45; acc >= 1 && puffs.length < 400; acc--) {
      const p = spawn({}, true);
      Object.assign(p, {
        x: b.left - o.left + 6 + Math.random() * (b.width - 12), y: b.bottom - o.top - 2,
        vx: (Math.random() - 0.5) * 30, vy: rnd([20, 70]), sw: rnd([2, 8]),
        life: 1, decay: rnd([0.3, 0.5]), g: rnd([450, 700]), base: rnd([0.7, 1]), size: rnd([1.4, 3]),
        c: pick(['#A9B8CA', '#BAC6D4', '#C9D4E0']) // a shade deeper than the snowfall so it reads on white
      });
      puffs.push(p);
    }
  }

  /* ---------- snow cap press ---------- */
  // Press a permanent cap to brush it off in a burst of snow; it settles back a few seconds later.
  const capped = new WeakSet();
  function shed(el, n, spread) {
    if (!running) return;
    const b = el.getBoundingClientRect(), o = full ? { left: 0, top: 0 } : hero.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const p = spawn({}, true);
      Object.assign(p, {
        x: b.left - o.left + Math.random() * b.width, y: b.top - o.top - 2, sw: 0,
        vx: (Math.random() - 0.5) * spread, vy: -Math.random() * spread * 0.6,
        life: 1, decay: 0.6, g: 260, base: p.a, size: p.size * 0.75
      });
      puffs.push(p);
    }
  }
  function bindCap(el) {
    if (capped.has(el)) return;
    capped.add(el);
    el.addEventListener('pointerdown', e => {
      const cap = el.querySelector(':scope > .snowcap');
      if (!cap || cap === tempCap || cap.dataset.gone) return;
      cap.dataset.gone = 1;
      const b = el.getBoundingClientRect(), dir = e.clientX < b.left + b.width / 2 ? 1 : -1; // brush away from the press
      const off = still.matches ? null
        : cap.animate([{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: `${dir * 24}px -6px` }], { duration: 320, easing: 'ease-in', fill: 'forwards' });
      if (!off) cap.style.opacity = 0;
      shed(el, 16, 220);
      setTimeout(() => { // snow settles again
        off && off.cancel(); cap.style.opacity = '';
        if (!still.matches) cap.animate([{ opacity: 0, scale: '1 0' }, { opacity: 1, scale: '1 1' }], { duration: 900, easing: 'ease-out' });
        delete cap.dataset.gone;
      }, 6000);
    });
  }

  /* ---------- snow piles (like Claude's holiday input box) ---------- */
  // Flakes that land on a [data-snowpile] element build up along its top edge as an uneven heap.
  // Each heap carries a snowball: drag it (or nudge it with the mouse, or tap it), and it rolls,
  // clears a track through the snow and grows from what it picks up. Snow keeps falling and
  // slowly fills the track back in. Piles only work with the full-window canvas.
  const COL = 3, MAXH = 10, MINH = 0.8, BALL = [13, 26];
  let piles = [], drag = null, dragX = 0, eat = false;
  function makePiles() {
    const old = new Map(piles.map(P => [P.el, P]));
    piles = on && full && season.snowpile
      ? [...document.querySelectorAll(C.pileTargets || '[data-snowpile]')].filter(el => el.offsetWidth).map(el => {
        const n = Math.ceil(el.offsetWidth / COL) + 1, prev = old.get(el);
        if (prev && prev.h.length === n) return prev; // keep the snow through a resize that didn't change width
        const h = new Float32Array(n);  // starts lightly snowed on, lumpy
        for (let i = 0; i < n; i++) h[i] = 3.5 + 2 * Math.sin(i * 0.31 + Math.random() * 0.6) + Math.random() * 1.6;
        return { el, h, rect: el.getBoundingClientRect(), b: { x: (n - 1) * COL * 0.86, r: BALL[0], vx: 0, rot: 0 } };
      })
      : [];
  }
  const ground = (P, x) => P.h[Math.max(0, Math.min(P.h.length - 1, Math.round(x / COL)))];
  const ballXY = P => [P.rect.left + P.b.x, P.rect.top - ground(P, P.b.x) - P.b.r + 1.5];

  // A flake at (x, y) settles if it reaches the heap's surface; it's added there and slumps sideways.
  function land(x, y, size) {
    for (const P of piles) {
      const R = P.rect;
      if (x < R.left || x > R.right || y < R.top - MAXH - 2 || y > R.top + 4) continue;
      const i = Math.round((x - R.left) / COL), a = size * 0.45;
      if (y < R.top - P.h[i]) return false;
      for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < P.h.length) P.h[j] = Math.min(MAXH, P.h[j] + a / (1 + k * k)); }
      return true;
    }
    return false;
  }

  function stepPiles(dt) {
    for (const P of piles) {
      const h = P.h, b = P.b, n = h.length;
      // Heaps slump: a column much taller than its neighbour sheds a little into it.
      for (let i = 0; i < n - 1; i++) {
        const d = h[i] - h[i + 1];
        if (Math.abs(d) > 1.6) { const m = (d - Math.sign(d) * 1.6) * 0.2; h[i] -= m; h[i + 1] += m; }
      }
      if (!dt) continue;
      const [cx, cy] = ballXY(P);
      if (drag === P) b.vx = Math.max(-900, Math.min(900, (dragX - P.rect.left - b.x) * 12));
      else if (Math.hypot(ptr.x - cx, ptr.y - cy) < b.r + 10) b.vx += Math.sign(cx - ptr.x || 1) * 700 * dt; // mouse nudges it
      b.vx *= Math.pow(0.2, dt);         // snow is sticky: rolling friction
      b.x += b.vx * dt;
      const lo = b.r * 0.7, hi = (n - 1) * COL - b.r * 0.7; // may overhang the ends a little, like the original
      if (b.x < lo || b.x > hi) { b.x = Math.max(lo, Math.min(hi, b.x)); b.vx *= -0.3; }
      b.rot += b.vx * dt / b.r;
      if (Math.abs(b.vx) > 6) { // clear a track under the ball and grow from what it scooped up
        let got = 0;
        const a = Math.max(0, Math.round((b.x - b.r * 0.6) / COL)), z = Math.min(n - 1, Math.round((b.x + b.r * 0.6) / COL));
        for (let i = a; i <= z; i++) if (h[i] > MINH) { got += h[i] - MINH; h[i] = MINH; }
        b.r = Math.min(BALL[1], b.r + got * 0.01);
      }
    }
  }

  function drawPiles() {
    for (const P of piles) {
      const R = P.rect, h = P.h, n = h.length;
      if (R.bottom < -40 || R.top > H + 60) continue;
      ctx.save();
      ctx.fillStyle = dark ? '#ECEBE7' : '#FFFFFF';
      ctx.shadowColor = dark ? 'rgba(0,0,0,.35)' : 'rgba(42,27,18,.28)'; ctx.shadowBlur = 3; ctx.shadowOffsetY = 1;
      ctx.beginPath(); ctx.moveTo(R.left - 2, R.top + 3);
      for (let i = 0; i < n; i++) {
        const edge = Math.min(1, (i + 1) / 3, (n - i) / 3); // round off the two ends
        ctx.lineTo(R.left + Math.min(i * COL, R.width), R.top - h[i] * edge);
      }
      ctx.lineTo(R.right + 2, R.top + 3); ctx.closePath(); ctx.fill();
      // Snowball: soft shading, a contact shadow and a few flecks that turn as it rolls.
      const b = P.b, [cx, cy] = ballXY(P);
      ctx.shadowColor = 'transparent';
      ctx.fillStyle = dark ? 'rgba(0,0,0,.35)' : 'rgba(42,27,18,.12)';
      ctx.beginPath(); ctx.ellipse(cx + 2, cy + b.r - 1, b.r * 0.8, 2.5, 0, 0, 6.28); ctx.fill();
      const g = ctx.createRadialGradient(cx - b.r * 0.35, cy - b.r * 0.4, b.r * 0.1, cx, cy, b.r);
      g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, dark ? '#CFCDC8' : '#DEDBD6');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, b.r, 0, 6.28); ctx.fill();
      ctx.strokeStyle = dark ? 'rgba(255,255,255,.25)' : 'rgba(42,27,18,.16)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(120,115,110,.35)';
      for (let k = 0; k < 4; k++) {
        const a = b.rot + k * 1.7, d = b.r * (0.35 + 0.12 * k);
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.9, 0, 6.28); ctx.fill();
      }
      ctx.restore();
    }
  }

  // Grab the ball with a mouse (or give it a push with a tap). Listening on window keeps the canvas
  // click-through; preventDefault only when the press is on the ball, so text selection elsewhere is untouched.
  addEventListener('pointerdown', e => {
    for (const P of piles) {
      const [cx, cy] = ballXY(P);
      if (Math.hypot(e.clientX - cx, e.clientY - cy) > P.b.r + 6) continue;
      e.preventDefault();
      eat = true; // the press must not also click whatever is under the ball
      if (e.pointerType === 'mouse') { drag = P; dragX = e.clientX; }
      else P.b.vx += Math.sign(cx - e.clientX || 1) * 380;
      return;
    }
  }, { capture: true });
  addEventListener('pointermove', e => { if (drag) dragX = e.clientX; }, { passive: true });
  addEventListener('pointerup', () => { drag = null; setTimeout(() => { eat = false; }); }); // click fires before this timeout
  addEventListener('click', e => { if (eat) { e.preventDefault(); e.stopPropagation(); eat = false; } }, { capture: true });
  addEventListener('pointercancel', () => { drag = null; });
  // With motion off the canvas isn't redrawn every frame, so keep static heaps under their boxes.
  addEventListener('scroll', () => { if (!running && piles.length) requestAnimationFrame(() => frame(0)); }, { passive: true });

  /* ---------- toggle (one in the desktop nav, one in the mobile nav) ---------- */
  const btns = document.querySelectorAll('[data-fx-toggle]');
  function paint() {
    const label = `Turn seasonal effects ${on ? 'off' : 'on'}`;
    btns.forEach(b => {
      b.hidden = false; b.style.visibility = 'visible';
      b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', label); b.title = label;
    });
  }
  btns.forEach(b => b.addEventListener('click', () => { on = !on; store.set(on); stopStream(); caps(); paint(); sync(); }));

  /* ---------- wiring ---------- */
  let rt;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { resize(); caps(); }, 150); });
  document.addEventListener('visibilitychange', () => { visible = !document.hidden; sync(); });
  if (!full) io.observe(hero); // a fixed canvas is always in view
  still.addEventListener('change', () => { resize(); sync(); });
  document.documentElement.dataset.season = season.id;

  resize(); caps(); paint(); sync();
})();
