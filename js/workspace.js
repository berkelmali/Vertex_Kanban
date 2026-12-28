/* ═══════════════════════════════════════════
   WORKSPACE VIEWS — Assigned to me, Needs review, Workload
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const WorkspaceViews = (() => {
  const esc = Utils.esc;
  const $ = id => document.getElementById(id);
  const me = () => AuthManager.getCurrentUser()?.userId;
  const bound = {};
  let assignedFilter = 'active';
  let dashboardMember = '';
  let loadShow = null; // the workload number whose tasks are listed, e.g. 'overdue'; null: the open tasks

  function noOrg(el, title) {
    el.innerHTML = `
      <div class="view-empty">
        <div class="view-empty-icon">🏢</div>
        <h3>${esc(title)}</h3>
        <p>Create a company or join one with an invite code to work with a team.</p>
        <div class="view-empty-actions">
          <button class="btn btn-primary" data-org-action="create">Create a company</button>
          <button class="btn btn-ghost" data-org-action="join">Join with code</button>
        </div>
      </div>`;
  }

  function bindCommon(el, key) {
    if (bound[key]) return;
    bound[key] = true;
    el.addEventListener('click', async e => {
      const orgBtn = e.target.closest('[data-org-action]');
      if (orgBtn) { App.orgAction(orgBtn.dataset.orgAction); return; }
      const act = e.target.closest('[data-ws-action]');
      if (act) { e.stopPropagation(); await runAction(act.dataset.wsAction, act.dataset.taskId, act); return; }
      const number = e.target.closest('[data-load]');
      if (number) { openLoad(number.dataset.load, number.dataset.loadMember); return; }
      if (e.target.closest('[data-load-clear]')) { listLoad(null, dashboardMember); return; }
      const filter = e.target.closest('[data-assigned-filter]');
      if (filter) { assignedFilter = filter.dataset.assignedFilter; renderAssigned(); return; }
      const row = e.target.closest('[data-open-task]');
      if (row && !e.target.closest('select, button, input, a')) ModalController.openDetailModal(row.dataset.openTask);
    });
    el.addEventListener('change', e => {
      const sel = e.target;
      if (sel.dataset.reassign) {
        // Hand one person's part over to someone else; co-assignees stay on the task.
        const task = TaskManager.getById(sel.dataset.reassign);
        const from = sel.dataset.from;
        if (!task || !sel.value || sel.value === from) return;
        const next = [...new Set((task.assigneeIds || []).map(id => (id === from ? sel.value : id)))];
        const r = TaskManager.update(task.id, { assigneeIds: next });
        if (!r.ok) NotificationManager.showToast('info', r.msg);
      }
      if (sel.id === 'dashboardMember') {
        dashboardMember = sel.value;
        Router.replace('dashboard', sel.value || null);
        renderDashboard();
      }
    });
  }

  async function runAction(action, taskId) {
    let r = { ok: true };
    if (action === 'start') r = TaskManager.moveTask(taskId, 'inprogress');
    if (action === 'complete') r = TaskManager.moveTask(taskId, 'done');
    if (action === 'plan') r = PersonalPlanner.addTaskToDay(taskId);
    if (action === 'unplan') r = PersonalPlanner.removeTaskFromPlan(taskId);
    if (action === 'open') { ModalController.openDetailModal(taskId); return; }
    if (action === 'approve') r = TaskManager.approve(taskId, '');
    if (action === 'submit') {
      const note = await ModalController.prompt({ title: 'Send for review', message: 'Add a short note for your reviewer (optional).', placeholder: 'What did you finish? Anything to check?', okLabel: 'Send for review' });
      if (note === null) return;
      r = TaskManager.submitForReview(taskId, note);
    }
    if (action === 'revise') {
      const note = await ModalController.prompt({ title: 'Request a revision', message: 'Tell the assignee what needs to change. The task moves back to In Progress.', placeholder: 'e.g. Please add the missing error states.', okLabel: 'Request revision', required: true });
      if (note === null) return;
      r = TaskManager.requestRevision(taskId, note);
    }
    if (r && !r.ok) NotificationManager.showToast('info', r.msg);
  }

  function taskRowMeta(t) {
    const project = ProjectManager.getById(t.projectId);
    const overdue = TaskManager.isOverdue(t);
    return `
      <span class="project-pill"><span class="project-dot" style="background:${Utils.safeColor(project?.color)}"></span>${esc(project?.name || '')}</span>
      <span class="task-badge badge-${esc(t.priority)}">${esc(t.priority)}</span>
      ${t.dueDate ? `<span class="${overdue ? 'overdue-text' : 'muted'}">${overdue ? 'Overdue · ' : 'Due '}${Utils.fmtShort(t.dueDate)}</span>` : ''}`;
  }

  /* ═════════ ASSIGNED TO ME ═════════ */
  function renderAssigned() {
    const el = $('viewAssigned');
    bindCommon(el, 'assigned');
    const orgId = AuthManager.getActiveOrgId();
    if (!orgId) { noOrg(el, 'No company tasks yet'); return; }

    const all = TaskManager.getAssignedTo(me(), orgId);
    const groups = {
      active: all.filter(t => t.status === 'todo' || t.status === 'inprogress'),
      review: all.filter(t => t.status === 'inreview'),
      done: all.filter(t => t.status === 'done')
    };
    const list = groups[assignedFilter] || groups.active;
    list.sort((a, b) => (TaskManager.isOverdue(b) - TaskManager.isOverdue(a)) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));

    const rows = list.map(t => {
      const actions = [];
      if (t.status === 'todo' && PermissionGuard.canMoveTask(t, 'inprogress')) actions.push(`<button class="btn btn-ghost btn-sm" data-ws-action="start" data-task-id="${esc(t.id)}">▶ Start</button>`);
      if (t.status === 'inprogress') {
        if (t.requiresApproval && !PermissionGuard.canReview(t)) actions.push(`<button class="btn btn-primary btn-sm" data-ws-action="submit" data-task-id="${esc(t.id)}">📤 Send for review</button>`);
        else if (PermissionGuard.canMoveTask(t, 'done')) actions.push(`<button class="btn btn-primary btn-sm" data-ws-action="complete" data-task-id="${esc(t.id)}">🏁 Complete</button>`);
      }
      if (PersonalPlanner.isPlanned(t.id)) actions.push(`<button class="btn btn-ghost btn-sm" data-ws-action="unplan" data-task-id="${esc(t.id)}" title="${esc(PersonalPlanner.describePlacement(t.id))} · click to remove from your plan">☀ Planned ×</button>`);
      else if (t.status !== 'done') actions.push(`<button class="btn btn-ghost btn-sm" data-ws-action="plan" data-task-id="${esc(t.id)}">☀ Add to today</button>`);
      const lastRevision = t.revisionCount && t.status === 'inprogress'
        ? TaskManager.getComments(t.id).filter(c => c.kind === 'revision').pop() : null;
      const pTitle = t.parentTaskId ? (TaskManager.getById(t.parentTaskId)?.title || t.parentTitle) : '';
      const stats = t.parentTaskId ? null : TaskManager.getChainStats(t.id);
      return `
        <div class="ws-row" data-open-task="${esc(t.id)}">
          <div class="ws-row-main">
            <div class="ws-row-title">${esc(t.title)} ${t.requiresApproval && t.status !== 'done' ? '<span class="card-flag flag-approval">🔒 Approval</span>' : ''}${pTitle ? `<span class="card-flag flag-from">↳ ${esc(pTitle)}</span>` : ''}${stats && stats.total ? `<span class="card-flag">↳ ${stats.done}/${stats.total}</span>` : ''}${PersonalPlanner.isPlanned(t.id) ? '<span class="card-flag flag-today">☀ Planned</span>' : ''}</div>
            <div class="ws-row-meta">${taskRowMeta(t)}<span class="muted">from ${esc(OrgManager.userName(t.assignedBy))}</span>
              <span class="detail-status s-${esc(t.status)}">${TaskManager.STATUS_LABELS[t.status]}</span></div>
            ${lastRevision ? `<div class="ws-note revision">🔁 ${esc(OrgManager.userName(lastRevision.userId))}: ${Utils.linkText(lastRevision.text)}</div>` : ''}
          </div>
          <div class="ws-row-actions">${actions.join('')}</div>
        </div>`;
    }).join('');

    const tab = (key, label) => `<button class="seg-btn${assignedFilter === key ? ' active' : ''}" data-assigned-filter="${key}">${label} <span class="seg-count">${groups[key].length}</span></button>`;
    el.innerHTML = `
      <div class="ws">
        <div class="ws-head">
          <div>
            <h2>Assigned to me</h2>
            <p class="muted">Company tasks from your owner or manager at ${esc(OrgManager.getOrg(orgId)?.name || 'your company')}. Use ☀ to plan them into your private day.</p>
          </div>
          <div class="segmented">${tab('active', 'Active')}${tab('review', 'In review')}${tab('done', 'Done')}</div>
        </div>
        <div class="ws-list">${rows || `<div class="ws-empty">${assignedFilter === 'active' ? '🎉 Nothing on your plate right now.' : 'Nothing here.'}</div>`}</div>
      </div>`;
  }

  /* ═════════ NEEDS REVIEW ═════════ */
  function renderReview() {
    const el = $('viewReview');
    bindCommon(el, 'review');
    const orgId = AuthManager.getActiveOrgId();
    if (!orgId) { noOrg(el, 'Nothing to review'); return; }
    const list = TaskManager.getAwaitingMyReview(orgId).sort((a, b) => (a.submittedAt || '').localeCompare(b.submittedAt || ''));

    const cards = list.map(t => {
      const submit = TaskManager.getComments(t.id).filter(c => c.kind === 'submit').pop();
      const pTitle = t.parentTaskId ? (TaskManager.getById(t.parentTaskId)?.title || t.parentTitle) : '';
      const stats = t.parentTaskId ? null : TaskManager.getChainStats(t.id);
      const chainBadge = pTitle
        ? `<span class="card-flag flag-from">↳ Part of ${esc(pTitle)}</span>`
        : stats && stats.total ? `<span class="card-flag">↳ ${stats.done}/${stats.total} delegated done</span>` : '';
      return `
        <div class="review-card" data-open-task="${esc(t.id)}">
          <div class="review-card-head">
            <div class="assignee-stack">${(t.assigneeIds || []).map(id => Utils.avatar(id, OrgManager.userName(id))).join('')}</div>
            <div class="review-card-who">
              <strong>${esc((t.assigneeIds || []).map(OrgManager.userName).join(', '))}</strong>
              <span class="muted small">sent for review ${t.submittedAt ? Utils.timeAgo(t.submittedAt) : ''}${t.revisionCount ? ` · revision ${t.revisionCount}` : ''}</span>
            </div>
          </div>
          <div class="review-card-title">${esc(t.title)}</div>
          ${chainBadge ? `<div>${chainBadge}</div>` : ''}
          <div class="ws-row-meta">${taskRowMeta(t)}</div>
          ${submit && submit.text ? `<div class="ws-note">“${Utils.linkText(submit.text)}”</div>` : ''}
          <div class="review-card-actions">
            <button class="btn btn-ghost btn-sm" data-ws-action="open" data-task-id="${esc(t.id)}">Open</button>
            <button class="btn btn-ghost btn-sm" data-ws-action="revise" data-task-id="${esc(t.id)}">🔁 Request revision</button>
            <button class="btn btn-primary btn-sm" data-ws-action="approve" data-task-id="${esc(t.id)}">✅ Approve</button>
          </div>
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="ws">
        <div class="ws-head">
          <div>
            <h2>Needs review</h2>
            <p class="muted">Work your team sent for approval. Approving moves it to Done; a revision sends it back to In Progress with your note.</p>
          </div>
        </div>
        <div class="review-grid">${cards || '<div class="ws-empty">✨ Nothing waiting for your approval.</div>'}</div>
      </div>`;
  }

  /* ═════════ WORKLOAD DASHBOARD ═════════ */
  const isOpen = t => t.status !== 'done';
  const finishedAt = t => t.completedAt || t.updatedAt || '';

  /** What each number on the page counts. A day follows the name where one is needed: 'due:2026-12-24'. */
  const COUNTS = {
    open: isOpen,
    active: t => t.status === 'todo' || t.status === 'inprogress',
    todo: t => t.status === 'todo',
    inprogress: t => t.status === 'inprogress',
    review: t => t.status === 'inreview',
    overdue: (t, { today }) => isOpen(t) && !!t.dueDate && t.dueDate < today,
    due: (t, { day }) => isOpen(t) && t.dueDate === day,
    done7: (t, { weekAgo }) => !isOpen(t) && finishedAt(t) >= weekAgo,
    finished: (t, { day }) => !isOpen(t) && Utils.dayStr(new Date(finishedAt(t))) === day
  };

  /** The tasks a number stands for. The numbers are counted with it too, so both always agree. */
  function behind(tasks, show, today = Utils.dayStr()) {
    const [kind, day] = show.split(':');
    if (!Object.hasOwn(COUNTS, kind)) return [];
    const at = { day, today, weekAgo: new Date(Date.now() - 7 * 86400000).toISOString() };
    return tasks.filter(t => COUNTS[kind](t, at));
  }

  const taskCount = n => `${n} task${n === 1 ? '' : 's'}`;
  const dayLabel = day => (day === Utils.dayStr() ? 'Today' : `${Utils.dayName(day)}, ${Utils.fmtShort(day)}`);

  function loadLabel(show) {
    const [kind, day] = show.split(':');
    if (day) return `${kind === 'due' ? 'Due' : 'Finished'} ${dayLabel(day).replace('Today', 'today')}`;
    return { open: 'Open tasks', active: 'Active tasks', todo: 'To Do', inprogress: 'In Progress', review: 'Waiting for review', overdue: 'Overdue', done7: 'Done in 7 days' }[kind];
  }

  /** The company tasks behind the page's numbers: one person's, or everyone's this user looks after. */
  function loadTasks(orgId, memberId) {
    const ids = memberId ? [memberId] : PermissionGuard.visibleMemberIds(orgId);
    return TaskManager.getAll().filter(t => t.orgId === orgId && t.scope === 'org' && (t.assigneeIds || []).some(a => ids.includes(a)));
  }

  /** Attributes of a button that leads from a number to its tasks. `place` tells apart the same number shown twice. */
  function loadAttrs(show, count, memberId, place) {
    const name = `${loadLabel(show)}${memberId ? `, ${OrgManager.userName(memberId)}` : ''}: ${taskCount(count)}`;
    return `type="button" data-load="${esc(show)}" data-load-member="${esc(memberId)}" data-count="${count}" data-focus-key="load-${place}-${esc(show)}-${esc(memberId)}"
      aria-pressed="${loadShow === show && dashboardMember === memberId}" aria-label="${esc(name)}"`;
  }

  /** A number in a table: a button, or plain text when there is nothing behind it. */
  function loadNumber(show, count, memberId, place, inner = count) {
    return count ? `<button class="num-btn" title="${count === 1 ? 'Open this task' : 'List these tasks'}" ${loadAttrs(show, count, memberId, place)}>${inner}</button>` : '0';
  }

  /** From a number to its tasks: the only one opens at once, several are listed; again on the same number goes back. */
  function openLoad(show, memberId) {
    const tasks = behind(loadTasks(AuthManager.getActiveOrgId(), memberId), show);
    if (tasks.length === 1) { ModalController.openDetailModal(tasks[0].id); return; }
    const again = loadShow === show && dashboardMember === memberId;
    listLoad(again ? null : show, memberId);
  }

  function listLoad(show, memberId) {
    loadShow = show;
    dashboardMember = memberId;
    Router.replace('dashboard', memberId || null);
    renderDashboard();
    const heading = $('loadList');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: show ? 'start' : 'nearest' });
  }

  /** Tasks finished on each of the last `days` calendar days, oldest first. */
  function finishedPerDay(tasks, days = 14, today = Utils.dayStr()) {
    const list = Array.from({ length: days }, (_, i) => ({ day: Utils.addDays(today, i - days + 1), count: 0 }));
    const byDay = new Map(list.map(d => [d.day, d]));
    tasks.filter(t => t.status === 'done').forEach(t => {
      const slot = byDay.get(Utils.dayStr(new Date(finishedAt(t))));
      if (slot) slot.count++;
    });
    return list;
  }

  /** Open tasks due on each of the next `days` days; what is already late comes first as one entry. */
  function comingUp(tasks, days = 7, today = Utils.dayStr()) {
    const open = tasks.filter(t => t.status !== 'done' && t.dueDate);
    return [{ day: null, count: open.filter(t => t.dueDate < today).length },
      ...Array.from({ length: days }, (_, i) => {
        const day = Utils.addDays(today, i);
        return { day, count: open.filter(t => t.dueDate === day).length };
      })];
  }

  /** `kind` is what a day's bar counts: 'finished' or 'due'. */
  function barChart(title, note, data, everyLabel, kind) {
    const max = Math.max(1, ...data.map(d => d.count));
    const today = Utils.dayStr();
    const name = d => (d.day === null ? 'Overdue' : dayLabel(d.day));
    const show = d => (d.day === null ? 'overdue' : `${kind}:${d.day}`);
    const bars = data.map((d, i) => `
      <${d.count ? `button ${loadAttrs(show(d), d.count, '', 'bar')}` : 'div aria-hidden="true"'} class="bar-col${d.day === null ? ' late' : ''}" data-tip="${esc(name(d))}: ${taskCount(d.count)}">
        <span class="bar-value">${d.count || ''}</span>
        <span class="bar" style="height:${d.count ? Math.max(4, (d.count / max) * 100) : 0}%"></span>
        <span class="bar-label">${d.day === null ? '⚠ Late' : d.day === today ? 'Today' : (data.length - 1 - i) % everyLabel === 0 ? Utils.dayName(d.day) : ''}</span>
      </${d.count ? 'button' : 'div'}>`).join('');
    return `
      <section class="chart-card">
        <h3>${title}</h3><p class="muted small">${note}</p>
        <div class="bars">${bars}</div>
        <details><summary>Show as a table</summary>
          <table class="data-table"><thead><tr><th>Day</th><th class="num">Tasks</th></tr></thead>
          <tbody>${data.map(d => `<tr><td>${esc(name(d))}</td><td class="num">${loadNumber(show(d), d.count, '', 'day')}</td></tr>`).join('')}</tbody></table>
        </details>
      </section>`;
  }

  function renderDashboard(focusMemberId) {
    const el = $('viewDashboard');
    bindCommon(el, 'dashboard');
    const orgId = AuthManager.getActiveOrgId();
    if (!orgId) { noOrg(el, 'No team yet'); return; }
    if (!PermissionGuard.canSeeManagement(orgId)) { el.innerHTML = '<div class="ws-empty">Only owners and managers can see team workload.</div>'; return; }

    const memberIds = PermissionGuard.visibleMemberIds(orgId);
    if (focusMemberId !== undefined) {
      dashboardMember = (focusMemberId && memberIds.includes(focusMemberId)) ? focusMemberId : '';
      loadShow = null; // arriving here starts with the open tasks
    }
    if (dashboardMember && !memberIds.includes(dashboardMember)) dashboardMember = '';
    const scoped = loadTasks(orgId, '');
    const statsFor = id => {
      const mine = scoped.filter(t => t.assigneeIds.includes(id));
      return Object.fromEntries(['todo', 'inprogress', 'review', 'overdue', 'done7', 'open'].map(show => [show, behind(mine, show).length]));
    };
    const kpi = (show, label, cls = '') => {
      const count = behind(scoped, show).length;
      const inner = `<span class="kpi-label">${label}</span><span class="kpi-value ${cls}">${count}</span>`;
      return count ? `<button class="kpi" title="${count === 1 ? 'Open this task' : 'List these tasks'}" ${loadAttrs(show, count, '', 'kpi')}>${inner}</button>` : `<div class="kpi">${inner}</div>`;
    };

    const done14 = finishedPerDay(scoped);

    const rowsData = memberIds.map(id => ({ id, member: OrgManager.getMember(orgId, id), s: statsFor(id) }))
      .filter(r => r.member);
    const maxOpen = Math.max(1, ...rowsData.map(r => r.s.open));
    const rows = rowsData.map(({ id, member, s }) => {
      const seg = (n, cls) => n ? `<span class="load-seg ${cls}" style="width:${(n / maxOpen) * 100}%" title="${n}"></span>` : '';
      return `
        <tr class="${dashboardMember === id ? 'selected' : ''}">
          <td><div class="member-cell">${Utils.avatar(id, OrgManager.userName(id))}<div><div>${esc(OrgManager.userName(id))}${id === me() ? ' <span class="muted">(me)</span>' : ''}</div><small class="muted">${esc(OrgManager.ROLE_LABELS[member.role])}${member.department ? ' · ' + esc(member.department) : ''}</small></div></div></td>
          <td class="num">${loadNumber('todo', s.todo, id, 'row')}</td><td class="num">${loadNumber('inprogress', s.inprogress, id, 'row')}</td>
          <td class="num">${loadNumber('review', s.review, id, 'row', `<span class="pill review">${s.review}</span>`)}</td>
          <td class="num">${loadNumber('overdue', s.overdue, id, 'row', `<span class="pill overdue">${s.overdue}</span>`)}</td>
          <td class="num">${loadNumber('done7', s.done7, id, 'row')}</td>
          <td class="load-cell"><div class="load-bar">${seg(s.todo, 'todo')}${seg(s.inprogress, 'progress')}${seg(s.review, 'review')}</div><small class="muted">${s.open ? loadNumber('open', s.open, id, 'row', `${s.open} open`) : '0 open'}</small></td>
        </tr>`;
    }).join('');

    const focusList = behind(dashboardMember ? loadTasks(orgId, dashboardMember) : scoped, loadShow || 'open');
    // Finished work newest first; the rest late first, then by due date.
    focusList.sort((a, b) => (isOpen(a) || isOpen(b) ? 0 : finishedAt(b).localeCompare(finishedAt(a))) || (TaskManager.isOverdue(b) - TaskManager.isOverdue(a)) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    const assignable = PermissionGuard.assignableUserIds(orgId);
    // The plain list stops at 40 and says so; a chosen number shows everything it counts.
    const listed = loadShow ? focusList : focusList.slice(0, 40);
    const taskRows = listed.map(t => {
      const editable = isOpen(t) && PermissionGuard.canEditTask(t);
      const ids = t.assigneeIds || [];
      // The person whose part is handed over: the member being viewed, else the first assignee.
      const from = dashboardMember && ids.includes(dashboardMember) ? dashboardMember : ids[0];
      const others = ids.filter(id => id !== from);
      const options = [...new Set([from, ...assignable])].filter(Boolean);
      return `
        <div class="ws-row" data-open-task="${esc(t.id)}">
          <div class="ws-row-main">
            <div class="ws-row-title">${esc(t.title)}</div>
            <div class="ws-row-meta">${taskRowMeta(t)}<span class="detail-status s-${esc(t.status)}">${TaskManager.STATUS_LABELS[t.status]}</span>${isOpen(t) ? '' : `<span class="muted">Finished ${Utils.fmtShort(Utils.dayStr(new Date(finishedAt(t))))}</span>`}</div>
          </div>
          <div class="ws-row-actions">
            ${editable ? `<label class="reassign"><span class="muted small">${others.length ? `Hand over ${esc(OrgManager.userName(from).split(' ')[0])}'s part to` : 'Assignee'}</span>
              <select class="filter-select" data-reassign="${esc(t.id)}" data-from="${esc(from)}">
                ${options.map(id => `<option value="${esc(id)}" ${id === from ? 'selected' : ''}>${esc(OrgManager.userName(id))}</option>`).join('')}
              </select>
              ${others.length ? `<span class="muted small">also: ${esc(others.map(OrgManager.userName).join(', '))}</span>` : ''}</label>`
            : `<span class="muted small">${esc((t.assigneeIds || []).map(OrgManager.userName).join(', '))}</span>`}
          </div>
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="ws">
        <div class="ws-head">
          <div>
            <h2>Team workload</h2>
            <p class="muted">${PermissionGuard.isOwner(orgId) ? 'Everyone in the company.' : 'You and the people on your team.'} Personal plans and private boards are never included.</p>
          </div>
        </div>
        <div class="kpi-grid">
          ${kpi('active', 'Active tasks')}
          ${kpi('review', 'Waiting for review', 'review')}
          ${kpi('overdue', 'Overdue', 'overdue')}
          ${kpi('done7', 'Done in 7 days', 'done')}
        </div>
        <div class="chart-grid">
          ${barChart('Finished, last 14 days', `${done14.reduce((n, d) => n + d.count, 0)} tasks moved to Done`, done14, 2, 'finished')}
          ${barChart('Due in the next 7 days', 'Open tasks by due date', comingUp(scoped), 1, 'due')}
        </div>
        <div class="table-card table-scroll">
          <table class="data-table">
            <thead><tr><th>Member</th><th class="num">To Do</th><th class="num">In Progress</th><th class="num">In Review</th><th class="num">Overdue</th><th class="num">Done 7d</th><th>Load</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="ws-subhead">
          <div class="load-head">
            <h3 id="loadList" tabindex="-1" data-focus-key="load-list">${esc(loadLabel(loadShow || 'open'))} <span class="muted small">${taskCount(focusList.length)}</span></h3>
            ${loadShow ? '<button type="button" class="btn btn-ghost btn-sm" data-load-clear aria-label="Clear: back to the open tasks">× Clear</button>' : ''}
          </div>
          <select class="filter-select" id="dashboardMember">
            <option value="">Everyone</option>
            ${memberIds.map(id => `<option value="${esc(id)}" ${id === dashboardMember ? 'selected' : ''}>${esc(OrgManager.userName(id))}</option>`).join('')}
          </select>
        </div>
        <div class="ws-list">${taskRows || `<div class="ws-empty">${loadShow && loadShow !== 'open' ? 'Nothing here any more.' : 'No open tasks.'}</div>`}</div>
        ${listed.length < focusList.length ? `<p class="load-more muted small">These are the first ${listed.length} of ${focusList.length}.
          <button class="link-btn" ${loadAttrs('open', focusList.length, dashboardMember, 'more')}>Show all ${focusList.length}</button></p>` : ''}
      </div>`;
  }

  return { renderAssigned, renderReview, renderDashboard, finishedPerDay, comingUp, behind };
})();
