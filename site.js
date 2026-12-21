(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  const small = matchMedia('(max-width: 767px)');
  const NS = 'http://www.w3.org/2000/svg';
  const G = 2.39996;
  const near = z => 1 - (z + 1) / 2;
  const ease = p => 1 - (1 - Math.min(1, Math.max(0, p))) ** 4;
  const put = (el, a) => { for (const k in a) el.setAttribute(k, a[k]); };
  const make = (parent, tag, n, a) => Array.from({ length: n }, () => {
    const el = document.createElementNS(NS, tag); put(el, a); parent.appendChild(el); return el;
  });
  const shell = (n, k, off) => Array.from({ length: n }, (_, i) => {
    const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y) * k;
    return [Math.cos(i * G + off) * r, y * k, Math.sin(i * G + off) * r];
  });
  const desk = document.getElementById('desk'), mob = document.querySelector('.m');

  // Neural sculpture: assembles on load, turns with the pointer, signals run along its links
  const sculpture = (figure, o) => {
    const svg = figure.querySelector('svg'), root = svg;
    const pts = [...shell(o.outer, 1, 0), ...shell(o.inner, 0.45, 1)];
    const hot = pts.map((_, i) => i >= o.outer || i % o.every === 0);
    const edges = [], seen = new Set();
    pts.forEach((p, i) => {
      pts.map((q, j) => [j, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2]).filter(a => a[0] !== i)
        .sort((a, b) => a[1] - b[1]).slice(0, i >= o.outer ? 3 : 2)
        .forEach(([j]) => { const k = Math.min(i, j) + '-' + Math.max(i, j); if (!seen.has(k)) { seen.add(k); edges.push([i, j]); } });
    });
    const links = pts.map((_, i) => edges.flatMap((e, k) => e.includes(i) ? [k] : []));
    const L = make(root, 'line', edges.length, { stroke: '#C2410C', 'stroke-width': 1 });
    const H = make(root, 'circle', pts.length, { fill: '#C2410C' });
    const N = make(root, 'circle', pts.length, {});
    N.forEach((el, i) => put(el, { fill: hot[i] ? '#C2410C' : 'currentColor' }));
    const S = make(root, 'circle', reduce.matches ? 0 : o.signals, { fill: '#C2410C', r: 3.4 });
    const sig = S.map((_, i) => ({ node: (i * 7) % pts.length, edge: -1, p: 0, v: 0.012 + (i % 4) * 0.004 }));
    const glow = pts.map(() => 0);
    const me = { tx: 0.25, ty: 0.6, px: -1e4, py: -1e4 };
    let rx = 0.25, ry = 0.6, base = 0, raf = 0, visible = true, t0 = 0;
    const draw = age => {
      const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
      const P = pts.map(([x, y, z], i) => {
        const k = ease((age - i * 9) / 1100), far = 1 + (1 - k) * 1.6;
        const x1 = x * cy + z * sy, z1 = -x * sy + z * cy, y1 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
        const f = 3 / (3 + z2) * far;
        return { x: 260 + x1 * o.radius * f, y: 260 + y1 * o.radius * f, z: z2, f: 3 / (3 + z2), k };
      });
      P.forEach((p, i) => {
        const d = Math.hypot(p.x - me.px, p.y - me.py), want = Math.max(0, 1 - d / 90);
        glow[i] = Math.max(glow[i] * 0.94, want);
        const at = { cx: p.x.toFixed(1), cy: p.y.toFixed(1) };
        put(N[i], { ...at, r: ((hot[i] ? 4.2 : 2.4) * p.f * (1 + glow[i] * 0.9)).toFixed(2), 'fill-opacity': (Math.min(1, 0.3 + 0.7 * near(p.z) + glow[i]) * p.k).toFixed(2) });
        put(H[i], { ...at, r: ((hot[i] ? 13 : 6) * p.f * (1 + glow[i] * 0.8)).toFixed(1), 'fill-opacity': ((hot[i] ? 0.14 : 0) * p.k + glow[i] * 0.22).toFixed(2) });
      });
      edges.forEach(([i, j], k) => {
        const a = P[i], b = P[j];
        put(L[k], { x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1), 'stroke-opacity': ((0.06 + 0.4 * near((a.z + b.z) / 2) + (glow[i] + glow[j]) * 0.3) * Math.min(a.k, b.k) ** 3).toFixed(2) });
      });
      sig.forEach((s, i) => {
        if (age < 1500) return put(S[i], { 'fill-opacity': 0 });
        if (s.edge < 0) { const c = links[s.node]; s.edge = c[Math.floor(Math.random() * c.length)]; s.p = 0; }
        s.p += s.v;
        const e = edges[s.edge], to = e[0] === s.node ? e[1] : e[0], a = P[s.node], b = P[to], q = Math.min(1, s.p);
        put(S[i], { cx: (a.x + (b.x - a.x) * q).toFixed(1), cy: (a.y + (b.y - a.y) * q).toFixed(1), 'fill-opacity': (0.35 + 0.65 * near(a.z)).toFixed(2) });
        if (s.p >= 1) { glow[to] = Math.max(glow[to], 0.8); s.node = to; s.edge = -1; }
      });
    };
    const tick = t => {
      if (!t0) t0 = t;
      base += 0.004; rx += (me.tx - rx) * 0.06; ry += (me.ty + base - ry) * 0.06;
      draw(t - t0); raf = requestAnimationFrame(tick);
    };
    const sync = () => {
      const run = visible && !reduce.matches && o.shown();
      if (run && !raf) raf = requestAnimationFrame(tick);
      if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
      if (reduce.matches) draw(1e6);
    };
    new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; sync(); }).observe(figure);
    reduce.addEventListener('change', sync); small.addEventListener('change', sync); sync();
    me.svg = svg; return me;
  };
  const big = sculpture(desk.querySelector('figure'), { outer: 60, inner: 14, every: 9, radius: 240, signals: 14, shown: () => !small.matches });
  sculpture(mob.querySelector('figure'), { outer: 48, inner: 8, every: 6, radius: 262, signals: 9, shown: () => small.matches });

  // Opening: disc opens, portrait rises, name and copy settle in
  const intro = (figure, copy) => {
    const out = 'cubic-bezier(.16,1,.3,1)', go = (el, k, duration, delay) => el.animate(k, { duration, delay, easing: out, fill: 'backwards' });
    go(figure.querySelector('div'), [{ clipPath: 'circle(0%)' }, { clipPath: 'circle(50%)' }], 1000, 100);
    figure.querySelectorAll('img').forEach(i => go(i, [{ opacity: 0, translate: '0 70px' }, { opacity: 1, translate: '0 0' }], 1100, 350));
    copy.forEach((el, i) => go(el, el.tagName === 'H1'
      ? [{ clipPath: 'inset(0 -5% 100% -5%)', translate: '0 70%', letterSpacing: '0.04em' }, { clipPath: 'inset(-10% -5% -20% -5%)', translate: '0 0' }]
      : [{ opacity: 0, translate: '0 24px' }, { opacity: 1, translate: '0 0' }], el.tagName === 'H1' ? 1200 : 900, 150 + i * 90));
  };
  if (!reduce.matches) {
    if (small.matches) intro(mob.querySelector('figure'), [...document.querySelectorAll('#m-top > :not(figure)')]);
    else intro(desk.querySelector('figure'), [...desk.querySelector('h1').parentElement.children]);
  }

  // Pointer: sculpture turns, portrait shifts slightly, cursor ring trails the dot
  const ring = document.getElementById('ring'), dot = document.getElementById('dot');
  const faces = desk.querySelectorAll('figure img');
  let mx = 0, my = 0, qx = 0, qy = 0, shift = 0, size = 34, inside = false, chase = 0;
  const follow = () => {
    qx += (mx - qx) * 0.18; qy += (my - qy) * 0.18;
    const goal = (mx / innerWidth - 0.5) * 14; shift += (goal - shift) * 0.06;
    faces.forEach(f => { f.style.translate = shift.toFixed(2) + 'px 0'; });
    ring.style.transform = `translate(${qx - size / 2}px,${qy - size / 2}px)`;
    const moving = Math.abs(mx - qx) + Math.abs(my - qy) + Math.abs(goal - shift) > 0.1;
    chase = moving ? requestAnimationFrame(follow) : 0;
  };
  const hide = () => { inside = false; ring.style.display = dot.style.display = 'none'; big.px = big.py = -1e4; };
  desk.addEventListener('mousemove', e => {
    const on = fine.matches && !reduce.matches;
    desk.classList.toggle('cur', on);
    if (!on) return hide();
    const r = desk.getBoundingClientRect(), v = big.svg.getBoundingClientRect();
    big.tx = 0.25 + ((Math.min(e.clientY - r.top, 900) - 500) / 800) * 0.6;
    big.ty = 0.6 + ((e.clientX - r.left) / r.width - 0.5) * 1.6;
    big.px = (e.clientX - v.left) / v.width * 520; big.py = (e.clientY - v.top) / v.height * 520;
    mx = e.clientX; my = e.clientY;
    if (!inside) { qx = mx; qy = my; inside = true; }
    size = e.target.closest('a,button,input,textarea') ? 56 : 34;
    ring.style.display = dot.style.display = 'block';
    ring.style.width = ring.style.height = size + 'px';
    ring.style.background = size === 56 ? '#C2410C1f' : 'transparent';
    dot.style.transform = `translate(${mx - 3}px,${my - 3}px)`;
    if (!chase) chase = requestAnimationFrame(follow);
  });
  desk.addEventListener('mouseleave', hide);

  // Sculpture fades back as the page scrolls on
  addEventListener('scroll', () => {
    if (!reduce.matches) big.svg.style.opacity = 0.6 - 0.45 * Math.min(1, scrollY / 600);
  }, { passive: true });

  // Mobile menu
  const burger = document.getElementById('m-burger'), menu = document.getElementById('m-menu');
  const setMenu = open => { menu.hidden = !open; if (open && !reduce.matches) menu.animate([{ opacity: 0, translate: '0 -12px' }, { opacity: 1, translate: '0 0' }], { duration: 350, easing: 'cubic-bezier(.16,1,.3,1)' }); burger.setAttribute('aria-expanded', open); burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); };
  burger.addEventListener('click', () => setMenu(menu.hidden));
  menu.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); burger.focus(); } });

  // Links such as index.html#work land on the mobile section on phones
  const toHash = () => {
    if (small.matches && location.hash) document.getElementById('m-' + location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
  };
  if (document.readyState === 'complete') toHash(); else addEventListener('load', () => setTimeout(toHash));

  // Contact form sends from the page through Web3Forms, which emails the message on.
  // The access key is public by design: it only allows sending to the inbox it was made for
  const INBOX = 'vishal632005@gmail.com', KEY = '820a17c0-5c81-4f8a-9689-9f4e3d220f3e';
  document.querySelectorAll('[data-contact]').forEach(f => {
    const btn = f.querySelector('button[type="submit"]'), label = btn.textContent;
    const note = document.createElement('p');
    note.setAttribute('role', 'status');
    note.style.cssText = 'margin:0;font-size:14px;line-height:1.5;color:var(--ink-3)';
    note.hidden = true; f.append(note);
    const trap = document.createElement('input'); // hidden field that only bots fill in
    Object.assign(trap, { type: 'text', name: 'website2', tabIndex: -1, autocomplete: 'off' });
    trap.style.display = 'none'; trap.setAttribute('aria-hidden', 'true'); f.append(trap);
    const say = (...parts) => { note.replaceChildren(...parts); note.hidden = !parts.length; };
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (btn.disabled) return;
      const data = new FormData(f), v = Object.fromEntries(data);
      if (v.website2) return;
      data.delete('website2');
      btn.disabled = true; btn.textContent = 'Sending…'; say();
      data.set('access_key', KEY);
      data.set('subject', 'Portfolio message' + (v.name ? ' from ' + v.name : ''));
      data.set('from_name', 'Portfolio website');
      const slow = setTimeout(() => say('Still sending. This can take up to 30 seconds.'), 6000);
      try {
        const res = await fetch('https://api.web3forms.com/submit', {
          method: 'POST',
          headers: { Accept: 'application/json' },
          body: data, // plain form data needs no separate permission request
          signal: AbortSignal.timeout(30000)
        });
        const out = await res.json();
        if (!res.ok || String(out.success) !== 'true') throw new Error(out.message || res.status);
        f.reset(); say('Message sent. Thanks, I’ll get back to you.');
      } catch (err) {
        console.warn('Contact form:', err.message);
        const mail = document.createElement('a');
        mail.href = `mailto:${INBOX}?subject=${encodeURIComponent('Portfolio message')}&body=${encodeURIComponent(v.message)}`;
        mail.textContent = 'Email me instead';
        say(err.name === 'TimeoutError'
          ? 'This is taking too long, so it may not have sent. Your message is still here. '
          : 'That didn’t send. Your message is still here. ', mail, '.');
      } finally { clearTimeout(slow); btn.disabled = false; btn.textContent = label; }
    });
  });
})();
