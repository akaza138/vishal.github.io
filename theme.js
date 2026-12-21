// Light/dark theme. The <head> snippet sets data-theme before first paint;
// this wires the toggle buttons and follows the system setting until the visitor picks one.
(() => {
  const root = document.documentElement, KEY = 'theme';
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const saved = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const btns = document.querySelectorAll('[data-theme-toggle]');
  const label = () => {
    const dark = root.dataset.theme === 'dark', text = `Switch to ${dark ? 'light' : 'dark'} theme`;
    btns.forEach(b => { b.setAttribute('aria-pressed', dark); b.setAttribute('aria-label', text); b.title = text; });
  };
  const set = (t, animate) => {
    if (root.dataset.theme === t) return;
    if (animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.classList.add('theme-swap'); clearTimeout(set.t); set.t = setTimeout(() => root.classList.remove('theme-swap'), 400);
    }
    root.dataset.theme = t; label();
    dispatchEvent(new CustomEvent('themechange', { detail: t }));
  };
  btns.forEach(b => b.addEventListener('click', () => {
    const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, t); } catch (e) {}
    set(t, true);
  }));
  mq.addEventListener('change', e => { if (!saved()) set(e.matches ? 'dark' : 'light', true); });
  label();
})();
