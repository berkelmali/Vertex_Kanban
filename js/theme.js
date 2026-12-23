/* ═══════════════════════════════════════════
   THEME — Light, dark or whatever the system uses
   Vertex KANBAN System

   Loaded in <head>, before the stylesheet, so the page never
   flashes the wrong theme. The choice is kept on this device.
   ═══════════════════════════════════════════ */

const Theme = (() => {
  const KEY = 'vertex_pref_theme';
  const MODES = ['system', 'light', 'dark'];
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

  function get() {
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch { /* storage blocked */ }
    return MODES.includes(saved) ? saved : 'system';
  }

  /** The theme on screen: 'light' or 'dark'. */
  function resolved() {
    const mode = get();
    if (mode !== 'system') return mode;
    return media && media.matches ? 'dark' : 'light';
  }

  function apply() {
    const root = document.documentElement;
    if (!root || root.dataset.theme === resolved()) return;
    // Every colour changes in the same frame instead of each element fading at its own pace.
    root.classList.add('theme-switching');
    root.dataset.theme = resolved();
    if (document.body) getComputedStyle(document.body).color;
    setTimeout(() => root.classList.remove('theme-switching'), 60);
  }

  function set(mode) {
    if (!MODES.includes(mode)) return { ok: false, msg: 'Unknown theme' };
    try { localStorage.setItem(KEY, mode); } catch { /* storage blocked: applies to nothing but this call */ }
    apply();
    return { ok: true };
  }

  function toggle() { return set(resolved() === 'dark' ? 'light' : 'dark'); }

  apply();
  if (media && media.addEventListener) media.addEventListener('change', apply);
  window.addEventListener('storage', e => { if (e.key === KEY) apply(); });

  return { MODES, get, set, toggle, resolved, apply };
})();
