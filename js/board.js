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
  const SORT_KEY = 'vertex_pref_sort';
  const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };
  const byAdded = (a, b) => a.createdAt.localeCompare(b.createdAt);
  const byDue = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
  const byPriority = (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
  const SORTS = {
    created: byAdded,
    due: (a, b) => byDue(a, b) || byPriority(a, b) || byAdded(a, b),
    priority: (a, b) => byPriority(a, b) || byDue(a, b) || byAdded(a, b),
    updated: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '') || byAdded(a, b),
    title: (a, b) => a.title.localeCompare(b.title) || byAdded(a, b)
  };

  let searchQuery = '';
  let filterPriority = '';
  let filterAssignee = '';
  let filterDue = '';
  const drafts = {}; // quick-add text per column, kept while the board redraws
  let draggingId = null;
  let didDrag = false;
  let bound = false;
  let activeChainId = null;
  let threadRaf = null;
  let threadTimer = null;

  const boardEl = () => document.getElementById('board');
  const me = () => AuthManager.getCurrentUser()?.userId;
  const esc = Utils.esc;

  /* ── Cards that changed column since the last draw land in 3D (css: .landed) ── */
  const seen = { projectId: null, status: new Map() };
  function justMoved(project, tasks) {
    const same = seen.projectId === project.id;
    const moved = same ? tasks.filter(t => seen.status.has(t.id) && seen.status.get(t.id) !== t.status).map(t => t.id) : [];
    seen.projectId = project.id;
    seen.status = new Map(tasks.map(t => [t.id, t.status]));
    return moved;
  }

  /* ── Render ── */
  function render() {
    const el = boardEl();
    if (!el) return;
    bindOnce();
    applyDensity();
    clearChain();

    const project = ProjectManager.getById(ProjectManager.getActive());
    if (!project || !PermissionGuard.canViewProject(project)) {
      el.dataset.columns = '0';
      renderSummary([], []);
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
    const all = TaskManager.getByProject(project.id);
    const tasks = arrange(all, { search: searchQuery, priority: filterPriority, assignee: filterAssignee, due: filterDue, sort: getSort() });
    renderSummary(all, tasks);
    el.dataset.columns = String(statuses.length);
    el.innerHTML = statuses.map(s => renderColumn(s, tasks.filter(t => t.status === s), project)).join('') +
      '<svg class="board-threads" id="boardThreads" aria-hidden="true"></svg>';
    const moved = new Set(justMoved(project, all));
    if (moved.size) {
      el.querySelectorAll('.task-card').forEach(c => {
        if (moved.has(c.dataset.taskId)) c.classList.add('landed', ...(c.closest('.column').dataset.status === 'done' ? ['landed-done'] : []));
      });
    }
    el.querySelectorAll('.column').forEach(c => {
      const body = c.querySelector('.column-body');
      if (body) body.scrollTop = scroll[c.dataset.status] || 0;
    });
  }

  /** Whether a task falls in a due window. Finished work is never overdue or coming up. */
  function isDue(task, when, today = Utils.dayStr()) {
    if (when === 'none') return !task.dueDate;
    if (!task.dueDate || task.status === 'done') return false;
    if (when === 'overdue') return task.dueDate < today;
    if (when === 'today') return task.dueDate === today;
    return task.dueDate >= today && task.dueDate <= Utils.addDays(today, 6);
  }

  /** The cards to show, filtered and in order. Leaves the given list as it is. */
  function arrange(tasks, { search = '', priority = '', assignee = '', due = '', sort = 'created' } = {}) {
    const q = search.trim().toLowerCase();
    return tasks
      .filter(t => (!q || t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q))
        && (!priority || t.priority === priority)
        && (!assignee || (t.assigneeIds || []).includes(assignee))
        && (!due || isDue(t, due)))
      .sort(SORTS[sort] || SORTS.created);
  }

  const activeFilters = () => [filterPriority, filterAssignee, filterDue].filter(Boolean).length;

  /** The line above the columns: progress, what is late or close, and whether cards are hidden. */
  function renderSummary(all, shown) {
    const count = document.getElementById('filterCount');
    if (count) { count.hidden = !activeFilters(); count.textContent = activeFilters() || ''; }
    const el = document.getElementById('boardSummary');
    if (!el) return;
    el.hidden = !all.length;
    if (!all.length) { el.innerHTML = ''; return; }
    const done = all.filter(t => t.status === 'done').length;
    const pct = Math.round((done / all.length) * 100);
    const chip = (when, cls, label) => {
      const n = all.filter(t => isDue(t, when)).length;
      return n ? `<button type="button" class="sum-chip ${cls}" data-due-chip="${when}" aria-pressed="${filterDue === when}">${n} ${label}</button>` : '';
    };
    const filtered = activeFilters() || searchQuery.trim();
    el.innerHTML = `
      <span class="sum-bar" aria-hidden="true"><span style="width:${pct}%"></span></span>
      <span class="sum-text"><strong>${done} of ${all.length}</strong> done</span>
      ${chip('overdue', 'late', 'overdue')}${chip('week', 'soon', 'due in 7 days')}
      ${filtered ? `<span class="sum-filter">Showing ${shown.length} of ${all.length} <button type="button" class="link-btn" data-clear-filters>Clear</button></span>` : ''}`;
  }

  function renderColumn(status, tasks, project) {
    const meta = COLUMN_META[status];
    const body = tasks.length
      ? tasks.map(t => renderCard(t, project)).join('')
      : `<div class="empty-state"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg><p>${status === 'inreview' ? 'Nothing waiting for approval' : activeFilters() || searchQuery.trim() ? 'No matching tasks' : 'No tasks here'}</p></div>`;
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
          <form class="quick-add" data-quick-add="${status}" autocomplete="off">
            <input class="quick-add-input" data-focus-key="quick-${status}" value="${esc(drafts[status] || '')}" maxlength="240" placeholder="Quick add a task…" aria-label="Quick add a task to ${meta.title}" title="Try: Send the offer friday !high">
            <button type="button" class="add-task-btn" data-add-status="${status}" title="Add with all details">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Task
            </button>
          </form>
          <div class="quick-hint" aria-live="polite"></div>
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
    const commentCount = DataStore.find('comments', c => c.taskId === task.id && (c.kind === 'comment' || c.kind === 'handover')).length;
    const planned = PersonalPlanner.isPlanned(task.id);
    const mine = PermissionGuard.isAssignee(task);
    const stats = task.parentTaskId ? null : TaskManager.getChainStats(task.id);
    const pTitle = task.parentTaskId ? (TaskManager.getById(task.parentTaskId)?.title || task.parentTitle) : '';

    const flags = [];
    if (isOrg && task.requiresApproval && task.status !== 'done') flags.push('<span class="card-flag flag-approval" title="Needs approval to be marked Done">🔒 Approval</span>');
    if (task.approvedBy && task.status === 'done') flags.push(`<span class="card-flag flag-approved flag-stamp" title="Approved by ${esc(OrgManager.userName(task.approvedBy))}">✓ Approved · ${esc(Utils.initials(OrgManager.userName(task.approvedBy)))}</span>`);
    if (task.revisionCount && task.status !== 'done') flags.push(`<span class="card-flag flag-revision">↻ Revision ${task.revisionCount}</span>`);
    if (team && mine && task.assignedBy && task.assignedBy !== u) flags.push(`<span class="card-flag flag-from">From ${esc(OrgManager.userName(task.assignedBy).split(' ')[0])}</span>`);
    if (planned) flags.push(`<button type="button" class="card-flag flag-today flag-toggle" data-card-action="unplan" title="${esc(PersonalPlanner.describePlacement(task.id))} · click to remove from your plan" aria-label="Remove from your plan">☀ Planned <span aria-hidden="true">×</span></button>`);
    if (TaskManager.repeatOf(task)) flags.push(`<span class="card-flag flag-repeat">🔁 ${TaskManager.REPEATS[TaskManager.repeatOf(task)]}</span>`);
    if (commentCount) flags.push(`<span class="card-flag flag-comments">💬 ${commentCount}</span>`);

    const chainHtml = stats && stats.total > 0 ? `
      <div class="card-chain-bar${stats.allDone && task.status !== 'done' ? ' ready' : ''}">
        <div class="chain-pips">${stats.children.map(c => `<span class="chain-pip s-${esc(c.status)}" title="${esc(c.title)} · ${TaskManager.STATUS_LABELS[c.status]}"></span>`).join('')}</div>
        <span class="chain-label">${stats.allDone && task.status !== 'done' ? `✓ All ${stats.total} ready` : `↳ ${stats.done}/${stats.total} ${isOrg ? 'delegated' : 'sub-tasks'}`}</span>
      </div>` : '';

    const avatars = team && assignees.length
      ? `<div class="assignee-stack">${assignees.slice(0, 3).map(a => Utils.avatar(a.id, a.name)).join('')}${assignees.length > 3 ? `<div class="task-avatar more" title="${assignees.length - 3} more">+${assignees.length - 3}</div>` : ''}</div>`
      : '';

    const primary = primaryAction(task, project);
    const canPlan = !team || mine;
    const actions = [
      primary ? `<button class="card-action primary" data-card-action="${primary.action}">${primary.label}</button>` : '',
      PermissionGuard.canDelegate(task) ? `<button class="card-action" data-card-action="delegate" title="${isOrg ? 'Delegate a piece to your team' : 'Split into a sub-task'}">↳ ${isOrg ? 'Delegate' : 'Split'}</button>` : '',
      canPlan && !planned && task.status !== 'done' ? '<button class="card-action" data-card-action="plan" title="Add to today\'s plan">☀ Today</button>' : '',
      PermissionGuard.canEditTask(task) ? '<button class="card-action" data-card-action="edit">Edit</button>' : '',
      '<button class="card-action" data-card-action="open">Open</button>'
    ].join('');

    return `
      <div class="task-card priority-${esc(task.priority)}${draggable ? '' : ' locked'}" ${draggable ? 'draggable="true"' : ''} tabindex="0" data-task-id="${esc(task.id)}">
        ${pTitle ? `<div class="card-parent-crumb" title="Part of ${esc(pTitle)}">↳ ${esc(pTitle)}</div>` : ''}
        <div class="task-card-header">
          <div class="task-card-title">${esc(task.title)}</div>
          <button class="btn-icon task-card-menu" data-card-action="menu" aria-label="Task menu">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
          </button>
        </div>
        <div class="task-card-details">
          ${task.description ? `<div class="task-card-desc">${esc(task.description)}</div>` : ''}
          ${flags.length ? `<div class="task-card-flags">${flags.join('')}</div>` : ''}
          ${chainHtml}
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
    const openChildren = (action === 'submit' || action === 'complete') ? TaskManager.getChainStats(taskId).open : 0;
    const runOrConfirm = fn => {
      if (openChildren > 0) {
        ModalController.showConfirm(
          'Delegated pieces still open',
          `${openChildren} delegated piece${openChildren === 1 ? ' is' : 's are'} still open. Continue anyway?`,
          () => {
            const r = fn();
            if (r && !r.ok) NotificationManager.showToast('info', r.msg);
          },
          'Continue',
          'primary'
        );
        return;
      }
      result = fn();
    };

    switch (action) {
      case 'menu': App.showCardMenu(event, taskId); return;
      case 'open': ModalController.openDetailModal(taskId); return;
      case 'edit': ModalController.openTaskModal(null, taskId); return;
      case 'delegate': ModalController.openTaskModal('todo', null, { parentTaskId: taskId }); return;
      case 'start': result = TaskManager.moveTask(taskId, 'inprogress'); break;
      case 'complete': runOrConfirm(() => TaskManager.moveTask(taskId, 'done')); break;
      case 'submit': runOrConfirm(() => TaskManager.submitForReview(taskId, '')); break;
      case 'approve': result = TaskManager.approve(taskId, ''); break;
      case 'plan': result = PersonalPlanner.addTaskToDay(taskId); break;
      case 'unplan': result = PersonalPlanner.removeTaskFromPlan(taskId); break;
    }
    if (result && !result.ok) NotificationManager.showToast('info', result.msg);
  }

  /* ── Spotlight ink threads ── */
  function clearChain() {
    activeChainId = null;
    clearTimeout(threadTimer);
    if (threadRaf) { cancelAnimationFrame(threadRaf); threadRaf = null; }
    const el = boardEl();
    if (!el) return;
    el.classList.remove('has-chain');
    el.querySelectorAll('.chain-focus, .chain-peer, .chain-root').forEach(c => c.classList.remove('chain-focus', 'chain-peer', 'chain-root'));
    const svg = document.getElementById('boardThreads');
    if (svg) svg.innerHTML = '';
  }

  function highlightChain(taskId) {
    const el = boardEl();
    if (!el || el.classList.contains('is-dragging')) return;
    if (activeChainId === taskId) return;
    const family = TaskManager.getFamilyIds(taskId);
    const cards = [...el.querySelectorAll('.task-card')].filter(c => family.ids.has(c.dataset.taskId));
    if (cards.length < 2) {
      clearChain();
      return;
    }
    activeChainId = taskId;
    el.classList.add('has-chain');
    el.querySelectorAll('.chain-focus, .chain-peer, .chain-root').forEach(c => c.classList.remove('chain-focus', 'chain-peer', 'chain-root'));
    cards.forEach(c => {
      const id = c.dataset.taskId;
      if (id === taskId) c.classList.add('chain-focus');
      else c.classList.add('chain-peer');
      if (id === family.rootId) c.classList.add('chain-root');
    });
    drawThreads();
    clearTimeout(threadTimer);
    threadTimer = setTimeout(drawThreads, 240);
  }

  function scheduleThreads() {
    if (threadRaf) return;
    threadRaf = requestAnimationFrame(() => {
      threadRaf = null;
      drawThreads();
    });
  }

  function drawThreads() {
    const el = boardEl();
    const svg = document.getElementById('boardThreads');
    if (!el || !svg || !activeChainId) {
      if (svg) svg.innerHTML = '';
      return;
    }
    const family = TaskManager.getFamilyIds(activeChainId);
    const allCards = [...el.querySelectorAll('.task-card')];
    const cardById = id => allCards.find(c => c.dataset.taskId === id) || null;
    const bRect = el.getBoundingClientRect();

    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    const width = Math.max(el.clientWidth, el.scrollWidth);
    const height = Math.max(el.clientHeight, el.scrollHeight);
    svg.setAttribute('width', width);
    svg.setAttribute('height', height);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    function cardAnchor(cardEl) {
      if (!cardEl) return null;
      const rect = cardEl.getBoundingClientRect();
      const colBody = cardEl.closest('.column-body');
      const colRect = colBody ? colBody.getBoundingClientRect() : rect;
      if (rect.bottom < colRect.top + 4 || rect.top > colRect.bottom - 4) return null;
      const rawY = rect.top + rect.height / 2;
      const clampedY = Math.max(colRect.top + 10, Math.min(colRect.bottom - 10, rawY));
      return {
        left: rect.left - bRect.left + el.scrollLeft,
        right: rect.right - bRect.left + el.scrollLeft,
        midX: rect.left - bRect.left + el.scrollLeft + rect.width / 2,
        midY: clampedY - bRect.top + el.scrollTop
      };
    }

    function connect(aCard, bCard, status, dashed = false) {
      const a = cardAnchor(aCard);
      const b = cardAnchor(bCard);
      if (!a || !b) return '';
      let x1;
      const y1 = a.midY;
      let x2;
      const y2 = b.midY;
      let c1x;
      let c2x;
      if (b.midX > a.midX + 40) {
        x1 = a.right;
        x2 = b.left;
        const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
        c1x = x1 + dx;
        c2x = x2 - dx;
      } else if (b.midX < a.midX - 40) {
        x1 = a.left;
        x2 = b.right;
        const dx = Math.max(40, Math.abs(x2 - x1) * 0.45);
        c1x = x1 - dx;
        c2x = x2 + dx;
      } else {
        x1 = a.right - 2;
        x2 = b.right - 2;
        c1x = x1 + 26;
        c2x = x2 + 26;
      }
      return `<path class="thread-line s-${esc(status)}${dashed ? ' sibling' : ''}" d="M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${y1.toFixed(1)}, ${c2x.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}"/>` +
        `<circle class="thread-pin s-${esc(status)}" cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.5"/>` +
        `<circle class="thread-pin s-${esc(status)}" cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="3.5"/>`;
    }

    const rootCard = family.parentVisible ? cardById(family.rootId) : null;
    const chunks = [];
    if (rootCard && cardAnchor(rootCard)) {
      family.childIds.forEach(cid => {
        const childCard = cardById(cid);
        const childTask = TaskManager.getById(cid);
        if (childCard && childTask) chunks.push(connect(rootCard, childCard, childTask.status, false));
      });
    } else {
      const focusedCard = cardById(activeChainId);
      if (focusedCard) {
        family.childIds.forEach(cid => {
          if (cid === activeChainId) return;
          const sibCard = cardById(cid);
          const sibTask = TaskManager.getById(cid);
          if (sibCard && sibTask) chunks.push(connect(focusedCard, sibCard, sibTask.status, true));
        });
      }
    }
    svg.innerHTML = chunks.join('');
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
      if (addBtn) {
        // Text already typed in the quick field carries over to the form.
        const status = addBtn.dataset.addStatus;
        const typed = (drafts[status] || '').trim();
        ModalController.openTaskModal(status);
        if (typed) { document.getElementById('taskTitle').value = typed.slice(0, 140); setDraft(status, ''); }
        return;
      }
      if (card && !didDrag && !e.target.closest('.context-menu')) ModalController.openDetailModal(card.dataset.taskId);
    });

    el.addEventListener('keydown', e => {
      const card = e.target.closest?.('.task-card');
      if (!card || e.target !== card) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        ModalController.openDetailModal(card.dataset.taskId);
      } else if (/^Arrow/.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        const side = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (e.shiftKey) { if (side) shiftCard(card.dataset.taskId, side); } else walk(card, e.key, side);
      } else if (!e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !e.repeat) {
        // Stop here, so the page's own shortcut for the same key does not run as well.
        const run = cardKey(e.key.toLowerCase(), card.dataset.taskId);
        if (run) { e.preventDefault(); e.stopPropagation(); run(); }
      }
    });

    el.addEventListener('input', e => {
      const form = e.target.closest('[data-quick-add]');
      if (!form) return;
      drafts[form.dataset.quickAdd] = e.target.value;
      form.nextElementSibling.textContent = QuickAdd.describe(e.target.value, ProjectManager.getById(ProjectManager.getActive()));
    });

    el.addEventListener('submit', e => {
      const form = e.target.closest('[data-quick-add]');
      if (!form) return;
      e.preventDefault();
      const status = form.dataset.quickAdd;
      const r = QuickAdd.create(drafts[status] || '', ProjectManager.getById(ProjectManager.getActive()), status);
      if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
      setDraft(status, '');
      // The board waits to redraw while a field has focus: let go, draw the new card, then return to the field.
      document.activeElement?.blur();
      setTimeout(() => {
        el.querySelector(`[data-focus-key="quick-${status}"]`)?.focus();
        const body = el.querySelector(`.column[data-status="${status}"] .column-body`);
        const added = [...el.querySelectorAll('.task-card')].find(c => c.dataset.taskId === r.task.id);
        if (added && body) added.scrollIntoView({ block: 'nearest' });
      }, 0);
    });

    document.getElementById('boardSummary').addEventListener('click', e => {
      const chip = e.target.closest('[data-due-chip]');
      if (chip) { setDueFilter(filterDue === chip.dataset.dueChip ? '' : chip.dataset.dueChip); return; }
      if (e.target.closest('[data-clear-filters]')) clearFilters();
    });

    el.addEventListener('pointerover', e => {
      if (e.pointerType === 'touch') return;
      const card = e.target.closest?.('.task-card');
      if (card) highlightChain(card.dataset.taskId);
      else clearChain();
    });

    el.addEventListener('pointerleave', clearChain);

    el.addEventListener('focusin', e => {
      const card = e.target.closest?.('.task-card');
      if (card) highlightChain(card.dataset.taskId);
    });

    el.addEventListener('focusout', e => {
      if (!el.contains(e.relatedTarget)) clearChain();
    });

    el.addEventListener('scroll', () => {
      if (activeChainId) scheduleThreads();
    }, { capture: true, passive: true });

    window.addEventListener('resize', () => {
      if (activeChainId) scheduleThreads();
    });

    el.addEventListener('transitionend', e => {
      if (activeChainId && e.target.closest?.('.task-card')) scheduleThreads();
    });

    el.addEventListener('dragstart', e => {
      const card = e.target.closest?.('.task-card');
      if (!card || !card.hasAttribute('draggable')) return;
      clearChain();
      draggingId = card.dataset.taskId;
      didDrag = true;
      card.classList.add('dragging');
      el.classList.add('is-dragging');
      // A drop redraws the board, which takes this card out of the page before its
      // dragend arrives; an event on a removed card never reaches the board, so listen
      // on the card itself.
      card.addEventListener('dragend', endDrag, { once: true });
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

    function endDrag() {
      draggingId = null;
      el.classList.remove('is-dragging');
      el.querySelectorAll('.dragging').forEach(c => c.classList.remove('dragging'));
      el.querySelectorAll('.column').forEach(c => c.classList.remove('drag-over', 'drop-ok', 'drop-denied'));
      setTimeout(() => { didDrag = false; }, 100);
    }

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

  /* ── Keyboard: walk the cards, and move one between columns ── */
  const focusCard = taskId => [...boardEl().querySelectorAll('.task-card')].find(c => c.dataset.taskId === taskId)?.focus();

  /** Single keys on a focused card. Permissions are checked by the same actions the buttons use. */
  function cardKey(key, taskId) {
    const tell = r => { if (r && !r.ok) NotificationManager.showToast('info', r.msg); };
    const refocus = () => setTimeout(() => focusCard(taskId), 0);
    return {
      e: () => runCardAction('edit', taskId),
      c: () => { tell(TaskManager.duplicate(taskId)); refocus(); },
      t: () => { runCardAction(PersonalPlanner.isPlanned(taskId) ? 'unplan' : 'plan', taskId); refocus(); }
    }[key];
  }

  function walk(card, key, side) {
    const column = card.closest('.column');
    const cards = [...column.querySelectorAll('.task-card')];
    const at = cards.indexOf(card);
    if (!side) { cards[at + (key === 'ArrowDown' ? 1 : -1)]?.focus(); return; }
    const columns = [...boardEl().querySelectorAll('.column')];
    for (let i = columns.indexOf(column) + side; columns[i]; i += side) {
      const next = columns[i].querySelectorAll('.task-card');
      if (next.length) { next[Math.min(at, next.length - 1)].focus(); return; }
    }
  }

  function shiftCard(taskId, side) {
    const task = TaskManager.getById(taskId);
    if (!task) return;
    const statuses = TaskManager.statusesFor(ProjectManager.getById(task.projectId));
    const to = statuses[statuses.indexOf(task.status) + side];
    if (!to) return;
    const r = TaskManager.moveTask(taskId, to);
    if (!r.ok) NotificationManager.showToast('info', r.msg);
    else setTimeout(() => focusCard(taskId), 0); // after the board has redrawn
  }

  function setDraft(status, text) {
    drafts[status] = text;
    const input = boardEl().querySelector(`[data-focus-key="quick-${status}"]`);
    if (!input) return;
    input.value = text;
    input.closest('form').nextElementSibling.textContent = '';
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
    if (activeChainId) scheduleThreads();
  }

  /* ── Filters ── */
  function populateAssigneeFilter(project) {
    const select = document.getElementById('filterAssignee');
    if (!select) return;
    const team = project && project.scope !== 'personal';
    select.style.display = team ? '' : 'none';
    document.getElementById('filterAssigneeLabel').hidden = !team;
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
    searchQuery = ''; filterPriority = ''; filterAssignee = ''; filterDue = '';
    Object.keys(drafts).forEach(k => { delete drafts[k]; });
    ['searchInput', 'filterPriority', 'filterAssignee', 'filterDue'].forEach(id => { const f = document.getElementById(id); if (f) f.value = ''; });
    const sort = document.getElementById('filterSort');
    if (sort) sort.value = getSort();
  }

  function clearFilters() {
    const kept = { ...drafts };
    resetFilters();
    Object.assign(drafts, kept);
    render();
  }

  function getSort() { const s = localStorage.getItem(SORT_KEY); return Object.hasOwn(SORTS, s || '') ? s : 'created'; }
  function setSort(s) { if (Object.hasOwn(SORTS, s)) localStorage.setItem(SORT_KEY, s); render(); }
  function setDueFilter(d) {
    filterDue = d;
    const f = document.getElementById('filterDue'); if (f) f.value = d;
    render();
  }

  function setSearch(q) { searchQuery = q; render(); }
  function setPriorityFilter(p) { filterPriority = p; render(); }
  function setAssigneeFilter(a) { filterAssignee = a; render(); }

  return { render, arrange, isDue, setDueFilter, setSort, getSort, clearFilters, setSearch, setPriorityFilter, setAssigneeFilter, populateAssigneeFilter, resetFilters, getDensity, setDensity, applyDensity };
})();
