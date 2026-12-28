/* ═══════════════════════════════════════════
   DESKTOP BRIDGE — the app window's side of the Windows app
   Vertex KANBAN System

   Loaded only by the desktop build (desktop/build-web.mjs), after app.js.
   • Publishes the widget feed whenever the person's data changes.
   • Runs what the widget asks: tick a time block or a Top 3 item, add a task, open a task, open the app.
   • Adds a "desktop widget" button next to the notification bell, and the W shortcut.
   • Turns incoming notifications into Windows notifications while the
     window is hidden or in the background.
   ═══════════════════════════════════════════ */

(() => {
  const tauri = window.__TAURI__;
  if (!tauri || !tauri.core || !tauri.event) return;
  const { invoke } = tauri.core;
  const { listen } = tauri.event;

  const OPEN_KEY = 'vertex_widget_open';
  // Toasts about other people's actions or deadlines; local feedback stays in the app.
  const SYSTEM_TYPES = new Set(['reminder', 'assigned', 'submitted', 'approved', 'revision', 'comment', 'request', 'invite', 'member', 'role']);

  document.documentElement.dataset.desktop = 'true';

  /* ── Feed ── */
  let lastFeed = '';
  let pending = null;

  /** reply: the answer to a quick add; it travels with the feed, once. */
  function publish(force = false, reply = null) {
    clearTimeout(pending);
    pending = null;
    let feed;
    try {
      feed = JSON.stringify(WidgetFeed.build());
    } catch (e) {
      console.error('Widget feed could not be built', e);
      return;
    }
    if (!force && feed === lastFeed) return;
    lastFeed = feed;
    if (reply) feed = JSON.stringify({ ...JSON.parse(feed), reply });
    invoke('widget_publish', { feed }).catch(err => { lastFeed = ''; console.error('widget_publish', err); });
  }
  const schedule = () => { if (!pending) pending = setTimeout(() => publish(), 200); };

  DataStore.subscribe(schedule);
  // Sign-in / sign-out, midnight and "overdue" do not change the store: check regularly.
  setInterval(() => publish(), 30000);

  /* ── Widget → app ── */
  listen('widget://action', ({ payload: action }) => {
    if (!action) return;
    if (action.kind === 'quick-add') { publish(true, WidgetFeed.quickAdd(action)); return; }
    if (!AuthManager.getCurrentUser()) return;
    if (action.kind === 'toggle-block') {
      const r = PersonalPlanner.setBlockDone(action.date, action.blockId, action.done);
      if (!r.ok) publish(true); // put the widget back in step
    }
    if (action.kind === 'toggle-focus') {
      const r = PersonalPlanner.setFocusDone(action.date, action.slot, action.title, action.done);
      if (!r.ok) publish(true);
    }
    if (action.kind === 'open-task') App.openTask(action.taskId);
  });

  /* ── Widget button ── */
  function syncButton(open) {
    const btn = document.getElementById('widgetBtn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', open ? 'true' : 'false');
    btn.title = `${open ? 'Hide the desktop widget' : 'Show today and tomorrow on your desktop'} (W)`;
  }

  const toggle = () => invoke('widget_toggle', {}).then(syncButton).catch(console.error);

  function addButton() {
    const bell = document.getElementById('notifBtn');
    if (!bell || document.getElementById('widgetBtn')) return;
    const btn = document.createElement('button');
    btn.id = 'widgetBtn';
    btn.type = 'button';
    btn.className = 'btn-icon btn-ghost widget-btn';
    btn.setAttribute('aria-label', 'Desktop widget');
    btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M14 8h4v4h-4z"/></svg>';
    btn.addEventListener('click', toggle);
    bell.before(btn);
    syncButton(localStorage.getItem(OPEN_KEY) === '1');
  }

  listen('widget://visible', ({ payload: open }) => {
    localStorage.setItem(OPEN_KEY, open ? '1' : '0');
    syncButton(open);
  });

  /* ── Windows notifications ── */
  const notification = tauri.notification;
  let allowed = null;
  async function mayNotify() {
    if (allowed === null) {
      allowed = await notification.isPermissionGranted();
      if (!allowed) allowed = (await notification.requestPermission()) === 'granted';
    }
    return allowed;
  }
  if (notification) {
    NotificationManager.onToast(async ({ type, title, message }) => {
      if (!SYSTEM_TYPES.has(type)) return;
      if (document.visibilityState === 'visible' && document.hasFocus()) return; // the toast is enough
      try {
        if (await mayNotify()) notification.sendNotification({ title, body: message });
      } catch (e) {
        console.error('notification', e);
      }
    });
  }

  /* ── Start ── */
  function start() {
    addButton();
    Palette.add({ key: 'W', icon: '🗔', label: 'Show or hide the desktop widget', words: 'today tomorrow desktop', run: toggle });
    publish(true);
    // Reopen the widget if it was open when Vertex last ran (also after "Start with Windows").
    if (localStorage.getItem(OPEN_KEY) === '1') invoke('widget_toggle', { open: true }).catch(console.error);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
