/* ═══════════════════════════════════════════
   MODAL CONTROLLER — Task form, Member picker, Task detail,
   Approval actions, Comments, Project form, Dialogs
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const ModalController = (() => {
  let editingTaskId = null;
  let modalProjectId = null;
  let modalParentTaskId = null;
  let selectedAssignees = [];
  let detailTaskId = null;
  let projectScope = 'personal';
  let formAtOpen = '';        // what the task form held when it opened, to notice unsaved changes
  let confirmReturn = null;   // the field to go back to when a question is answered with Cancel

  const $ = id => document.getElementById(id);
  const esc = Utils.esc;
  const me = () => AuthManager.getCurrentUser()?.userId;

  function init() {
    $('taskModalClose').addEventListener('click', leaveTaskModal);
    $('taskModalCancel').addEventListener('click', closeTaskModal);
    $('taskModalSave').addEventListener('click', saveTask);
    $('taskModal').addEventListener('click', e => { if (e.target.id === 'taskModal') leaveTaskModal(); });
    $('taskForm').addEventListener('submit', e => { e.preventDefault(); saveTask(); });

    $('projectModalClose').addEventListener('click', closeProjectModal);
    $('projectModalCancel').addEventListener('click', closeProjectModal);
    $('projectModalSave').addEventListener('click', saveProject);
    $('projectModal').addEventListener('click', e => { if (e.target.id === 'projectModal') closeProjectModal(); });
    $('projectForm').addEventListener('submit', e => { e.preventDefault(); saveProject(); });

    $('detailClose').addEventListener('click', closeDetailModal);
    $('taskDetailModal').addEventListener('click', e => { if (e.target.id === 'taskDetailModal') closeDetailModal(); });

    $('colorPicker').addEventListener('click', e => {
      const dot = e.target.closest('.color-dot');
      if (!dot) return;
      document.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
      dot.classList.add('active');
    });

    $('confirmCancel').addEventListener('click', closeConfirm);
    $('promptCancel').addEventListener('click', () => closePrompt(null));
    $('promptOk').addEventListener('click', submitPrompt);
    $('promptInput').addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.target.classList.contains('single-line'))) {
        e.preventDefault();
        submitPrompt();
      }
    });

    $('handoverCancel').addEventListener('click', () => closeHandover(null));
    $('handoverOk').addEventListener('click', submitHandover);
    $('handoverList').addEventListener('input', e => handoverTyped.set(draftKey(e.target.dataset.taskId), e.target.value));
    $('handoverList').addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      const next = handoverFields()[handoverFields().indexOf(e.target) + 1];
      if (next && !e.ctrlKey && !e.metaKey) next.focus(); else submitHandover();
    });

    initMemberPicker();

    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      if ($('handoverOverlay').classList.contains('active')) { closeHandover(null); return; }
      if ($('promptOverlay').classList.contains('active')) { closePrompt(null); return; }
      if ($('confirmOverlay').classList.contains('active')) { closeConfirm(); return; }
      if (!leaveTaskModal()) return;
      closeProjectModal(); closeDetailModal();
      if (typeof ShareDialog !== 'undefined') ShareDialog.close();
      $('notifPanel').classList.remove('open');
      document.querySelectorAll('.context-menu, .popover-menu').forEach(m => m.remove());
    });
  }

  /* ── Member picker (hierarchy-filtered assignees) ── */
  function pickerProject() { return ProjectManager.getById(modalProjectId); }

  function pickerOptions() {
    const project = pickerProject();
    if (!project || project.scope === 'personal') return [];
    const allowed = new Set(PermissionGuard.assignableForProject(project));
    selectedAssignees.forEach(id => allowed.add(id)); // keep existing assignees visible when editing
    const memberInfo = id => {
      if (project.scope === 'org') {
        const m = OrgManager.getMember(project.orgId, id);
        return m && { role: OrgManager.ROLE_LABELS[m.role], jobTitle: m.jobTitle, department: m.department };
      }
      const r = ProjectManager.roleOf(project, id);
      return r && { role: r === 'owner' ? 'Board owner' : ProjectManager.MEMBER_ROLES[r] };
    };
    return [...allowed]
      .map(id => ({ id, name: OrgManager.userName(id), handle: OrgManager.getUser(id)?.handle, member: memberInfo(id) }))
      .filter(o => o.member)
      .sort((a, b) => (a.id === me() ? -1 : b.id === me() ? 1 : a.name.localeCompare(b.name)));
  }

  function initMemberPicker() {
    const input = $('assigneeInput');
    const wrap = $('assigneeWrap');
    const dropdown = $('assigneeSuggestionsDropdown');

    const open = () => renderPickerDropdown(input.value.trim().toLowerCase());
    input.addEventListener('focus', open);
    input.addEventListener('input', open);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = dropdown.querySelector('.tag-suggestion-item');
        if (first) addAssignee(first.dataset.userId);
      }
      if (e.key === 'Backspace' && !input.value && selectedAssignees.length) {
        selectedAssignees.pop();
        renderTags();
      }
    });
    dropdown.addEventListener('mousedown', e => {
      const item = e.target.closest('.tag-suggestion-item');
      if (!item) return;
      e.preventDefault();
      addAssignee(item.dataset.userId);
    });
    wrap.addEventListener('click', () => input.focus());
    document.addEventListener('click', e => {
      if (!wrap.contains(e.target) && !dropdown.contains(e.target)) dropdown.classList.remove('open');
    });
  }

  function renderPickerDropdown(query) {
    const dropdown = $('assigneeSuggestionsDropdown');
    const project = pickerProject();
    const q = query.replace(/^@/, '');
    const matches = o => [o.name, o.handle, o.member.role, o.member.jobTitle, o.member.department]
      .some(v => v && String(v).toLowerCase().includes(q));
    const options = pickerOptions().filter(o => !selectedAssignees.includes(o.id) && (!q || matches(o)));
    if (!options.length) {
      dropdown.innerHTML = '<div class="tag-suggestion-empty">No one else you can assign</div>';
      dropdown.classList.add('open');
      return;
    }
    dropdown.innerHTML = options.map(o => `
      <div class="tag-suggestion-item" data-user-id="${esc(o.id)}">
        ${Utils.avatar(o.id, o.name, 'task-avatar')}
        <div class="suggestion-text">
          <div>${esc(o.name)}${o.id === me() ? ' <span class="muted">(me)</span>' : ''}</div>
          <small>${o.handle ? '@' + esc(o.handle) + ' · ' : ''}${esc(o.member.role)}${o.member.jobTitle ? ' · ' + esc(o.member.jobTitle) : ''}${o.member.department ? ' · ' + esc(o.member.department) : ''}</small>
        </div>
      </div>`).join('');
    dropdown.classList.toggle('open', !!project);
  }

  function addAssignee(userId) {
    if (!userId || selectedAssignees.includes(userId)) return;
    selectedAssignees.push(userId);
    $('assigneeInput').value = '';
    renderTags();
    renderPickerDropdown('');
  }

  function renderTags() {
    const wrap = $('assigneeWrap');
    const input = $('assigneeInput');
    wrap.querySelectorAll('.assignee-tag').forEach(t => t.remove());
    selectedAssignees.forEach((id, idx) => {
      const tag = document.createElement('span');
      tag.className = 'assignee-tag';
      tag.style.background = Utils.colorFor(id);
      tag.innerHTML = `${esc(OrgManager.userName(id))}<button type="button" aria-label="Remove">×</button>`;
      tag.querySelector('button').addEventListener('click', e => {
        e.stopPropagation();
        selectedAssignees.splice(idx, 1);
        renderTags();
      });
      wrap.insertBefore(tag, input);
    });
    if (selectedAssignees.length) $('assigneeError').classList.remove('show');
  }

  /* ── Task modal ── */
  function openTaskModal(status, taskId, opts = {}) {
    const task = taskId ? TaskManager.getById(taskId) : null;
    if (taskId && !task) return;
    if (task && !PermissionGuard.canEditTask(task)) {
      NotificationManager.showToast('info', 'Only the person who assigned this task can edit it.');
      return;
    }
    let parent = null;
    if (!task && opts && opts.parentTaskId) {
      parent = TaskManager.getById(opts.parentTaskId);
      if (!parent || !PermissionGuard.canDelegate(parent)) {
        NotificationManager.showToast('info', 'You cannot delegate from this task.');
        return;
      }
    }
    const project = ProjectManager.getById(task ? task.projectId : parent ? parent.projectId : ProjectManager.getActive());
    if (!project) { NotificationManager.showToast('info', 'Select a board first.'); return; }
    if (!task && !PermissionGuard.canCreateTaskIn(project)) { NotificationManager.showToast('info', 'You cannot add tasks to this board.'); return; }

    editingTaskId = taskId || null;
    modalProjectId = project.id;
    modalParentTaskId = parent ? parent.id : null;
    const isOrg = project.scope === 'org';
    const team = project.scope !== 'personal';

    // A task may have no date (quick add makes such tasks), so editing one never asks for it.
    $('taskDue').required = !task;
    $('taskDueStar').hidden = !!task;
    $('dueDateError').classList.remove('show');
    $('assigneeError').classList.remove('show');
    document.querySelectorAll('.form-input.invalid').forEach(el => el.classList.remove('invalid'));

    $('taskStatus').innerHTML = TaskManager.statusesFor(project)
      .map(s => `<option value="${s}">${TaskManager.STATUS_LABELS[s]}</option>`).join('');
    const parentName = parent ? parent.title : (task && task.parentTaskId ? (TaskManager.getById(task.parentTaskId)?.title || task.parentTitle) : '');
    const parentPill = parentName ? ` <span class="modal-parent-pill">↳ Part of: ${esc(parentName)}</span>` : '';
    $('taskModalProject').innerHTML = `<span class="project-dot" style="background:${Utils.safeColor(project.color)}"></span>${esc(project.name)} · ${isOrg ? 'Company project' : team ? 'Shared board' : 'Personal board 🔒'}${parentPill}`;
    $('assigneeGroup').style.display = team ? '' : 'none';
    $('approvalGroup').style.display = isOrg ? '' : 'none';
    $('repeatGroup').style.display = isOrg || parent || (task && task.parentTaskId) ? 'none' : '';

    if (task) {
      $('taskModalTitle').textContent = 'Edit Task';
      $('taskModalSave').textContent = 'Save Changes';
      $('taskTitle').value = task.title;
      $('taskDesc').value = task.description || '';
      $('taskPriority').value = task.priority;
      $('taskStatus').value = task.status;
      $('taskDue').value = task.dueDate || '';
      $('taskReminder').value = task.reminder || '';
      $('taskRepeat').value = TaskManager.repeatOf(task);
      $('taskRequiresApproval').checked = !!task.requiresApproval;
      selectedAssignees = [...(task.assigneeIds || [])];
    } else {
      $('taskModalTitle').textContent = parent ? (isOrg ? 'Delegate a Piece' : 'Add Sub-task') : (team ? 'Assign a Task' : 'Create Task');
      $('taskModalSave').textContent = parent ? (isOrg ? 'Delegate Task' : 'Create Sub-task') : 'Create Task';
      $('taskForm').reset();
      $('taskPriority').value = parent ? parent.priority : 'medium';
      $('taskStatus').value = TaskManager.statusesFor(project).includes(status) ? status : 'todo';
      if (parent && parent.dueDate) $('taskDue').value = parent.dueDate;
      const lead = isOrg && PermissionGuard.isLead(project.orgId);
      $('taskRequiresApproval').checked = lead;
      selectedAssignees = (isOrg && !lead) || project.scope === 'shared' ? [me()] : [];
    }

    const locked = isOrg && !!task && !PermissionGuard.canLiftApproval(task);
    $('taskRequiresApproval').disabled = locked;
    $('approvalGroup').title = locked ? 'Only someone who can approve this task can switch this off' : '';

    if (project.scope === 'shared') $('assigneeHint').textContent = 'Anyone on this board can be assigned.';
    if (isOrg) {
      const role = PermissionGuard.roleIn(project.orgId);
      $('assigneeHint').textContent = role === 'owner' ? 'As the owner you can assign anyone in the company.'
        : role === 'manager' ? 'You can assign yourself and people on your team.'
          : 'Employees can only assign tasks to themselves.';
    }
    renderTags();
    formAtOpen = formState();
    $('taskModal').classList.add('active');
    setTimeout(() => { if ($('taskModal').classList.contains('active')) $('taskTitle').focus(); }, 200); // not into a form closed meanwhile
  }

  function formState() {
    return JSON.stringify([
      ...['taskTitle', 'taskDesc', 'taskPriority', 'taskStatus', 'taskDue', 'taskReminder', 'taskRepeat'].map(id => $(id).value),
      $('taskRequiresApproval').checked, selectedAssignees
    ]);
  }

  /** Escape, × or a click outside: closes the form, but asks first when something typed would be lost. Returns false while asking. */
  function leaveTaskModal() {
    if (!$('taskModal').classList.contains('active') || formState() === formAtOpen) { closeTaskModal(); return true; }
    const field = document.activeElement;
    showConfirm('Discard your changes?', 'What you typed in this task is not saved yet.', closeTaskModal, 'Discard');
    confirmReturn = field;
    // The keyboard goes to the safe answer: Enter keeps the text.
    setTimeout(() => { if (confirmReturn === field) $('confirmCancel').focus(); }, 150);
    return false;
  }

  function closeTaskModal() {
    $('taskModal').classList.remove('active');
    $('assigneeSuggestionsDropdown').classList.remove('open');
    editingTaskId = null;
    modalParentTaskId = null;
    selectedAssignees = [];
  }

  function flagInvalid(el, errorId) {
    el.classList.add('invalid');
    if (errorId) $(errorId).classList.add('show');
    setTimeout(() => el.classList.remove('invalid'), 1500);
  }

  function saveTask() {
    const project = pickerProject();
    if (!project) return;
    const isOrg = project.scope === 'org';
    const team = project.scope !== 'personal';
    const titleInput = $('taskTitle');
    const dueInput = $('taskDue');
    let valid = true;
    if (!titleInput.value.trim()) { flagInvalid(titleInput); valid = false; }
    if ((!editingTaskId || $('taskRepeat').value) && !dueInput.value) { flagInvalid(dueInput, 'dueDateError'); valid = false; }
    if (team && !selectedAssignees.length) { flagInvalid($('assigneeWrap'), 'assigneeError'); valid = false; }
    if (!valid) return;

    const data = {
      projectId: project.id,
      title: titleInput.value,
      description: $('taskDesc').value,
      priority: $('taskPriority').value,
      status: $('taskStatus').value,
      dueDate: dueInput.value,
      reminder: $('taskReminder').value,
      repeat: $('taskRepeat').value,
      assigneeIds: team ? [...selectedAssignees] : [me()],
      requiresApproval: isOrg && $('taskRequiresApproval').checked
    };
    if (!editingTaskId && modalParentTaskId) data.parentTaskId = modalParentTaskId;
    const result = editingTaskId ? TaskManager.update(editingTaskId, data) : TaskManager.create(data);
    if (!result.ok) { NotificationManager.showToast('info', result.msg); return; }
    if (result.warning) NotificationManager.showToast('info', result.warning);
    closeTaskModal();
  }

  /* ── Task detail ── */
  const ACTIVITY = {
    comment: { icon: '💬', verb: 'commented' },
    delegate: { icon: '↳', verb: 'delegated a piece' },
    submit: { icon: '📤', verb: 'sent it for review' },
    approve: { icon: '✅', verb: 'approved it' },
    revision: { icon: '🔁', verb: 'requested a revision' },
    request: { icon: '✋', verb: 'requested a change' },
    handover: { icon: '🌙', verb: 'left a handover note' }
  };

  /* ── Comment box ──
     What you type is kept here, per task, until the comment is really stored: redrawing the
     details, closing them, or a refused or unanswered write never loses it. */
  const drafts = new Map(); // "user:task" → { text, state: '' | 'sending' | 'waiting' | 'failed' }
  const draftKey = taskId => `${me()}:${taskId}`;
  const COMMENT_NOTES = {
    waiting: 'Waiting for the connection. Your text stays here until it is saved.',
    failed: 'Not saved. Your text is still here, so you can try again.'
  };

  /** Puts a text that could not be saved elsewhere into a task's comment box, after what is already there. */
  function keepDraft(taskId, text) {
    const old = drafts.get(draftKey(taskId))?.text;
    drafts.set(draftKey(taskId), { text: old ? `${old}\n${text}` : text, state: 'failed' });
    if (detailTaskId === taskId) paintComposer();
  }

  function paintComposer() {
    const input = $('commentInput');
    if (!input) return;
    const { text = '', state = '' } = drafts.get(draftKey(detailTaskId)) || {};
    const sending = state === 'sending' || state === 'waiting';
    const left = TaskManager.COMMENT_MAX - text.trim().length;
    if (input.value !== text) input.value = text;
    input.readOnly = sending;
    input.classList.toggle('invalid', left < 0);
    $('commentPost').disabled = sending || left < 0;
    $('commentPost').textContent = sending ? 'Posting…' : 'Post';
    $('commentCount').textContent = left < 0 ? `${-left} over the limit` : `${left} left`;
    $('commentCount').classList.toggle('over', left < 0);
    $('commentNote').textContent = COMMENT_NOTES[state] || '';
    $('commentNote').classList.toggle('over', state === 'failed');
  }

  async function postComment(taskId) {
    const key = draftKey(taskId);
    const draft = drafts.get(key) || { text: '' };
    if (draft.state === 'sending' || draft.state === 'waiting') return;
    const r = TaskManager.addComment(taskId, draft.text);
    if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
    draft.state = 'sending';
    $('commentInput').blur();
    paintComposer();
    const slow = setTimeout(() => { draft.state = 'waiting'; paintComposer(); }, 5000);
    const stored = await r.saved;
    clearTimeout(slow);
    if (stored) drafts.delete(key);
    else draft.state = 'failed';
    if (isDetailOpen() && detailTaskId === taskId) renderDetail();
  }

  function openDetailModal(taskId) {
    const task = TaskManager.getById(taskId);
    if (!task || !PermissionGuard.canViewTask(task)) {
      NotificationManager.showToast('info', 'This task is no longer available.');
      return;
    }
    detailTaskId = taskId;
    renderDetail();
    $('taskDetailModal').classList.add('active');
  }

  function isDetailOpen() { return $('taskDetailModal').classList.contains('active'); }

  function refreshDetail() {
    if (!isDetailOpen() || !detailTaskId) return;
    const task = TaskManager.getById(detailTaskId);
    if (!task || !PermissionGuard.canViewTask(task)) { closeDetailModal(); return; }
    renderDetail();
  }

  function renderDetail() {
    const task = TaskManager.getById(detailTaskId);
    if (!task) return;
    const project = ProjectManager.getById(task.projectId);
    const isOrg = task.scope === 'org';
    const team = task.scope !== 'personal';
    const overdue = TaskManager.isOverdue(task);
    const people = ids => (ids || []).map(id => `<span class="person-chip">${Utils.avatar(id, OrgManager.userName(id))}${esc(OrgManager.userName(id))}</span>`).join('');

    let approvalHtml = '';
    if (isOrg) {
      if (task.approvedBy) approvalHtml = `<span class="detail-status s-done">✓ Approved by ${esc(OrgManager.userName(task.approvedBy))}</span> <span class="muted">${Utils.fmtDate(task.approvedAt)}</span>`;
      else if (task.requiresApproval) approvalHtml = `<span class="detail-status s-inreview">🔒 Required before Done</span>`;
      else approvalHtml = '<span class="muted">Not required</span>';
    }

    let parentHtml = '';
    if (task.parentTaskId) {
      const parent = TaskManager.getById(task.parentTaskId);
      if (parent && PermissionGuard.canViewTask(parent)) {
        parentHtml = `<button type="button" class="parent-link" data-open-chain-task="${esc(parent.id)}">↳ Part of <strong>${esc(parent.title)}</strong> <span class="detail-status s-${esc(parent.status)}">${TaskManager.STATUS_LABELS[parent.status]}</span></button>`;
      } else {
        parentHtml = `<div class="parent-context">↳ Part of <strong>${esc(task.parentTitle || 'Parent task')}</strong></div>`;
      }
    }

    let chainHtml = '';
    if (!task.parentTaskId) {
      const stats = TaskManager.getChainStats(task.id);
      const canDel = PermissionGuard.canDelegate(task);
      if (stats.total > 0 || canDel) {
        const pct = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;
        const rows = stats.children.map(c => {
          const avatars = team && (c.assigneeIds || []).length
            ? `<div class="assignee-stack">${(c.assigneeIds || []).slice(0, 2).map(id => Utils.avatar(id, OrgManager.userName(id))).join('')}</div>`
            : '';
          return `
            <button type="button" class="chain-child-row" data-open-chain-task="${esc(c.id)}">
              <span class="chain-dot s-${esc(c.status)}"></span>
              <span class="chain-child-title">${esc(c.title)}</span>
              ${avatars}
              ${c.dueDate ? `<span class="muted small">${Utils.fmtShort(c.dueDate)}</span>` : ''}
              <span class="detail-status s-${esc(c.status)}">${TaskManager.STATUS_LABELS[c.status]}</span>
            </button>`;
        }).join('');
        chainHtml = `
          <div class="chain-section">
            <div class="chain-head">
              <div class="activity-title">${isOrg ? 'Delegated work' : 'Sub-tasks'} (${stats.done}/${stats.total})</div>
              ${canDel ? `<button type="button" class="btn btn-ghost btn-sm" id="detailDelegateBtn">↳ ${isOrg ? 'Delegate a piece' : 'Add sub-task'}</button>` : ''}
            </div>
            ${stats.total ? `<div class="chain-progress-bar"><span style="width:${pct}%"></span></div>` : ''}
            ${stats.total ? `<div class="chain-child-list">${rows}</div>` : `<div class="muted small">${isOrg ? 'Break this task into pieces and assign them down your team.' : 'Break this task into smaller sub-tasks.'}</div>`}
          </div>`;
      }
    }

    const activity = TaskManager.getComments(task.id);
    const activityHtml = activity.length ? activity.map(c => {
      const meta = ACTIVITY[c.kind] || ACTIVITY.comment;
      return `
        <div class="activity-item kind-${esc(c.kind)}">
          ${Utils.avatar(c.userId, OrgManager.userName(c.userId))}
          <div class="activity-body">
            <div class="activity-head"><strong>${esc(OrgManager.userName(c.userId))}</strong> ${c.kind === 'comment' ? '' : `<span class="activity-verb">${meta.icon} ${meta.verb}</span>`}<span class="muted"> · ${Utils.timeAgo(c.createdAt)}</span></div>
            ${c.text ? `<div class="activity-text">${Utils.linkText(c.text)}</div>` : ''}
          </div>
        </div>`;
    }).join('') : '<div class="muted activity-empty">No activity yet.</div>';

    $('detailTitle').textContent = task.title;
    $('detailBody').innerHTML = `
      <div class="detail-project"><span class="project-dot" style="background:${Utils.safeColor(project?.color)}"></span>${esc(project?.name || 'Unknown project')} <span class="scope-badge ${esc(task.scope)}">${isOrg ? 'Company' : team ? 'Shared' : 'Personal 🔒'}</span></div>
      ${parentHtml}
      ${task.description ? `<div class="detail-row"><div class="detail-label">Description</div><div class="detail-value desc">${Utils.linkText(task.description)}</div></div>` : ''}
      <div class="detail-row"><div class="detail-label">Status</div><div class="detail-value"><span class="detail-status s-${esc(task.status)}">${TaskManager.STATUS_LABELS[task.status]}</span>${task.revisionCount ? ` <span class="card-flag flag-revision">↻ Revision ${task.revisionCount}</span>` : ''}</div></div>
      <div class="detail-row"><div class="detail-label">Priority</div><div class="detail-value"><span class="task-badge badge-${esc(task.priority)}">${TaskManager.PRIORITY_LABELS[task.priority]}</span></div></div>
      ${team ? `<div class="detail-row"><div class="detail-label">Assignees</div><div class="detail-value people">${people(task.assigneeIds)}</div></div>
      <div class="detail-row"><div class="detail-label">Assigned by</div><div class="detail-value people">${people([task.assignedBy])}</div></div>` : ''}
      ${isOrg ? `<div class="detail-row"><div class="detail-label">Approval</div><div class="detail-value">${approvalHtml}</div></div>` : ''}
      ${task.labels && task.labels.length ? `<div class="detail-row"><div class="detail-label">Labels</div><div class="detail-value">${task.labels.map(l => `<span class="card-flag">${esc(l)}</span>`).join(' ')}</div></div>` : ''}
      ${task.dueDate ? `<div class="detail-row"><div class="detail-label">Due Date</div><div class="detail-value${overdue ? ' overdue-text' : ''}">${Utils.fmtDate(task.dueDate)}${overdue ? ' (Overdue!)' : ''}</div></div>` : ''}
      ${task.reminder ? `<div class="detail-row"><div class="detail-label">Reminder</div><div class="detail-value">${Utils.fmtDateTime(task.reminder)}</div></div>` : ''}
      ${TaskManager.repeatOf(task) ? `<div class="detail-row"><div class="detail-label">Repeats</div><div class="detail-value">🔁 ${TaskManager.REPEATS[TaskManager.repeatOf(task)]}</div></div>` : ''}
      ${PersonalPlanner.isPlanned(task.id) ? `<div class="detail-row"><div class="detail-label">My plan</div><div class="detail-value">☀ ${esc(PersonalPlanner.describePlacement(task.id))} <span class="muted">(only you see this)</span></div></div>` : ''}
      <div class="detail-row"><div class="detail-label">Created</div><div class="detail-value muted small">By ${esc(OrgManager.userName(task.createdBy))} · ${Utils.fmtDate(task.createdAt)}</div></div>
      ${chainHtml}
      <div class="activity">
        <div class="activity-title">Activity & comments</div>
        <div class="activity-list">${activityHtml}</div>
        ${PermissionGuard.canComment(task) ? `
        <div class="activity-composer">
          <textarea class="form-input" id="commentInput" rows="2" aria-describedby="commentCount" placeholder="${team ? 'Add a progress note or comment…' : 'Add a note…'}"></textarea>
          <button class="btn btn-primary btn-sm" id="commentPost">Post</button>
        </div>
        <div class="composer-foot"><span id="commentNote" role="status"></span><span id="commentCount"></span></div>` : ''}
      </div>`;

    $('detailBody').querySelectorAll('[data-open-chain-task]').forEach(btn => {
      btn.addEventListener('click', () => openDetailModal(btn.dataset.openChainTask));
    });
    const delBtn = $('detailDelegateBtn');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        closeDetailModal();
        openTaskModal('todo', null, { parentTaskId: task.id });
      });
    }

    const post = $('commentPost');
    if (post) {
      const input = $('commentInput');
      paintComposer();
      input.addEventListener('input', () => {
        drafts.set(draftKey(task.id), { text: input.value, state: '' });
        paintComposer();
      });
      post.addEventListener('click', () => postComment(task.id));
    }
    renderDetailActions(task);
  }

  function renderDetailActions(task) {
    const footer = $('detailFooter');
    const isOrg = task.scope === 'org';
    const canReview = PermissionGuard.canReview(task);
    const buttons = [];
    const add = (id, label, cls, handler) => buttons.push({ id, label, cls, handler });

    if (PermissionGuard.canDeleteTask(task)) {
      add('delete', '🗑️ Delete', 'btn-danger btn-sm push-left', () => {
        showConfirm('Delete Task', deleteQuestion(task), () => {
          const r = TaskManager.deleteTask(task.id);
          if (!r.ok) NotificationManager.showToast('info', r.msg);
          closeDetailModal();
        });
      });
    }
    if (PermissionGuard.canEditTask(task)) {
      add('edit', '✏️ Edit', 'btn-ghost', () => { closeDetailModal(); openTaskModal(null, task.id); });
    }
    if (TaskManager.canRepeatNow(task)) {
      add('repeat', '🔁 Open the next one', 'btn-primary', () => {
        const r = TaskManager.repeatNow(task.id);
        NotificationManager.showToast(r.ok ? 'created' : 'info', r.msg);
        renderDetail();
      });
    }
    if (PermissionGuard.canRequestChange(task)) {
      add('request', '✋ Request change', 'btn-ghost', async () => {
        const note = await prompt({ title: 'Request a change', message: 'Ask the person who assigned this task to change the due date, priority or scope.', placeholder: 'e.g. Could we move the deadline to Friday? The API is not ready yet.', okLabel: 'Send request', required: true });
        if (note === null) return;
        const r = TaskManager.requestChange(task.id, note);
        if (!r.ok) NotificationManager.showToast('info', r.msg);
        renderDetail();
      });
    }
    if ((task.scope === 'personal' || PermissionGuard.isAssignee(task)) && task.status !== 'done' && !PersonalPlanner.isPlanned(task.id)) {
      add('plan', '☀ Add to today', 'btn-ghost', () => {
        const r = PersonalPlanner.addTaskToDay(task.id);
        if (!r.ok) NotificationManager.showToast('info', r.msg);
        renderDetail();
      });
    } else if (PersonalPlanner.isPlanned(task.id)) {
      add('unplan', '☀ Remove from my plan', 'btn-ghost', () => {
        const r = PersonalPlanner.removeTaskFromPlan(task.id);
        if (!r.ok) NotificationManager.showToast('info', r.msg);
        renderDetail();
      });
    }
    if (task.status === 'todo' && PermissionGuard.canMoveTask(task, 'inprogress')) {
      add('start', '▶ Start', 'btn-ghost', () => runMove(task.id, 'inprogress'));
    }
    if (isOrg && PermissionGuard.canSubmitForReview(task) && !canReview && task.status !== 'todo') {
      add('submit', '📤 Send for review', 'btn-primary', async () => {
        const openCount = TaskManager.getChainStats(task.id).open;
        const doSubmit = async () => {
          const note = await prompt({ title: 'Send for review', message: 'Add a short note for your reviewer (optional).', placeholder: 'What did you finish? Anything to check?', okLabel: 'Send for review' });
          if (note === null) return;
          const r = TaskManager.submitForReview(task.id, note);
          if (!r.ok) NotificationManager.showToast('info', r.msg);
        };
        if (openCount > 0) {
          showConfirm('Delegated pieces still open', `${openCount} delegated piece${openCount === 1 ? ' is' : 's are'} still open. Continue anyway?`, doSubmit, 'Continue', 'primary');
        } else {
          await doSubmit();
        }
      });
    }
    if (task.status === 'inreview' && canReview) {
      add('revise', '🔁 Request revision', 'btn-ghost', async () => {
        const note = await prompt({ title: 'Request a revision', message: 'Tell the assignee what needs to change. The task moves back to In Progress.', placeholder: 'e.g. The mobile layout breaks below 380px.', okLabel: 'Request revision', required: true });
        if (note === null) return;
        const r = TaskManager.requestRevision(task.id, note);
        if (!r.ok) NotificationManager.showToast('info', r.msg);
      });
      add('approve', '✅ Approve', 'btn-primary', () => {
        const r = TaskManager.approve(task.id, '');
        if (!r.ok) NotificationManager.showToast('info', r.msg);
      });
    } else if (task.status !== 'done' && task.status !== 'todo' && PermissionGuard.canMoveTask(task, 'done') && !(isOrg && task.requiresApproval && !canReview)) {
      add('complete', '🏁 Complete', 'btn-primary', () => {
        const openCount = TaskManager.getChainStats(task.id).open;
        if (openCount > 0) {
          showConfirm('Delegated pieces still open', `${openCount} delegated piece${openCount === 1 ? ' is' : 's are'} still open. Continue anyway?`, () => runMove(task.id, 'done'), 'Continue', 'primary');
        } else {
          runMove(task.id, 'done');
        }
      });
    }
    add('close', 'Close', buttons.some(b => b.cls.includes('btn-primary')) ? 'btn-ghost' : 'btn-primary', closeDetailModal);

    footer.innerHTML = buttons.map(b => `<button class="btn ${b.cls}" data-detail-action="${b.id}">${b.label}</button>`).join('');
    buttons.forEach(b => footer.querySelector(`[data-detail-action="${b.id}"]`).addEventListener('click', b.handler));
  }

  function runMove(taskId, status) {
    const r = TaskManager.moveTask(taskId, status);
    if (!r.ok) NotificationManager.showToast('info', r.msg);
  }

  function closeDetailModal() {
    $('taskDetailModal').classList.remove('active');
    detailTaskId = null;
  }

  /* ── Project modal ── */
  function openProjectModal(scope = 'personal') {
    const orgId = AuthManager.getActiveOrgId();
    if (scope === 'org' && !PermissionGuard.canCreateProject('org', orgId)) {
      NotificationManager.showToast('info', 'Only owners and managers can create company projects.');
      return;
    }
    projectScope = scope;
    $('projectForm').reset();
    $('projectModalTitle').textContent = { org: 'New Company Project', shared: 'New Shared Board' }[scope] || 'New Personal Board';
    $('projectModalScope').textContent = {
      org: `Visible to members of ${OrgManager.getOrg(orgId)?.name || 'your company'}. Each person sees the tasks their role allows.`,
      shared: 'Invite people by Vertex ID or with a link once it is created. No company needed.'
    }[scope] || 'Private: only you can see this board and its tasks.';
    document.querySelectorAll('.color-dot').forEach((d, i) => d.classList.toggle('active', i === ({ org: 2, shared: 6 }[scope] || 0)));
    $('projectModal').classList.add('active');
    setTimeout(() => $('projectName').focus(), 200);
  }

  function closeProjectModal() { $('projectModal').classList.remove('active'); }

  function saveProject() {
    const nameInput = $('projectName');
    if (!nameInput.value.trim()) { flagInvalid(nameInput); return; }
    const result = ProjectManager.create({
      name: nameInput.value,
      description: $('projectDesc').value,
      color: document.querySelector('.color-dot.active')?.dataset.color || '#1a8a7d',
      scope: projectScope,
      orgId: projectScope === 'org' ? AuthManager.getActiveOrgId() : null
    });
    if (!result.ok) { NotificationManager.showToast('info', result.msg); return; }
    closeProjectModal();
    Router.go('board', result.project.id);
    if (result.project.scope === 'shared') ShareDialog.open(result.project.id);
  }

  /* ── Confirm ── */
  let confirmCb = null;
  /** tone: 'danger' (red button) or 'primary' (for positive actions such as accepting an invite). */
  function showConfirm(title, message, cb, okLabel = 'Delete', tone = 'danger') {
    $('confirmTitle').textContent = title;
    $('confirmMsg').textContent = message;
    $('confirmOk').textContent = okLabel;
    $('confirmOk').className = `btn ${tone === 'primary' ? 'btn-primary' : 'btn-danger'}`;
    confirmCb = cb;
    $('confirmOverlay').classList.add('active');
    $('confirmOk').onclick = () => { const fn = confirmCb; closeConfirm(); if (fn) fn(); };
  }
  function deleteQuestion(task) {
    const series = task.status !== 'done' && TaskManager.repeatOf(task) ? 'It will not repeat any more. ' : '';
    return `Delete "${task.title}"? ${series}${task.scope === 'personal' ? 'You can undo it for a few seconds.' : 'This cannot be undone.'}`;
  }
  function closeConfirm() {
    $('confirmOverlay').classList.remove('active');
    confirmCb = null;
    const field = confirmReturn;
    confirmReturn = null;
    if (field) field.focus();
  }

  /* ── Prompt (returns a Promise<string|null>) ── */
  let promptResolve = null;
  let promptRequired = false;

  function prompt({ title, message = '', placeholder = '', okLabel = 'OK', required = false, value = '', multiline = true }) {
    if (promptResolve) promptResolve(null);
    $('promptTitle').textContent = title;
    $('promptMsg').textContent = message;
    $('promptMsg').style.display = message ? '' : 'none';
    $('promptOk').textContent = okLabel;
    const input = $('promptInput');
    input.value = value;
    input.placeholder = placeholder;
    input.rows = multiline ? 3 : 1;
    input.classList.toggle('single-line', !multiline);
    $('promptError').classList.remove('show');
    promptRequired = required;
    $('promptOverlay').classList.add('active');
    setTimeout(() => input.focus(), 150);
    return new Promise(resolve => { promptResolve = resolve; });
  }

  function submitPrompt() {
    const value = $('promptInput').value.trim();
    if (promptRequired && !value) { $('promptError').classList.add('show'); flagInvalid($('promptInput')); return; }
    closePrompt(value);
  }

  function closePrompt(value) {
    $('promptOverlay').classList.remove('active');
    const resolve = promptResolve;
    promptResolve = null;
    if (resolve) resolve(value);
  }

  /* ── Handover notes (closing the day) ── */
  let handoverResolve = null;
  const handoverTyped = new Map(); // draftKey(taskId) → text, so cancelling loses nothing
  const handoverFields = () => [...$('handoverList').querySelectorAll('.form-input')];

  /** Asks for one optional line per task. Resolves with the filled ones [{ taskId, text }], or null when cancelled. */
  function askHandover(tasks) {
    if (handoverResolve) closeHandover(null);
    $('handoverList').innerHTML = tasks.map(t => `
      <label class="handover-row"><strong>${esc(t.title)}</strong> <span class="muted small">${esc(ProjectManager.getById(t.projectId)?.name || '')}</span>
        <input class="form-input" type="text" data-task-id="${esc(t.id)}" maxlength="${TaskManager.HANDOVER_MAX}" value="${esc(handoverTyped.get(draftKey(t.id)) || '')}" placeholder="e.g. API done, to be tested tomorrow at 11:00" autocomplete="off">
      </label>`).join('');
    $('handoverOverlay').classList.add('active');
    handoverFields()[0]?.focus();
    return new Promise(resolve => { handoverResolve = resolve; });
  }

  function submitHandover() {
    const notes = handoverFields().map(f => ({ taskId: f.dataset.taskId, text: f.value.trim() }));
    notes.forEach(n => handoverTyped.delete(draftKey(n.taskId)));
    closeHandover(notes.filter(n => n.text));
  }

  function closeHandover(notes) {
    $('handoverOverlay').classList.remove('active');
    const resolve = handoverResolve;
    handoverResolve = null;
    if (resolve) resolve(notes);
  }

  return {
    init, keepDraft, askHandover, openTaskModal, closeTaskModal, openProjectModal, closeProjectModal, openDetailModal, closeDetailModal,
    refreshDetail, isDetailOpen, showConfirm, deleteQuestion, prompt
  };
})();
