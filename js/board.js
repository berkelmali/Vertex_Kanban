/* ═══════════════════════════════════════════
   BOARD RENDERER — Kanban columns, Spotlight cards, Drag & Drop
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const BoardRenderer = (() => {
  const COLUMN_META = {
    todo: { title: 'To Do', color: 'var(--status-todo)' },
    inprogress: { title: 'In Progress', color: 'var(--status-progress)' },
    inreview: { title: 'In Review', color: 'var(--status-review)', hint: 'Waiting for approval' },
    done: { title: 'Done', color: 'var(--status-done)' }
  };
  const DENSITY_KEY = 'vertex_pref_density';

  let searchQuery = '';
  let filterPriority = '';
  let filterAssignee = '';
  let draggingId = null;
  let didDrag = false;
  let bound = false;

  const boardEl = () => document.getElementById('board');
  const me = () => AuthManager.getCurrentUser()?.userId;
  const esc = Utils.esc;

  /* ── Render ── */
  function render() {
    const el = boardEl();
    if (!el) return;
    bindOnce();
    applyDensity();

    const project = ProjectManager.getById(ProjectManager.getActive());
    if (!project || !PermissionGuard.canViewProject(project)) {
      el.dataset.columns = '0';
      el.innerHTML = `
        <div class="board-empty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/></svg>
          <h3>No board selected</h3>
          <p>Pick a board from the sidebar or create a new one.</p>
        </div>`;
      return;
    }

    const scroll = {};
    el.querySelectorAll('.column').forEach(c => { scroll[c.dataset.status] = c.querySelector('.column-body')?.scrollTop || 0; });

    const statuses = TaskManager.statusesFor(project);
    const tasks = applyFilters(TaskManager.getByProject(project.id))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    el.dataset.columns = String(statuses.length);
    el.innerHTML = statuses.map(s => renderColumn(s, tasks.filter(t => t.status === s), project)).join('');
    el.querySelectorAll('.column').forEach(c => {
      const body = c.querySelector('.column-body');
      if (body) body.scrollTop = scroll[c.dataset.status] || 0;
    });
  }

  function applyFilters(tasks) {
    let list = tasks;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter(t => t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q));
    }
    if (filterPriority) list = list.filter(t => t.priority === filterPriority);
    if (filterAssignee) list = list.filter(t => (t.assigneeIds || []).includes(filterAssignee));
    return list;
  }

  function renderColumn(status, tasks, project) {
    const meta = COLUMN_META[status];
    const body = tasks.length
      ? tasks.map(t => renderCard(t, project)).join('')
      : `<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg><p>${status === 'inreview' ? 'Nothing waiting for approval' : 'No tasks here'}</p></div>`;
    return `
      <div class="column" data-status="${status}">
        <div class="column-header">
          <div class="column-status" style="background:${meta.color}"></div>
          <div class="column-title">${meta.title}</div>
          ${meta.hint ? `<span class="column-hint" title="${meta.hint}">?</span>` : ''}
          <div class="column-count">${tasks.length}</div>
        </div>
        <div class="column-body">${body}</div>
        ${status === 'inreview' || !PermissionGuard.canCreateTaskIn(project) ? '' : `
        <div class="column-footer">
          <button class="add-task-btn" data-add-status="${status}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Task
          </button>
        </div>`}
      </div>`;
  }

  /** The single most useful next step for this card, if the user may take it. */
  function primaryAction(task, project) {
    const statuses = TaskManager.statusesFor(project);
    if (task.status === 'todo' && PermissionGuard.canMoveTask(task, 'inprogress')) return { action: 'start', label: 'Start' };
    if (task.status === 'inreview' && PermissionGuard.canReview(task)) return { action: 'approve', label: 'Approve' };
    if (task.status === 'inprogress') {
      if (task.scope === 'org' && task.requiresApproval && PermissionGuard.canSubmitForReview(task) && !PermissionGuard.canReview(task)) {
        return { action: 'submit', label: 'Send for review' };
      }
      if (PermissionGuard.canMoveTask(task, 'done') && statuses.includes('done')) return { action: 'complete', label: 'Complete' };
    }
    return null;
  }

  function renderCard(task, project) {
    const u = me();
    const overdue = TaskManager.isOverdue(task);
    const isOrg = task.scope === 'org';
    const team = task.scope !== 'personal';
    const statuses = TaskManager.statusesFor(project);
    const draggable = statuses.some(s => s !== task.status && (PermissionGuard.canMoveTask(task, s) || PermissionGuard.movesIntoReviewInstead(task, s)));
    const assignees = (task.assigneeIds || []).map(id => ({ id, name: OrgManager.userName(id) }));
    const commentCount = DataStore.find('comments', c => c.taskId === task.id && c.kind === 'comment').length;
    const planned = PersonalPlanner.isPlanned(task.id);
    const mine = PermissionGuard.isAssignee(task);

    const flags = [];
    if (isOrg && task.requiresApproval && task.status !== 'done') flags.push('<span class="card-flag flag-approval" title="Needs approval to be marked Done">🔒 Approval</span>');
    if (task.approvedBy && task.status === 'done') flags.push(`<span class="card-flag flag-approved" title="Approved by ${esc(OrgManager.userName(task.approvedBy))}">✓ Approved</span>`);
    if (task.revisionCount && task.status !== 'done') flags.push(`<span class="card-flag flag-revision">↻ Revision ${task.revisionCount}</span>`);
    if (team && mine && task.assignedBy && task.assignedBy !== u) flags.push(`<span class="card-flag flag-from">From ${esc(OrgManager.userName(task.assignedBy).split(' ')[0])}</span>`);
    if (planned) flags.push('<span class="card-flag flag-today" title="In your personal plan">☀ Planned</span>');
    if (commentCount) flags.push(`<span class="card-flag flag-comments">💬 ${commentCount}</span>`);

    const avatars = team && assignees.length
      ? `<div class="assignee-stack">${assignees.slice(0, 3).map(a => Utils.avatar(a.id, a.name)).join('')}${assignees.length > 3 ? `<div class="task-avatar more" title="${assignees.length - 3} more">+${assignees.length - 3}</div>` : ''}</div>`
      : '';

    const primary = primaryAction(task, project);
    const canPlan = !team || mine;
    const actions = [
      primary ? `<button class="card-action primary" data-card-action="${primary.action}">${primary.label}</button>` : '',
      canPlan && !planned && task.status !== 'done' ? '<button class="card-action" data-card-action="plan" title="Add to today\'s plan">☀ Today</button>' : '',
      PermissionGuard.canEditTask(task) ? '<button class="card-action" data-card-action="edit">Edit</button>' : '',
      '<button class="card-action" data-card-action="open">Open</button>'
    ].join('');

    return `
      <div class="task-card priority-${esc(task.priority)}${draggable ? '' : ' locked'}" ${draggable ? 'draggable="true"' : ''} tabindex="0" data-task-id="${esc(task.id)}">
        <div class="task-card-header">
          <div class="task-card-title">${esc(task.title)}</div>
          <button class="btn-icon task-card-menu" data-card-action="menu" aria-label="Task menu">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
          </button>
        </div>
        <div class="task-card-details">
          ${task.description ? `<div class="task-card-desc">${esc(task.description)}</div>` : ''}
          ${flags.length ? `<div class="task-card-flags">${flags.join('')}</div>` : ''}
          <div class="task-card-footer">
            <div class="task-card-meta">
              <span class="task-badge badge-${esc(task.priority)}">${esc(task.priority)}</span>
              ${task.dueDate ? `<span class="task-date ${overdue ? 'overdue' : ''}">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                ${Utils.fmtShort(task.dueDate)}
              </span>` : ''}
            </div>
            ${avatars}
          </div>
        </div>
        <div class="task-card-actions">${actions}</div>
      </div>`;
  }

  /* ── Card actions ── */
  function runCardAction(action, taskId, event) {
    const task = TaskManager.getById(taskId);
    if (!task) return;
    let result = { ok: true };
    switch (action) {
      case 'menu': App.showCardMenu(event, taskId); return;
      case 'open': ModalController.openDetailModal(taskId); return;
      case 'edit': ModalController.openTaskModal(null, taskId); return;
      case 'start': result = TaskManager.moveTask(taskId, 'inprogress'); break;
      case 'complete': result = TaskManager.moveTask(taskId, 'done'); break;
      case 'submit': result = TaskManager.submitForReview(taskId, ''); break;
      case 'approve': result = TaskManager.approve(taskId, ''); break;
      case 'plan': result = PersonalPlanner.addTaskToDay(taskId); break;
    }
    if (result && !result.ok) NotificationManager.showToast('info', result.msg);
  }

  /* ── Events (delegated once on the board container) ── */
  function bindOnce() {
    if (bound) return;
    const el = boardEl();
    if (!el) return;
    bound = true;

    el.addEventListener('click', e => {
      const actionBtn = e.target.closest('[data-card-action]');
      const card = e.target.closest('.task-card');
      if (actionBtn && card) {
        e.stopPropagation();
        runCardAction(actionBtn.dataset.cardAction, card.dataset.taskId, e);
        return;
      }
      const addBtn = e.target.closest('[data-add-status]');
      if (addBtn) { ModalController.openTaskModal(addBtn.dataset.addStatus); return; }
      if (card && !didDrag && !e.target.closest('.context-menu')) ModalController.openDetailModal(card.dataset.taskId);
    });

    el.addEventListener('keydown', e => {
      const card = e.target.closest?.('.task-card');
      if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        ModalController.openDetailModal(card.dataset.taskId);
      }
    });

    el.addEventListener('dragstart', e => {
      const card = e.target.closest?.('.task-card');
      if (!card || !card.hasAttribute('draggable')) return;
      draggingId = card.dataset.taskId;
      didDrag = true;
      card.classList.add('dragging');
      el.classList.add('is-dragging');
      e.dataTransfer.setData('text/plain', draggingId);
      e.dataTransfer.setData('application/x-vertex-task', draggingId);
      e.dataTransfer.effectAllowed = 'move';
      const task = TaskManager.getById(draggingId);
      el.querySelectorAll('.column').forEach(col => {
        const s = col.dataset.status;
        if (s === task.status) return;
        const allowed = PermissionGuard.canMoveTask(task, s) || PermissionGuard.movesIntoReviewInstead(task, s);
        col.classList.add(allowed ? 'drop-ok' : 'drop-denied');
      });
    });

    el.addEventListener('dragend', () => {
      draggingId = null;
      el.classList.remove('is-dragging');
      el.querySelectorAll('.dragging').forEach(c => c.classList.remove('dragging'));
      el.querySelectorAll('.column').forEach(c => c.classList.remove('drag-over', 'drop-ok', 'drop-denied'));
      setTimeout(() => { didDrag = false; }, 100);
    });

    el.addEventListener('dragover', e => {
      const col = e.target.closest?.('.column');
      if (!col || !draggingId || !col.classList.contains('drop-ok')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      el.querySelectorAll('.column.drag-over').forEach(c => { if (c !== col) c.classList.remove('drag-over'); });
      col.classList.add('drag-over');
    });

    el.addEventListener('dragleave', e => {
      const col = e.target.closest?.('.column');
      if (col && !col.contains(e.relatedTarget)) col.classList.remove('drag-over');
    });

    el.addEventListener('drop', e => {
      const col = e.target.closest?.('.column');
      if (!col || !draggingId) return;
      e.preventDefault();
      const taskId = draggingId;
      const result = TaskManager.moveTask(taskId, col.dataset.status);
      if (!result.ok) NotificationManager.showToast('info', result.msg);
    });
  }

  /* ── Density (Comfort / Stacked deck) ── */
  function getDensity() { return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfort'; }

  function setDensity(mode) {
    localStorage.setItem(DENSITY_KEY, mode === 'compact' ? 'compact' : 'comfort');
    applyDensity();
  }

  function applyDensity() {
    const mode = getDensity();
    boardEl()?.classList.toggle('density-compact', mode === 'compact');
    document.querySelectorAll('[data-density]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.density === mode);
      btn.setAttribute('aria-pressed', btn.dataset.density === mode ? 'true' : 'false');
    });
  }

  /* ── Filters ── */
  function populateAssigneeFilter(project) {
    const select = document.getElementById('filterAssignee');
    if (!select) return;
    const team = project && project.scope !== 'personal';
    select.style.display = team ? '' : 'none';
    if (!team) { filterAssignee = ''; select.value = ''; return; }
    const ids = [...new Set(TaskManager.getByProject(project.id).flatMap(t => t.assigneeIds || []))];
    if (filterAssignee && !ids.includes(filterAssignee)) filterAssignee = '';
    select.innerHTML = '<option value="">All Members</option>' + ids
      .map(id => ({ id, name: OrgManager.userName(id) }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(m => `<option value="${esc(m.id)}"${m.id === filterAssignee ? ' selected' : ''}>${esc(m.name)}${m.id === me() ? ' (me)' : ''}</option>`)
      .join('');
  }

  function resetFilters() {
    searchQuery = ''; filterPriority = ''; filterAssignee = '';
    const s = document.getElementById('searchInput'); if (s) s.value = '';
    const p = document.getElementById('filterPriority'); if (p) p.value = '';
  }

  function setSearch(q) { searchQuery = q; render(); }
  function setPriorityFilter(p) { filterPriority = p; render(); }
  function setAssigneeFilter(a) { filterAssignee = a; render(); }

  return { render, setSearch, setPriorityFilter, setAssigneeFilter, populateAssigneeFilter, resetFilters, getDensity, setDensity, applyDensity };
})();
