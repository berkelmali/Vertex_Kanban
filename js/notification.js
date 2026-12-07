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
    deleted: '✕', comment: '💬', request: '✋', reminder: '⏰', member: '👥', role: '🛡', created: '✚', info: 'ℹ', invite: '📨'
  };
  const TITLES = {
    assigned: 'New Task Assigned', submitted: 'Waiting for Your Review', approved: 'Task Approved', revision: 'Revision Requested',
    completed: 'Task Completed', moved: 'Task Moved', updated: 'Task Updated', deleted: 'Task Deleted', comment: 'New Comment',
    request: 'Change Requested', reminder: 'Reminder', member: 'Team Update', role: 'Role Update', created: 'Task Created', info: 'Info',
    invite: 'New Invitation'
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
      recipientId: u.userId, actorId: null, actorName: 'Vertex', type: payload.type || 'info',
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
      fresh.slice(0, 3).reverse().forEach(n => showToast(n.type, plain(n), n.taskId, n.detail, n.link));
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
    renderPanel();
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
    if (!all.length) {
      list.innerHTML = '<div class="notif-empty">No notifications yet</div>';
      return;
    }
    list.innerHTML = all.map(n => `
      <div class="notif-item ${n.read ? '' : 'unread'}" ${n.taskId ? `data-task-id="${Utils.esc(n.taskId)}"` : n.link ? `data-link="${Utils.esc(n.link)}"` : ''}>
        <div class="notif-icon ${Utils.esc(n.type)}">${ICONS[n.type] || 'ℹ'}</div>
        <div style="min-width:0">
          <div class="notif-text">${describe(n)}</div>
          <div class="notif-time">${Utils.timeAgo(n.createdAt)}</div>
        </div>
      </div>`).join('');

    list.querySelectorAll('.notif-item[data-task-id], .notif-item[data-link]').forEach(item => {
      item.addEventListener('click', () => {
        document.getElementById('notifPanel').classList.remove('open');
        if (item.dataset.taskId) App.openTask(item.dataset.taskId);
        else if (/^#\//.test(item.dataset.link)) location.hash = item.dataset.link;
      });
    });
  }

  /* ── Toast ── */
  function showToast(type, message, taskId, detail, link) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    const clickable = taskId || (link && /^#\//.test(link));
    if (clickable) toast.style.cursor = 'pointer';
    toast.innerHTML = `
      <span class="toast-icon">${ICONS[type] || 'ℹ'}</span>
      <div class="toast-content">
        <div class="toast-title">${TITLES[type] || 'Notification'}</div>
        <div class="toast-msg">${Utils.esc(message)}</div>
        ${detail ? `<div class="toast-detail">${Utils.esc(detail)}</div>` : ''}
        ${clickable ? '<div class="toast-link">Click to view →</div>' : ''}
      </div>`;
    const dismiss = () => { toast.classList.add('removing'); setTimeout(() => toast.remove(), 300); };
    if (clickable) toast.addEventListener('click', () => { if (taskId) App.openTask(taskId); else location.hash = link; dismiss(); });
    container.appendChild(toast);
    while (container.children.length > 4) container.firstElementChild.remove();
    setTimeout(dismiss, clickable ? 8000 : 4000);
  }

  /* ── Reminders (tasks you own or are assigned to) ── */
  function startReminderChecker() {
    stopReminderChecker();
    reminderInterval = setInterval(checkReminders, 30000);
    checkReminders();
  }

  function stopReminderChecker() {
    if (reminderInterval) clearInterval(reminderInterval);
    reminderInterval = null;
  }

  function checkReminders() {
    const u = me();
    if (!u) return;
    const nowTime = new Date();
    TaskManager.getAll()
      .filter(t => t.scope === 'personal' ? t.createdBy === u.userId : (t.assigneeIds || []).includes(u.userId) && PermissionGuard.canViewTask(t))
      .forEach(task => {
        if (TaskManager.isOverdue(task)) {
          const key = `vertex_overdue_${u.userId}_${task.id}_${Utils.dayStr()}`;
          if (!sessionStorage.getItem(key)) {
            sessionStorage.setItem(key, '1');
            showToast('reminder', `"${task.title}" is overdue!`, task.id);
          }
        }
        if (task.reminder && task.status !== 'done') {
          const diff = (new Date(task.reminder) - nowTime) / 60000;
          const key = `vertex_rem_${u.userId}_${task.id}_${task.reminder}`;
          if (diff >= -1 && diff <= 1 && !localStorage.getItem(key)) {
            localStorage.setItem(key, '1');
            notifySelf({ type: 'reminder', text: 'Reminder for', taskTitle: task.title, taskId: task.id, projectId: task.projectId, orgId: task.orgId });
            showToast('reminder', `Reminder: "${task.title}"`, task.id);
          }
        }
      });
  }

  return {
    notify, notifySelf, mine, primeSeen, onStoreChange, clearAll, markAllRead, getUnreadCount,
    updateBadge, renderPanel, showToast, startReminderChecker, stopReminderChecker
  };
})();
