/* ═══════════════════════════════════════════
   TASK MANAGER — CRUD, Status Flow, Approval, Comments
   Vertex KANBAN System

   Status flow: todo → inprogress → inreview → done
   'inreview' is used by company projects. When a task has
   requiresApproval, only a reviewer (owner, the assigner, or a
   manager above the assignee) can move it to Done; the assignee
   sends it for review instead.
   ═══════════════════════════════════════════ */

const TaskManager = (() => {
  const STATUS_LABELS = { todo: 'To Do', inprogress: 'In Progress', inreview: 'In Review', done: 'Done' };
  const PRIORITY_LABELS = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
  const STATUSES = ['todo', 'inprogress', 'inreview', 'done'];

  const me = () => AuthManager.getCurrentUser()?.userId;
  const now = () => new Date().toISOString();
  const fail = msg => ({ ok: false, msg });

  /* ── Queries ── */
  function getAll() { return DataStore.all('tasks'); }
  function getById(id) { return id ? DataStore.get('tasks', id) : null; }
  function getVisible() { return getAll().filter(PermissionGuard.canViewTask); }

  function getByProject(projectId) {
    return getAll().filter(t => t.projectId === projectId && PermissionGuard.canViewTask(t));
  }

  function getAssignedTo(userId, orgId) {
    return getAll().filter(t => t.scope === 'org' && (!orgId || t.orgId === orgId) && (t.assigneeIds || []).includes(userId));
  }

  /** Org tasks waiting in review that the current user may approve. */
  function getAwaitingMyReview(orgId) {
    return getAll().filter(t => t.scope === 'org' && t.orgId === orgId && t.status === 'inreview' && PermissionGuard.canReview(t));
  }

  function getChildren(parentId) {
    return getAll()
      .filter(t => t.parentTaskId === parentId && PermissionGuard.canViewTask(t))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  function getChainStats(parentId) {
    const children = getChildren(parentId);
    const total = children.length;
    let todo = 0;
    let inprogress = 0;
    let inreview = 0;
    let done = 0;
    children.forEach(c => {
      if (c.status === 'todo') todo++;
      else if (c.status === 'inprogress') inprogress++;
      else if (c.status === 'inreview') inreview++;
      else if (c.status === 'done') done++;
    });
    return { total, todo, inprogress, inreview, done, open: total - done, allDone: total > 0 && done === total, children };
  }

  function getFamilyIds(taskId) {
    const task = getById(taskId);
    if (!task || !PermissionGuard.canViewTask(task)) {
      return { rootId: taskId, parentVisible: false, childIds: [], ids: new Set() };
    }
    const rootId = task.parentTaskId || task.id;
    const root = getById(rootId);
    const parentVisible = !!(root && PermissionGuard.canViewTask(root));
    const children = getChildren(rootId);
    const childIds = children.map(c => c.id);
    return {
      rootId,
      parentVisible,
      childIds,
      ids: new Set([...(parentVisible ? [root.id] : []), ...childIds])
    };
  }

  function statusesFor(project) {
    return project && project.scope === 'org' ? STATUSES : ['todo', 'inprogress', 'done'];
  }

  /* ── Helpers ── */
  function watchers(task) {
    return [...new Set([...(task.assigneeIds || []), task.assignedBy, task.createdBy].filter(Boolean))];
  }

  /** Who should hear that a task was sent for review. */
  function reviewersToNotify(task) {
    const set = new Set();
    if (task.assignedBy && !(task.assigneeIds || []).includes(task.assignedBy)) set.add(task.assignedBy);
    if (!set.size) {
      (task.assigneeIds || []).forEach(a => {
        const managerId = OrgManager.getMember(task.orgId, a)?.managerId;
        if (managerId) set.add(managerId);
      });
    }
    if (!set.size) {
      const owner = OrgManager.getOrg(task.orgId)?.ownerId;
      if (owner) set.add(owner);
    }
    return [...set];
  }

  function notify(recipients, type, task, text, detail = '') {
    NotificationManager.notify(recipients, { type, taskId: task.id, projectId: task.projectId, orgId: task.orgId, taskTitle: task.title, text, detail });
  }

  function addActivity(taskId, kind, text = '') {
    const task = getById(taskId);
    return DataStore.insert('comments', {
      taskId,
      projectId: task ? task.projectId : null,
      // Company comments are visible to the same people as their task.
      visibleTo: task && task.scope === 'org' ? [...(task.visibleTo || computeVisibleTo(task))] : [],
      userId: me(),
      kind,
      text: String(text || '').trim(),
      createdAt: now()
    });
  }

  /* ── Who may see a company task ──
     The assignees, whoever created / assigned it, the company owner and every
     manager above an assignee. Stored on the task (visibleTo) so the cloud
     security rules and queries can use it; recomputed when assignees or
     reporting lines change. */
  function computeVisibleTo(task) {
    if (!task || task.scope !== 'org') return [];
    const owner = OrgManager.getOrg(task.orgId)?.ownerId;
    const ids = [task.createdBy, task.assignedBy, owner, ...(task.assigneeIds || [])];
    (task.assigneeIds || []).forEach(a => ids.push(...OrgManager.managerChain(task.orgId, a)));
    return [...new Set(ids.filter(Boolean))].sort();
  }

  function sameList(a, b) {
    const x = [...(a || [])].sort();
    const y = [...(b || [])].sort();
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }

  /** Writes a task's visibleTo (and its comments') when it changed. */
  function syncVisibility(task) {
    if (!task || task.scope !== 'org') return;
    const next = computeVisibleTo(task);
    if (!sameList(next, task.visibleTo)) DataStore.update('tasks', task.id, { visibleTo: next });
    DataStore.find('comments', c => c.taskId === task.id && !sameList(c.visibleTo, next))
      .forEach(c => DataStore.update('comments', c.id, { visibleTo: next }));
  }

  /** After reporting lines change: managers gain (or lose) sight of their team's tasks. */
  function refreshOrgVisibility(orgId) {
    getAll().filter(t => t.orgId === orgId && t.scope === 'org').forEach(syncVisibility);
  }

  /** Low-level reassignment used when people leave; keeps visibility in step. */
  function setAssignees(taskId, assigneeIds) {
    // One write with the new visibility: someone leaving may not be allowed a second one.
    const current = getById(taskId);
    const patch = { assigneeIds, updatedAt: now() };
    if (current && current.scope === 'org') patch.visibleTo = computeVisibleTo({ ...current, assigneeIds });
    const task = DataStore.update('tasks', taskId, patch);
    syncVisibility(task);
    return task;
  }

  function cleanAssignees(project, requested, existing = []) {
    if (!project || project.scope === 'personal') return [me()];
    const ids = [...new Set(requested || [])];
    const allowed = PermissionGuard.assignableForProject(project);
    const stillMember = id => project.scope === 'org'
      ? !!OrgManager.getMember(project.orgId, id)
      : !!ProjectManager.roleOf(project, id);
    return ids.filter(id => existing.includes(id) || allowed.includes(id)).filter(stillMember);
  }

  /* ── Create / Update ── */
  function create(data) {
    const project = ProjectManager.getById(data.projectId);
    if (!PermissionGuard.canCreateTaskIn(project)) return fail('You cannot add tasks to this project');
    if (!data.title || !data.title.trim()) return fail('Title is required');
    let parent = null;
    if (data.parentTaskId) {
      parent = getById(data.parentTaskId);
      if (!parent) return fail('Parent task not found');
      if (parent.projectId !== project.id) return fail('Delegated tasks must stay on the same board');
      if (parent.parentTaskId) return fail('Tasks can only be split one level deep');
      if (!PermissionGuard.canDelegate(parent)) return fail('You cannot delegate from this task');
    }
    const assigneeIds = cleanAssignees(project, data.assigneeIds);
    if (!assigneeIds.length) return fail('Pick at least one person you are allowed to assign');

    const isOrg = project.scope === 'org';
    const team = project.scope !== 'personal';
    const u = me();
    const statuses = statusesFor(project);
    const task = {
      projectId: project.id,
      orgId: isOrg ? project.orgId : null,
      scope: project.scope,
      parentTaskId: parent ? parent.id : null,
      parentTitle: parent ? parent.title : '',
      title: data.title.trim(),
      description: (data.description || '').trim(),
      status: statuses.includes(data.status) ? data.status : 'todo',
      priority: PRIORITY_LABELS[data.priority] ? data.priority : 'medium',
      assigneeIds,
      labels: [],
      createdBy: u,
      assignedBy: u,
      requiresApproval: isOrg && !!data.requiresApproval,
      approvedBy: null,
      approvedAt: null,
      submittedAt: null,
      revisionCount: 0,
      dueDate: data.dueDate || '',
      reminder: data.reminder || '',
      createdAt: now(),
      updatedAt: now()
    };
    // Someone who cannot approve their own task starts it no further than review.
    if (task.status === 'done' && task.requiresApproval && !PermissionGuard.canReview(task)) task.status = 'inreview';
    if (task.status === 'done') task.completedAt = now();
    if (task.status === 'inreview') task.submittedAt = now();

    if (isOrg) task.visibleTo = computeVisibleTo(task);
    const saved = DataStore.insert('tasks', task);
    if (team) {
      const detail = saved.parentTitle ? `Part of "${saved.parentTitle}"` : '';
      notify(assigneeIds, 'assigned', saved, 'assigned you', detail);
    }
    if (saved.parentTaskId) {
      addActivity(saved.parentTaskId, 'delegate', saved.title + (team ? ' → ' + assigneeIds.map(OrgManager.userName).join(', ') : ''));
      if (saved.status === 'done') checkParentReady(saved);
    }
    NotificationManager.showToast('created', `Task "${saved.title}" created`);
    return { ok: true, task: saved };
  }

  /** A copy in To Do on the same board. Comments, approval history and the reminder are not copied. */
  function duplicate(id) {
    const task = getById(id);
    if (!task || !PermissionGuard.canViewTask(task)) return fail('Task not found');
    const project = ProjectManager.getById(task.projectId);
    if (!PermissionGuard.canCreateTaskIn(project)) return fail('You cannot add tasks to this project');
    // People you may not assign yourself are left out; with nobody left, the copy is yours.
    const allowed = PermissionGuard.assignableForProject(project);
    const assigneeIds = (task.assigneeIds || []).filter(a => allowed.includes(a));
    const parent = getById(task.parentTaskId);
    return create({
      projectId: task.projectId,
      parentTaskId: parent && PermissionGuard.canDelegate(parent) ? parent.id : null,
      title: `${task.title.slice(0, 133)} (copy)`,
      description: task.description,
      priority: task.priority,
      dueDate: task.dueDate,
      requiresApproval: task.requiresApproval,
      assigneeIds: assigneeIds.length ? assigneeIds : [me()]
    });
  }

  function update(id, data) {
    const task = getById(id);
    if (!task) return fail('Task not found');
    if (!PermissionGuard.canEditTask(task)) return fail('Only the person who assigned this task can change it. Use "Request change" instead.');
    const project = ProjectManager.getById(task.projectId);

    const patch = { updatedAt: now() };
    if (data.title !== undefined) {
      if (!data.title.trim()) return fail('Title is required');
      patch.title = data.title.trim();
    }
    if (data.description !== undefined) patch.description = data.description.trim();
    if (data.priority && PRIORITY_LABELS[data.priority]) patch.priority = data.priority;
    if (data.dueDate !== undefined) patch.dueDate = data.dueDate;
    if (data.reminder !== undefined) patch.reminder = data.reminder;
    if (data.requiresApproval !== undefined && task.scope === 'org') patch.requiresApproval = !!data.requiresApproval;

    let added = [];
    if (data.assigneeIds) {
      const next = cleanAssignees(project, data.assigneeIds, task.assigneeIds || []);
      if (!next.length) return fail('A task needs at least one assignee');
      added = next.filter(a => !(task.assigneeIds || []).includes(a));
      patch.assigneeIds = next;
    }

    let updated = DataStore.update('tasks', id, patch);
    if (patch.title && patch.title !== task.title) {
      getAll().filter(c => c.parentTaskId === id && PermissionGuard.canViewTask(c))
        .forEach(c => DataStore.update('tasks', c.id, { parentTitle: patch.title }));
    }
    if (patch.assigneeIds) { syncVisibility(updated); updated = getById(id); }
    if (task.scope !== 'personal') {
      if (added.length) notify(added, 'assigned', updated, 'assigned you');
      notify(watchers(updated).filter(w => !added.includes(w)), 'updated', updated, 'updated');
    }

    if (data.status && data.status !== task.status) {
      const moved = moveTask(id, data.status, { silent: true });
      if (!moved.ok) return { ok: true, task: getById(id), warning: moved.msg };
    }
    NotificationManager.showToast('updated', `Task "${updated.title}" updated`);
    return { ok: true, task: getById(id) };
  }

  function checkParentReady(childTask) {
    if (!childTask || !childTask.parentTaskId) return;
    const parent = getById(childTask.parentTaskId);
    if (!parent || parent.status === 'done') return;
    // In cloud mode, employees lack sibling tasks in their local Firestore cache.
    if (DataStore.adapterName !== 'local' && parent.scope === 'org' && !(PermissionGuard.canViewTask(parent) && PermissionGuard.isLead(parent.orgId))) return;
    const children = getAll().filter(t => t.parentTaskId === parent.id);
    if (!children.length || children.some(t => t.status !== 'done')) return;
    if (parent.scope !== 'personal') {
      notify(parent.assigneeIds, 'completed', parent, 'all delegated pieces finished for');
    }
    if (PermissionGuard.isAssignee(parent)) {
      NotificationManager.showToast('completed', `All delegated pieces of "${parent.title}" are done!`);
    }
  }

  /* ── Status flow ── */
  function moveTask(id, toStatus, opts = {}) {
    const task = getById(id);
    if (!task) return fail('Task not found');
    if (task.status === toStatus) return { ok: true, task };
    const project = ProjectManager.getById(task.projectId);
    if (!statusesFor(project).includes(toStatus)) return fail('That column is not available on this board');

    if (PermissionGuard.movesIntoReviewInstead(task, toStatus)) {
      const r = submitForReview(id, '');
      if (r.ok) NotificationManager.showToast('info', 'This task needs approval, so it was sent to In Review.');
      return r;
    }
    if (!PermissionGuard.canMoveTask(task, toStatus)) {
      return fail(task.requiresApproval && toStatus === 'done'
        ? 'This task needs approval before it can be marked Done.'
        : 'You cannot move this task.');
    }
    if (toStatus === 'inreview' && PermissionGuard.isAssignee(task) && !PermissionGuard.canReview(task)) {
      return submitForReview(id, '');
    }

    const u = me();
    const patch = { status: toStatus, updatedAt: now() };
    const approving = toStatus === 'done' && task.scope === 'org' && task.requiresApproval && PermissionGuard.canReview(task);
    if (toStatus === 'done') {
      patch.completedAt = now();
      if (approving) { patch.approvedBy = u; patch.approvedAt = now(); }
    }
    if (task.status === 'done' && toStatus !== 'done') {
      patch.completedAt = null; patch.approvedBy = null; patch.approvedAt = null;
    }
    if (toStatus === 'inreview') patch.submittedAt = now();
    const updated = DataStore.update('tasks', id, patch);

    if (task.scope !== 'personal') {
      if (approving) {
        addActivity(id, 'approve', '');
        notify(updated.assigneeIds, 'approved', updated, 'approved');
      } else if (toStatus === 'done' && PermissionGuard.isAssignee(task)) {
        notify([task.assignedBy], 'completed', updated, 'completed');
        notify(watchers(updated).filter(w => w !== task.assignedBy), 'moved', updated, 'moved', `to ${STATUS_LABELS[toStatus]}`);
      } else {
        notify(watchers(updated), 'moved', updated, 'moved', `to ${STATUS_LABELS[toStatus]}`);
      }
    }
    if (toStatus === 'done') checkParentReady(updated);
    if (!opts.silent) NotificationManager.showToast('moved', `"${updated.title}" moved to ${STATUS_LABELS[toStatus]}`);
    return { ok: true, task: updated };
  }

  function submitForReview(id, note) {
    const task = getById(id);
    if (!PermissionGuard.canSubmitForReview(task)) return fail('Only an assignee can send this task for review');
    const updated = DataStore.update('tasks', id, { status: 'inreview', submittedAt: now(), submittedBy: me(), updatedAt: now() });
    addActivity(id, 'submit', note);
    notify(reviewersToNotify(updated), 'submitted', updated, 'sent for review', note);
    NotificationManager.showToast('moved', `"${updated.title}" sent for review`);
    return { ok: true, task: updated };
  }

  function approve(id, note = '') {
    const task = getById(id);
    if (!PermissionGuard.canReview(task)) return fail('You cannot approve this task');
    const updated = DataStore.update('tasks', id, {
      status: 'done', approvedBy: me(), approvedAt: now(), completedAt: now(), updatedAt: now()
    });
    addActivity(id, 'approve', note);
    notify(updated.assigneeIds, 'approved', updated, 'approved', note);
    checkParentReady(updated);
    NotificationManager.showToast('created', `"${updated.title}" approved`);
    return { ok: true, task: updated };
  }

  function requestRevision(id, note) {
    const task = getById(id);
    if (!PermissionGuard.canReview(task)) return fail('You cannot review this task');
    if (!note || !note.trim()) return fail('Explain what needs to change');
    const updated = DataStore.update('tasks', id, {
      status: 'inprogress', approvedBy: null, approvedAt: null, completedAt: null,
      revisionCount: (task.revisionCount || 0) + 1, updatedAt: now()
    });
    addActivity(id, 'revision', note);
    notify(updated.assigneeIds, 'revision', updated, 'requested a revision on', note);
    NotificationManager.showToast('updated', `Revision requested on "${updated.title}"`);
    return { ok: true, task: updated };
  }

  /** An assignee asks the assigner to change something they cannot edit (date, priority, …). */
  function requestChange(id, note) {
    const task = getById(id);
    if (!PermissionGuard.canRequestChange(task)) return fail('You can edit this task directly');
    if (!note || !note.trim()) return fail('Describe the change you need');
    addActivity(id, 'request', note);
    notify([task.assignedBy], 'request', task, 'requested a change on', note);
    NotificationManager.showToast('info', 'Change request sent');
    return { ok: true };
  }

  function addComment(id, text) {
    const task = getById(id);
    if (!PermissionGuard.canComment(task)) return fail('You cannot comment on this task');
    if (!text || !text.trim()) return fail('Write a comment first');
    const comment = addActivity(id, 'comment', text);
    if (task.scope !== 'personal') notify(watchers(task), 'comment', task, 'commented on', text.trim().slice(0, 140));
    return { ok: true, comment };
  }

  function getComments(taskId) {
    return DataStore.find('comments', c => c.taskId === taskId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /* ── Delete ── */
  function deleteTask(id) {
    const task = getById(id);
    if (!task) return fail('Task not found');
    if (!PermissionGuard.canEditTask(task)) return fail('Only the person who assigned this task can delete it');
    getAll().filter(c => c.parentTaskId === id && PermissionGuard.canViewTask(c))
      .forEach(c => DataStore.update('tasks', c.id, { parentTaskId: null, parentTitle: '' }));
    if (task.scope !== 'personal') notify(task.assigneeIds, 'deleted', task, 'deleted');
    DataStore.removeWhere('comments', c => c.taskId === id);
    DataStore.remove('tasks', id);
    NotificationManager.showToast('deleted', `Task "${task.title}" deleted`);
    return { ok: true };
  }

  function deleteByProject(projectId) {
    const ids = getAll().filter(t => t.projectId === projectId).map(t => t.id);
    DataStore.removeWhere('comments', c => ids.includes(c.taskId));
    DataStore.removeWhere('tasks', t => t.projectId === projectId);
  }

  /* ── Dates ── */
  function isOverdue(task) {
    if (!task.dueDate || task.status === 'done') return false;
    const due = Utils.parseDay(task.dueDate);
    return !!due && due < Utils.parseDay(Utils.dayStr());
  }

  function isDueSoon(task) {
    if (!task.dueDate || task.status === 'done') return false;
    const due = Utils.parseDay(task.dueDate);
    const diff = (due - new Date()) / 3600000;
    return diff > 0 && diff <= 24;
  }

  return {
    STATUS_LABELS, PRIORITY_LABELS, STATUSES, statusesFor,
    getAll, getById, getVisible, getByProject, getAssignedTo, getAwaitingMyReview,
    getChildren, getChainStats, getFamilyIds,
    create, duplicate, update, moveTask, submitForReview, approve, requestRevision, requestChange,
    addComment, getComments, deleteTask, deleteByProject, isOverdue, isDueSoon, watchers,
    computeVisibleTo, refreshOrgVisibility, setAssignees
  };
})();
