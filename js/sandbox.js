/* ═══════════════════════════════════════════
   SANDBOX — The app itself, as a copy that forgets everything
   Vertex KANBAN System

   The tour shows the real app, not pictures of it: this page once more, in a frame, with the
   demo company. The copy's localStorage and sessionStorage are objects in memory. They are put
   in place and checked before any script of the copy exists; if a browser does not allow that,
   the copy does not open. So nothing done in it can reach your boards, your session or the cloud.

   This file runs on both sides: open() belongs to the page, the rest to the copy
   (window.vertexCopy is there only in a copy).
   ═══════════════════════════════════════════ */

const Sandbox = (() => {
  const STORES = ['localStorage', 'sessionStorage'];
  const inside = !!window.vertexCopy;

  /* ═════════ THE PAGE ═════════ */
  function memoryStorage() {
    const items = new Map();
    return {
      getItem: k => items.get(String(k)) ?? null,
      setItem: (k, v) => { items.set(String(k), String(v)); },
      removeItem: k => { items.delete(String(k)); },
      clear: () => items.clear(),
      key: i => [...items.keys()][i] ?? null,
      get length() { return items.size; }
    };
  }

  /** The page without what a copy must not have: the cloud's settings and everything that is not the web app (the desktop build adds scripts). */
  function strip(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('script').forEach(s => {
      const src = s.getAttribute('src') || '';
      if (!/^js\/[a-z-]+\.js$/.test(src) || src === 'js/firebase-config.js') s.remove();
    });
    doc.querySelectorAll('link[href^="desktop/"]').forEach(l => l.remove());
    return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
  }

  const later = ms => new Promise(done => setTimeout(done, ms));

  /**
   * Opens a copy in host and resolves once the demo company is on its screen. theme: a Theme mode.
   * Rejects, and leaves nothing behind, if the copy cannot be kept apart or is taken away meanwhile.
   */
  async function open(host, { theme = 'system' } = {}) {
    const frame = document.createElement('iframe');
    frame.title = 'Vertex with the demo company';
    host.append(frame);
    try {
      const page = await fetch(location.href.split(/[?#]/)[0]);
      if (!page.ok) throw new Error('The page could not be loaded again');
      const html = strip(await page.text());
      const w = frame.contentWindow;
      if (!w) throw new Error('The copy was closed');
      const doc = frame.contentDocument;
      doc.open(); // from here on it is this window for good
      const memory = Object.fromEntries(STORES.map(name => [name, memoryStorage()]));
      STORES.forEach(name => Object.defineProperty(w, name, { value: memory[name] }));
      if (!STORES.every(name => w[name] === memory[name])) throw new Error('This browser keeps the copy on the real storage');
      w.vertexCopy = { theme };
      doc.write(html);
      doc.close();
      for (const end = Date.now() + 30000; !w.vertexCopy.ready; await later(30)) {
        if (!frame.isConnected || Date.now() > end) throw new Error('The copy did not start');
      }
      await w.vertexCopy.ready;
      if (!frame.isConnected) throw new Error('The copy was closed');
      return Object.assign(w.vertexCopy, { frame, window: w });
    } catch (e) {
      frame.remove();
      throw e;
    }
  }

  if (!inside) return { inside, open, strip };

  /* ═════════ THE COPY ═════════ */
  const $ = id => document.getElementById(id);
  const copy = window.vertexCopy;
  copy.calm = matchMedia('(prefers-reduced-motion: reduce)').matches; // then nothing glides
  Theme.set(copy.theme);
  Backend.useLocalInThisTab();
  document.documentElement.dataset.copy = ''; // css: no way to sign out

  /* What only a page of its own needs, or what would get in the way here. */
  let muted = 0;
  Backup.saveEverything = Backup.saveBoard = () => ({ ok: false, msg: 'In your own account this saves a file to your downloads.' });
  Utils.copyText = async () => false; // your clipboard keeps what you had; the message then shows the link itself
  AuthManager.createPasswordFields = async () => ({}); // nobody signs in with one, and hashing takes long
  NotificationManager.startReminderChecker = () => {};
  const { showToast, onStoreChange } = NotificationManager;
  NotificationManager.showToast = (...args) => { if (!muted) showToast(...args); };
  NotificationManager.onStoreChange = (collections, source) => {
    if (source === 'local') onStoreChange(collections, source);
    else { NotificationManager.primeSeen(); NotificationManager.updateBadge(); } // load() has put another state in place
  };
  // Pages change without a step in the browser's history: Back belongs to the page around the copy.
  Router.go = (view, param) => { Router.replace(view, param); App.renderView(); };
  Router.follow = hash => location.replace(hash);
  window.addEventListener('click', e => {
    const link = e.target.closest?.('a[href^="#"]');
    if (!link || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    Router.follow(link.getAttribute('href'));
  });

  async function until(test) {
    for (const end = Date.now() + 15000; !test(); await later(20)) if (Date.now() > end) throw new Error('The copy did not start');
  }

  copy.ready = new Promise((done, fail) => {
    document.addEventListener('DOMContentLoaded', async () => {
      try {
        await until(() => $('authView').classList.contains('active'));
        muted++;
        $('demoBtn').click();
        await until(() => $('appView').classList.contains('active') && !$('demoBtn').disabled);
        muted--;
        done();
      } catch (e) { fail(e); }
    });
  });

  /** Runs fn, and the redraw after it, without messages: what the tour does itself is not news to you. */
  function quietly(fn) {
    muted++;
    setTimeout(() => { muted--; }, 0);
    return fn();
  }

  /* ── Where the viewer is ── */
  /** Makes the copy this demo person's (first name). */
  function be(name) {
    if (AuthManager.getCurrentUser()?.name.startsWith(`${name} `) && $('appView').classList.contains('active')) return;
    const select = $('demoSwitch');
    select.value = [...select.options].find(o => o.textContent.startsWith(`${name} `)).value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const boardNamed = name => ProjectManager.getVisible().find(p => p.name === name);

  const signedOut = () => $('authView').classList.contains('active');

  /** Is this person (without who: anybody) on this page, and on this board, if it is one? Without a view any page will do. */
  function isAt({ who, view, board, out }) {
    if (out) return signedOut();
    const now = Router.parse();
    return !signedOut() && (!who || !!AuthManager.getCurrentUser()?.name.startsWith(`${who} `)) && (!view || now.view === view) && (!board || now.param === boardNamed(board)?.id);
  }

  function goTo({ who, view, board, out }) {
    // To look at only: nobody should type a password of theirs here.
    $('authView').inert = true;
    if (out) { $('loginTab').click(); $('logoutBtn').click(); return; }
    be(who);
    if (!isAt({ who, view, board })) Router.go(view, board ? boardNamed(board).id : null);
  }

  /** What lies over the page: its Escape closes that, not the tour. */
  const OVER = '.modal-overlay.active, .confirm-overlay.active, .context-menu, .popover-menu, .notif-panel.open, .filter-pop:not([hidden]), .sidebar.open';
  const covered = () => !!document.querySelector(OVER);

  function closeWindows() {
    document.activeElement?.blur(); // the app does not redraw what you are typing in
    ['handoverCancel', 'promptCancel', 'confirmCancel'].forEach(id => { if ($(id).closest('.active')) $(id).click(); });
    ModalController.closeTaskModal();
    ModalController.closeProjectModal();
    ModalController.closeDetailModal();
    ShareDialog.close();
    Palette.close(false);
    $('helpModal').classList.remove('active');
    ['notifPanel', 'sidebar'].forEach(id => $(id).classList.remove('open'));
    $('filterPop').hidden = true;
    document.querySelectorAll('.context-menu, .popover-menu').forEach(m => m.remove());
  }

  /* ── What is stored ── */
  const save = () => STORES.map(name => Array.from({ length: window[name].length }, (_, i) => window[name].key(i)).map(k => [k, window[name].getItem(k)]));

  /** Puts a saved state back, as if another tab had written it. */
  function load(saved) {
    AuthManager.logout(); // it remembers who was here, and in which company
    const keys = new Set([...save()[0], ...saved[0]].map(([k]) => k));
    STORES.forEach((name, i) => {
      window[name].clear();
      saved[i].forEach(([k, v]) => window[name].setItem(k, v));
    });
    keys.forEach(key => window.dispatchEvent(new StorageEvent('storage', { key })));
    Theme.apply();
    App.renderView(); // which board is open was stored too
  }

  /* ── One step at a time ── */
  let turn = 0; // a new step ends what the last one was still doing

  /** The promise, unless another step has begun meanwhile: then whatever waited for it ends there. */
  async function during(promise) {
    const mine = turn;
    await promise;
    if (mine !== turn) throw new DOMException('Another step has begun', 'AbortError');
  }

  /** goesOn: the step begins where the last one ended, and so its messages stay. */
  function newTurn(goesOn = false) {
    turn++;
    if (!goesOn) $('toastContainer').innerHTML = '';
  }

  /* ── Light: a ring round what a step is about, the rest a little darker ── */
  let ring = null;
  let lit = () => null;

  function follow() {
    if (!ring) return;
    const all = [].concat(lit() || []).filter(el => el?.checkVisibility()).map(el => el.getBoundingClientRect());
    const left = Math.max(Math.min(...all.map(r => r.left)) - 6, 3);
    const top = Math.max(Math.min(...all.map(r => r.top)) - 6, 3);
    const right = Math.min(Math.max(...all.map(r => r.right)) + 6, innerWidth - 3);
    const bottom = Math.min(Math.max(...all.map(r => r.bottom)) + 6, innerHeight - 3);
    const look = all.length && right > left && bottom > top ? `left:${left}px;top:${top}px;width:${right - left}px;height:${bottom - top}px` : 'display:none';
    if (ring.dataset.look !== look) { ring.dataset.look = look; ring.style.cssText = look; }
    requestAnimationFrame(follow);
  }

  /** Lights the element (or elements) find() returns, wherever it goes; null puts the light out. */
  function light(find) {
    lit = find || (() => null);
    if (!find) { ring?.remove(); ring = null; return; }
    // Once it is drawn, and again when a window of the app has given its first field the focus.
    [0, 320].forEach(ms => setTimeout(() => { if (lit === find) [].concat(lit() || []).forEach(el => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })); }, ms));
    if (ring) return;
    ring = Object.assign(document.createElement('div'), { className: 'copy-light' });
    document.body.append(ring);
    follow();
  }

  Object.assign(copy, { covered, save, load });
  return { inside, copy, quietly, boardNamed, isAt, goTo, closeWindows, newTurn, during, light };
})();
