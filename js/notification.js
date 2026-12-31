/* ═══════════════════════════════════════════
   NOTIFICATION MANAGER — Per-user feed, Toasts, Reminders
   Vertex KANBAN System

   Every notification has a recipientId and is stored as plain
   fields (never pre-built HTML), so text written by one user is
   always escaped when shown to another.
   ═══════════════════════════════════════════ */

const NotificationManager = (() => {
  const MAX_PER_USER = 100;
  const ICONS = {
    assigned: '📌', submitted: '📤', approved: '✅', revision: '🔁', completed: '🏁', moved: '↗', updated: '✎',
    deleted: '✕', comment: '💬', request: '✋', reminder: '⏰', member: '👥', role: '🛡', created: '✚', info: 'ℹ', invite: '📨',
    planned: '☀', unplanned: '☀', undone: '↩'
  };
  const TITLES = {
    assigned: 'New Task Assigned', submitted: 'Waiting for Your Review', approved: 'Task Approved', revision: 'Revision Requested',
    completed: 'Task Completed', moved: 'Task Moved', updated: 'Task Updated', deleted: 'Task Deleted', comment: 'New Comment',
    request: 'Change Requested', reminder: 'Reminder', member: 'Team Update', role: 'Role Update', created: 'Task Created', info: 'Info',
    invite: 'New Invitation', planned: 'Added to Your Plan', unplanned: 'Removed from Your Plan', undone: 'Undone'
  };
  const seen = new Set();
  let reminderInterval = null;

  const me = () => AuthManager.getCurrentUser();

  /* ── Store ── */
  function mine() {
    const u = me();
    if (!u) return [];
    return DataStore.find('notifications', n => n.recipientId === u.userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Sends a notification to each recipient except the current user.
   * payload: { type, text, taskId?, projectId?, orgId?, taskTitle?, detail? }
   */
  /* Notifications have a fixed, bounded shape (the cloud rules check it too). */
  const clip = (value, max) => String(value || '').slice(0, max);
  const safeLink = link => (/^#\/[A-Za-z0-9/_-]*$/.test(link || '') ? link : '');

  function notify(recipientIds, payload) {
    const actor = me();
    // The name shown to recipients is the actor's profile name (rules compare the two).
    const actorName = (AuthManager.getProfile() || {}).name || (actor ? actor.name : 'Vertex');
    const recipients = [...new Set((recipientIds || []).filter(Boolean))].filter(r => !actor || r !== actor.userId);
    recipients.forEach(recipientId => {
      const n = DataStore.insert('notifications', {
        recipientId,
        actorId: actor ? actor.userId : null,
        actorName: actor ? actorName : 'Vertex',
        type: payload.type || 'info',
        text: clip(payload.text, 300),
        taskTitle: clip(payload.taskTitle, 200),
        detail: clip(payload.detail, 500),
        taskId: payload.taskId || '',
        projectId: payload.projectId || '',
        orgId: payload.orgId || '',
        link: safeLink(payload.link),
        read: false,
        createdAt: new Date().toISOString()
      });
      seen.add(n.id);
      prune(recipientId);
    });
  }

  function prune(recipientId) {
    const list = DataStore.find('notifications', n => n.recipientId === recipientId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    if (list.length <= MAX_PER_USER) return;
    const drop = new Set(list.slice(MAX_PER_USER).map(n => n.id));
    DataStore.removeWhere('notifications', n => drop.has(n.id));
  }

  /** A notification addressed to the current user (reminders). */
  function notifySelf(payload) {
    const u = me();
    if (!u) return;
    const n = DataStore.insert('notifications', {
      ...(payload.id ? { id: payload.id } : {}), recipientId: u.userId, actorId: null, actorName: 'Vertex', type: payload.type || 'info',
      text: clip(payload.text, 300), taskTitle: clip(payload.taskTitle, 200), detail: clip(payload.detail, 500),
      taskId: payload.taskId || '', projectId: payload.projectId || '', orgId: payload.orgId || '',
      read: false, createdAt: new Date().toISOString()
    });
    seen.add(n.id);
    prune(u.userId);
  }

  function describe(n) {
    const actor = n.actorId ? `<strong>${Utils.esc(n.actorName)}</strong> ` : '';
    const task = n.taskTitle ? ` "<strong>${Utils.esc(n.taskTitle)}</strong>"` : '';
    const detail = n.detail ? `<div class="notif-detail">${Utils.esc(n.detail)}</div>` : '';
    return `${actor}${Utils.esc(n.text)}${task}${detail}`;
  }

  function plain(n) {
    return `${n.actorId ? n.actorName + ' ' : ''}${n.text}${n.taskTitle ? ` "${n.taskTitle}"` : ''}`;
  }

  /** Remembers what this tab has already shown, so only new arrivals pop up. */
  function primeSeen() {
    seen.clear();
    mine().forEach(n => seen.add(n.id));
  }

  /** Called on every store change; pops a toast for notifications that arrived from another tab/device. */
  function onStoreChange(collections, source) {
    if (!collections.has('notifications')) return;
    if (source === 'external') {
      const fresh = mine().filter(n => !n.read && !seen.has(n.id));
      fresh.forEach(n => seen.add(n.id));
      // Quiet hours hold back what other people send; your own notes (no actor) always show.
      const user = AuthManager.getCurrentUser();
      fresh.slice(0, 3).reverse().forEach(n => {
        if (n.type === 'reminder' && !n.actorId) return; // every device shows its own (see deliverAlerts)
        const fromOthers = !!n.actorId && n.actorId !== user?.userId;
        if (fromOthers && QuietHours.hold(n.type, new Date(), n.id)) return;
        toast(n.type, plain(n), n.taskId, n.detail, n.link);
      });
    }
    updateBadge();
    // Local changes are mostly "mark as read"; keep the unread highlight visible until the panel reopens.
    if (source === 'external' && document.getElementById('notifPanel')?.classList.contains('open')) renderPanel();
  }

  function markAllRead() {
    mine().filter(n => !n.read).forEach(n => DataStore.update('notifications', n.id, { read: true }));
  }

  function clearAll() {
    const u = me();
    if (u) DataStore.removeWhere('notifications', n => n.recipientId === u.userId);
    clearActivity();
    renderPanel();
  }

  /* ── Your recent activity ──
     Confirmations of what you did yourself (task moved, created, planned…).
     Kept only on this device, per person, never sent anywhere and not counted
     in the unread badge. Errors and hints are not activity. */
  const ACTIVITY_TYPES = new Set(['created', 'updated', 'moved', 'deleted', 'completed', 'approved', 'member', 'invite', 'planned', 'unplanned', 'undone']);
  const ACTIVITY_MAX = 30;
  const activityKey = () => { const u = me(); return u ? `vertex_activity:${u.userId}` : null; };

  function myActivity() {
    const key = activityKey();
    if (!key) return [];
    try {
      const list = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter(a => a && typeof a.text === 'string' && typeof a.at === 'string') : [];
    } catch {
      return [];
    }
  }

  function recordActivity(type, text) {
    const key = activityKey();
    if (!key || !ACTIVITY_TYPES.has(type) || !text) return;
    const entry = { id: Utils.uid(), type, text: String(text).slice(0, 300), at: new Date().toISOString() };
    try {
      localStorage.setItem(key, JSON.stringify([entry, ...myActivity()].slice(0, ACTIVITY_MAX)));
    } catch { /* storage full or blocked: activity is a convenience */ }
    if (document.getElementById('notifPanel')?.classList.contains('open')) renderPanel();
  }

  function clearActivity() {
    const key = activityKey();
    if (key) localStorage.removeItem(key);
  }

  function getUnreadCount() { return mine().filter(n => !n.read).length; }

  function updateBadge() {
    const badge = document.getElementById('notifBadge');
    if (!badge) return;
    const count = getUnreadCount();
    badge.textContent = count > 99 ? '99+' : count;
    badge.style.display = count > 0 ? 'flex' : 'none';
  }

  function renderPanel() {
    const list = document.getElementById('notifList');
    if (!list) return;
    const all = mine();
    const activity = myActivity();
    if (!all.length && !activity.length) {
      list.innerHTML = `<div class="notif-empty">No notifications yet
        <small>You'll see here when someone assigns, moves, reviews or comments on your tasks, and what you did yourself recently.</small></div>`;
      return;
    }
    const fromOthers = all.length
      ? all.map(n => `
      <div class="notif-item ${n.read ? '' : 'unread'}" ${n.taskId ? `data-task-id="${Utils.esc(n.taskId)}"` : n.link ? `data-link="${Utils.esc(n.link)}"` : ''}>
        <div class="notif-icon ${Utils.esc(n.type)}">${ICONS[n.type] || 'ℹ'}</div>
        <div style="min-width:0">
          <div class="notif-text">${describe(n)}</div>
          <div class="notif-time">${Utils.timeAgo(n.createdAt)}</div>
        </div>
      </div>`).join('')
      : '<div class="notif-none">Nothing from others yet.</div>';
    const mineHtml = activity.length ? `
      <div class="notif-section" title="Kept on this device only">Your recent activity</div>
      ${activity.map(a => `
      <div class="notif-item own">
        <div class="notif-icon ${Utils.esc(a.type)}">${ICONS[a.type] || 'ℹ'}</div>
        <div style="min-width:0">
          <div class="notif-text">${Utils.esc(a.text)}</div>
          <div class="notif-time">${Utils.timeAgo(a.at)}</div>
        </div>
      </div>`).join('')}` : '';
    list.innerHTML = fromOthers + mineHtml;

    list.querySelectorAll('.notif-item[data-task-id], .notif-item[data-link]').forEach(item => {
      item.addEventListener('click', () => {
        document.getElementById('notifPanel').classList.remove('open');
        if (item.dataset.taskId) App.openTask(item.dataset.taskId);
        else if (/^#\//.test(item.dataset.link)) Router.follow(item.dataset.link);
      });
    });
  }

  /* ── Toast ── */
  /* ── Toasts ──
     action: { label, run, expired } adds a button (e.g. Undo); expired runs when the toast
     goes away without the button having been used. The newest action toast also answers Ctrl+Z / Cmd+Z while no text field has focus. */
  let pendingAction = null; // { run, dismiss }
  let undoKeyBound = false;

  function isEditable(el) {
    return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
  }

  function bindUndoKey() {
    if (undoKeyBound) return;
    undoKeyBound = true;
    document.addEventListener('keydown', e => {
      if (!pendingAction || e.key.toLowerCase() !== 'z' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      if (isEditable(document.activeElement)) return; // the field's own undo
      e.preventDefault();
      pendingAction.trigger();
    });
  }

  /* Listeners see every toast (the desktop app turns some into system notifications). */
  const toastListeners = new Set();
  function onToast(fn) { toastListeners.add(fn); return () => toastListeners.delete(fn); }

  /** A confirmation of something you did: shown, and kept in "Your recent activity". */
  function showToast(type, message, taskId, detail, link, action) {
    recordActivity(type, message);
    toast(type, message, taskId, detail, link, action);
  }

  function toast(type, message, taskId, detail, link, action) {
    toastListeners.forEach(fn => { try { fn({ type, title: TITLES[type] || 'Notification', message, taskId, detail }); } catch (e) { console.error(e); } });
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast${action ? ' has-action' : ''}`;
    toast.setAttribute('role', 'status');
    const clickable = taskId || (link && /^#\//.test(link));
    if (clickable) toast.style.cursor = 'pointer';
    toast.innerHTML = `
      <span class="toast-icon">${ICONS[type] || 'ℹ'}</span>
      <div class="toast-content">
        <div class="toast-title">${TITLES[type] || 'Notification'}</div>
        <div class="toast-msg">${Utils.esc(message)}</div>
        ${detail ? `<div class="toast-detail">${Utils.esc(detail)}</div>` : ''}
        ${clickable ? '<div class="toast-link">Click to view →</div>' : ''}
      </div>
      ${action ? `<button type="button" class="toast-action" title="${Utils.esc(action.label)} (Ctrl+Z)">${Utils.esc(action.label)}</button>` : ''}`;
    let timer = null;
    let answered = false;
    toast.gone = () => { if (!answered && action?.expired) { answered = true; action.expired(); } };
    const dismiss = () => {
      clearTimeout(timer);
      toast.gone();
      if (pendingAction && pendingAction.toast === toast) pendingAction = null;
      toast.classList.add('removing');
      setTimeout(() => toast.remove(), 300);
    };
    const duration = action ? 8000 : clickable ? 8000 : 4000;
    const arm = () => { clearTimeout(timer); timer = setTimeout(dismiss, duration); };
    if (clickable) toast.addEventListener('click', () => { if (taskId) App.openTask(taskId); else Router.follow(link); dismiss(); });
    if (action) {
      const trigger = () => {
        if (answered) return;
        answered = true;
        dismiss();
        const r = action.run();
        if (r && r.msg) showToast(r.ok ? 'undone' : 'info', r.msg);
      };
      toast.querySelector('.toast-action').addEventListener('click', e => { e.stopPropagation(); trigger(); });
      // Reading or reaching for the button keeps the toast up.
      toast.addEventListener('mouseenter', () => clearTimeout(timer));
      toast.addEventListener('mouseleave', arm);
      toast.addEventListener('focusin', () => clearTimeout(timer));
      pendingAction = { toast, trigger };
      bindUndoKey();
    }
    container.appendChild(toast);
    while (container.children.length > 4) {
      const oldest = container.firstElementChild;
      if (pendingAction && pendingAction.toast === oldest) pendingAction = null;
      oldest.remove();
      oldest.gone?.();
    }
    arm();
  }

  /** A toast with an Undo button; undo() returns { ok, msg }. expired() runs when the chance to undo is over. */
  function showUndo(type, message, undo, expired) {
    showToast(type, message, null, null, null, { label: 'Undo', run: undo, expired });
  }

  /* ── Reminders and overdue tasks (tasks you own or are assigned to) ──
     One check for both. Each alert is shown once per browser, by a tab you can see: tabs
     share a list of what was shown, and a tab in the background leaves alerts for later.
     A reminder at its time gets its own toast. Everything late (reminders whose time passed
     while Vertex was closed, and overdue tasks) comes together in one. */
  const MISSED_HOURS = 24;
  const SHOWN_KEEP = 3 * 86400000;
  const shownHere = new Set(); // in case localStorage is blocked
  let returnBound = false;

  function startReminderChecker() {
    stopReminderChecker();
    reminderInterval = setInterval(checkReminders, 30000);
    if (!returnBound) {
      returnBound = true;
      document.addEventListener('visibilitychange', () => { if (reminderInterval && !document.hidden) checkReminders(); });
    }
    checkReminders();
  }

  function stopReminderChecker() {
    if (reminderInterval) clearInterval(reminderInterval);
    reminderInterval = null;
  }

  function checkReminders() {
    TaskManager.settleDeletes();
    ProjectManager.settleDeletes();
    // In the cloud, only you can delete what others sent you.
    const u = me();
    if (u) prune(u.userId);
    // Nobody sees a toast in a background tab. The Windows app turns them into system notifications.
    if (document.hidden && document.documentElement.dataset.desktop !== 'true') return;
    const deliver = () => {
      if (!document.hidden) QuietHours.checkSummary(); // Windows does not show this one, so it waits for the window
      deliverAlerts();
    };
    if (navigator.locks) navigator.locks.request('vertex-alerts', deliver).catch(deliver);
    else deliver();
  }

  /** Marks alerts as shown in this browser; returns those that no tab had shown before. Overdue tasks held back by quiet hours are not marked: they come when it ends. */
  function claim(userId, alerts) {
    const store = `vertex_alerts:${userId}`;
    let shown = {};
    try { shown = JSON.parse(localStorage.getItem(store)) || {}; } catch { /* start a new list */ }
    const fresh = alerts.filter(a => !Object.hasOwn(shown, a.key) && !shownHere.has(`${userId}|${a.key}`))
      .filter(a => a.kind !== 'overdue' || !QuietHours.hold('overdue', new Date(), `overdue:${a.task.id}`));
    if (!fresh.length) return fresh;
    const now = Date.now();
    const next = Object.fromEntries(Object.entries(shown).filter(([, at]) => now - at < SHOWN_KEEP));
    fresh.forEach(a => { next[a.key] = now; shownHere.add(`${userId}|${a.key}`); });
    try { localStorage.setItem(store, JSON.stringify(next)); } catch { /* shownHere still covers this tab */ }
    return fresh;
  }

  /** Alerts due now for the signed-in person: { kind: reminder | missed | overdue, key, task }. */
  function dueAlerts(userId, now = Date.now()) {
    const list = [];
    TaskManager.getAll()
      .filter(t => t.status !== 'done' && (t.scope === 'personal' ? PermissionGuard.ownsPersonalTask(t, userId) : (t.assigneeIds || []).includes(userId) && PermissionGuard.canViewTask(t)))
      .forEach(task => {
        if (TaskManager.isOverdue(task)) list.push({ kind: 'overdue', key: `overdue:${Utils.dayStr()}:${task.id}`, task });
        const at = task.reminder ? new Date(task.reminder).getTime() : NaN;
        const late = (now - at) / 60000;
        if (!(late >= -1 && late <= MISSED_HOURS * 60)) return;
        // Same id on all your devices, so the panel lists a reminder once.
        const id = `rem_${userId}_${task.id}_${at}`;
        const missed = late > 1;
        // Not missed: set to a time already past, or another of your devices has reminded you.
        if (missed && (at < Date.parse(task.createdAt) || DataStore.get('notifications', id))) return;
        if (localStorage.getItem(`vertex_rem_${userId}_${task.id}_${task.reminder}`)) return; // shown by an earlier version
        list.push({ kind: missed ? 'missed' : 'reminder', key: `reminder:${task.id}:${at}`, task, id });
      });
    return list;
  }

  function deliverAlerts() {
    const u = me();
    if (!u) return;
    const fresh = claim(u.userId, dueAlerts(u.userId));
    fresh.filter(a => a.id && !DataStore.get('notifications', a.id)).forEach(({ id, kind, task }) => notifySelf({
      id, type: 'reminder', text: kind === 'missed' ? 'Missed reminder for' : 'Reminder for', taskTitle: task.title,
      detail: kind === 'missed' ? `It was set for ${Utils.fmtDateTime(task.reminder)}` : '',
      taskId: task.id, projectId: task.projectId, orgId: task.orgId
    }));
    fresh.filter(a => a.kind === 'reminder').forEach(a => showToast('reminder', `Reminder: "${a.task.title}"`, a.task.id));

    const missed = fresh.filter(a => a.kind === 'missed');
    const reminded = new Set(fresh.filter(a => a.kind !== 'overdue').map(a => a.task.id));
    const overdue = fresh.filter(a => a.kind === 'overdue' && !reminded.has(a.task.id));
    const late = [...missed, ...overdue];
    if (late.length === 1) {
      const { kind, task } = late[0];
      showToast('reminder', kind === 'missed' ? `Missed reminder: "${task.title}"` : `"${task.title}" is overdue!`, task.id);
    } else if (late.length) {
      const count = (n, one) => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []);
      const names = late.slice(0, 3).map(a => `"${a.task.title}"`).join(', ');
      showToast('reminder', [...count(missed.length, 'missed reminder'), ...count(overdue.length, 'overdue task')].join(' and '),
        null, late.length > 3 ? `${names} and ${late.length - 3} more` : names, '#/today');
    }
  }

  return {
    notify, notifySelf, mine, primeSeen, onStoreChange, clearAll, markAllRead, getUnreadCount,
    updateBadge, renderPanel, showToast, showUndo, onToast, myActivity, startReminderChecker, stopReminderChecker
  };
})();
