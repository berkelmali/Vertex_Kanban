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
        renderDashboard(sel.value);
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
  /** Tasks finished on each of the last `days` calendar days, oldest first. */
  function finishedPerDay(tasks, days = 14, today = Utils.dayStr()) {
    const list = Array.from({ length: days }, (_, i) => ({ day: Utils.addDays(today, i - days + 1), count: 0 }));
    const byDay = new Map(list.map(d => [d.day, d]));
    tasks.filter(t => t.status === 'done').forEach(t => {
      const slot = byDay.get(Utils.dayStr(new Date(t.completedAt || t.updatedAt)));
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

  function barChart(title, note, data, everyLabel) {
    const max = Math.max(1, ...data.map(d => d.count));
    const today = Utils.dayStr();
    const name = d => (d.day === null ? 'Overdue' : d.day === today ? 'Today' : `${Utils.dayName(d.day)}, ${Utils.fmtShort(d.day)}`);
    const tasks = n => `${n} task${n === 1 ? '' : 's'}`;
    const bars = data.map((d, i) => `
      <div class="bar-col${d.day === null ? ' late' : ''}" data-tip="${esc(name(d))}: ${tasks(d.count)}">
        <span class="bar-value">${d.count || ''}</span>
        <span class="bar" style="height:${d.count ? Math.max(4, (d.count / max) * 100) : 0}%"></span>
        <span class="bar-label">${d.day === null ? '⚠ Late' : d.day === today ? 'Today' : (data.length - 1 - i) % everyLabel === 0 ? Utils.dayName(d.day) : ''}</span>
      </div>`).join('');
    return `
      <section class="chart-card">
        <h3>${title}</h3><p class="muted small">${note}</p>
        <div class="bars" aria-hidden="true">${bars}</div>
        <details><summary>Show as a table</summary>
          <table class="data-table"><thead><tr><th>Day</th><th class="num">Tasks</th></tr></thead>
          <tbody>${data.map(d => `<tr><td>${esc(name(d))}</td><td class="num">${d.count}</td></tr>`).join('')}</tbody></table>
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
    }
    if (dashboardMember && !memberIds.includes(dashboardMember)) dashboardMember = '';
    const orgTasks = TaskManager.getAll().filter(t => t.orgId === orgId && t.scope === 'org');
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    const statsFor = id => {
      const mine = orgTasks.filter(t => (t.assigneeIds || []).includes(id));
      return {
        todo: mine.filter(t => t.status === 'todo').length,
        inprogress: mine.filter(t => t.status === 'inprogress').length,
        inreview: mine.filter(t => t.status === 'inreview').length,
        overdue: mine.filter(TaskManager.isOverdue).length,
        done7: mine.filter(t => t.status === 'done' && (t.completedAt || t.updatedAt) >= weekAgo).length,
        open: mine.filter(t => t.status !== 'done')
      };
    };
    const scoped = orgTasks.filter(t => (t.assigneeIds || []).some(a => memberIds.includes(a)));
    const kpi = {
      active: scoped.filter(t => t.status === 'todo' || t.status === 'inprogress').length,
      review: scoped.filter(t => t.status === 'inreview').length,
      overdue: scoped.filter(TaskManager.isOverdue).length,
      done7: scoped.filter(t => t.status === 'done' && (t.completedAt || t.updatedAt) >= weekAgo).length
    };

    const done14 = finishedPerDay(scoped);

    const rowsData = memberIds.map(id => ({ id, member: OrgManager.getMember(orgId, id), s: statsFor(id) }))
      .filter(r => r.member);
    const maxOpen = Math.max(1, ...rowsData.map(r => r.s.open.length));
    const rows = rowsData.map(({ id, member, s }) => {
      const total = s.todo + s.inprogress + s.inreview;
      const seg = (n, cls) => n ? `<span class="load-seg ${cls}" style="width:${(n / maxOpen) * 100}%" title="${n}"></span>` : '';
      return `
        <tr class="${dashboardMember === id ? 'selected' : ''}">
          <td><div class="member-cell">${Utils.avatar(id, OrgManager.userName(id))}<div><div>${esc(OrgManager.userName(id))}${id === me() ? ' <span class="muted">(me)</span>' : ''}</div><small class="muted">${esc(OrgManager.ROLE_LABELS[member.role])}${member.department ? ' · ' + esc(member.department) : ''}</small></div></div></td>
          <td class="num">${s.todo}</td><td class="num">${s.inprogress}</td>
          <td class="num">${s.inreview ? `<span class="pill review">${s.inreview}</span>` : 0}</td>
          <td class="num">${s.overdue ? `<span class="pill overdue">${s.overdue}</span>` : 0}</td>
          <td class="num">${s.done7}</td>
          <td class="load-cell"><div class="load-bar">${seg(s.todo, 'todo')}${seg(s.inprogress, 'progress')}${seg(s.inreview, 'review')}</div><small class="muted">${total} open</small></td>
        </tr>`;
    }).join('');

    const focusList = dashboardMember ? statsFor(dashboardMember).open : scoped.filter(t => t.status !== 'done');
    focusList.sort((a, b) => (TaskManager.isOverdue(b) - TaskManager.isOverdue(a)) || (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    const assignable = PermissionGuard.assignableUserIds(orgId);
    const taskRows = focusList.slice(0, 40).map(t => {
      const editable = PermissionGuard.canEditTask(t);
      const ids = t.assigneeIds || [];
      // The person whose part is handed over: the member being viewed, else the first assignee.
      const from = dashboardMember && ids.includes(dashboardMember) ? dashboardMember : ids[0];
      const others = ids.filter(id => id !== from);
      const options = [...new Set([from, ...assignable])].filter(Boolean);
      return `
        <div class="ws-row" data-open-task="${esc(t.id)}">
          <div class="ws-row-main">
            <div class="ws-row-title">${esc(t.title)}</div>
            <div class="ws-row-meta">${taskRowMeta(t)}<span class="detail-status s-${esc(t.status)}">${TaskManager.STATUS_LABELS[t.status]}</span></div>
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
          <div class="kpi"><div class="kpi-label">Active tasks</div><div class="kpi-value">${kpi.active}</div></div>
          <div class="kpi"><div class="kpi-label">Waiting for review</div><div class="kpi-value review">${kpi.review}</div></div>
          <div class="kpi"><div class="kpi-label">Overdue</div><div class="kpi-value overdue">${kpi.overdue}</div></div>
          <div class="kpi"><div class="kpi-label">Done in 7 days</div><div class="kpi-value done">${kpi.done7}</div></div>
        </div>
        <div class="chart-grid">
          ${barChart('Finished, last 14 days', `${done14.reduce((n, d) => n + d.count, 0)} tasks moved to Done`, done14, 2)}
          ${barChart('Due in the next 7 days', 'Open tasks by due date', comingUp(scoped), 1)}
        </div>
        <div class="table-card table-scroll">
          <table class="data-table">
            <thead><tr><th>Member</th><th class="num">To Do</th><th class="num">In Progress</th><th class="num">In Review</th><th class="num">Overdue</th><th class="num">Done 7d</th><th>Load</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="ws-subhead">
          <h3>Open tasks</h3>
          <select class="filter-select" id="dashboardMember">
            <option value="">Everyone</option>
            ${memberIds.map(id => `<option value="${esc(id)}" ${id === dashboardMember ? 'selected' : ''}>${esc(OrgManager.userName(id))}</option>`).join('')}
          </select>
        </div>
        <div class="ws-list">${taskRows || '<div class="ws-empty">No open tasks.</div>'}</div>
      </div>`;
  }

  return { renderAssigned, renderReview, renderDashboard, finishedPerDay, comingUp };
})();
