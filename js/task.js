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

  const COMMENT_MAX = 2000; // firestore.rules refuses longer ones
  const HANDOVER_MAX = 200;
  const REPEATS = { daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month' };

  /* ── Deleted, but can still be undone (personal boards) ──
     The task is hidden at once and really deleted, with its comments, when the Undo toast
     goes away. Until the server has confirmed that, its id waits in localStorage:
       { taskId: { due: when any tab may finish, projectId, version: its updatedAt, comments: how many } }
     So other tabs hide it too, and a page that closes early never leaves it half-deleted. A task
     that was changed or commented on since (on another device) is not deleted but shown again. */
  const UNDO_GRACE = 5 * 60000;
  const trashKey = userId => `vertex_trash:${userId}`;
  const undoable = new Map(); // deleted from this tab: task id → user id
  let trashText = null;
  let trashIds = {};

  function trash(userId = me()) {
    const text = userId ? localStorage.getItem(trashKey(userId)) : null;
    if (text !== trashText) {
      trashText = text;
      try { trashIds = JSON.parse(text) || {}; } catch { trashIds = {}; }
    }
    return trashIds;
  }

  function saveTrash(userId, ids) {
    try {
      if (Object.keys(ids).length) localStorage.setItem(trashKey(userId), JSON.stringify(ids));
      else localStorage.removeItem(trashKey(userId));
      return true;
    } catch { return false; }
  }

  function takeFromTrash(userId, id) {
    const { [id]: _taken, ...rest } = trash(userId);
    undoable.delete(id);
    saveTrash(userId, rest);
  }

  /* ── Queries ── */
  /** Every task in the store, except those deleted a moment ago that can still be undone, and those of a board being deleted. */
  function getAll() {
    const gone = trash();
    const closing = ProjectManager.getClosingIds();
    const all = DataStore.all('tasks');
    return Object.keys(gone).length || closing.length ? all.filter(t => !Object.hasOwn(gone, t.id) && !closing.includes(t.projectId)) : all;
  }
  function getById(id) {
    const task = id && !Object.hasOwn(trash(), id) ? DataStore.get('tasks', id) : null;
    return task && ProjectManager.getClosingIds().includes(task.projectId) ? null : task;
  }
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

  /** Whether someone is still in the task's company, or on its shared board. */
  function stillThere(task, userId) {
    return !!(task.scope === 'org' ? OrgManager.getMember(task.orgId, userId) : ProjectManager.roleOf(ProjectManager.getById(task.projectId), userId));
  }

  /** Who should hear that a task was sent for review: whoever assigned it, else (or once they left) the managers, else the owner. */
  function reviewersToNotify(task) {
    const set = new Set();
    if (task.assignedBy && !(task.assigneeIds || []).includes(task.assignedBy) && stillThere(task, task.assignedBy)) set.add(task.assignedBy);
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

  /** Tasks keep the names of people who left, but news about them (titles, comments, notes) must not follow those people out. */
  function notify(recipients, type, task, text, detail = '') {
    NotificationManager.notify((recipients || []).filter(id => stillThere(task, id)), { type, taskId: task.id, projectId: task.projectId, orgId: task.orgId, taskTitle: task.title, text, detail });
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

  /* ── Repeating tasks (personal and shared boards) ──
     When one is finished, the next opens in To Do with the next due date and takes the repetition
     over; the finished one stays as history. Fields: repeat (a key of REPEATS), repeatDay (the day
     of the month, so the 31st survives February) and repeatOf (the first task of the series).
     On a shared board other people's clients write these too, so they are checked when used. */
  const cleanRepeat = value => (typeof value === 'string' && Object.hasOwn(REPEATS, value) ? value : '');
  const mayRepeat = (project, parentTaskId) => !!project && project.scope !== 'org' && !parentTaskId;
  const isDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const daysBetween = (from, to) => Math.round((Utils.parseDay(to) - Utils.parseDay(from)) / 86400000);

  function repeatDayOf(task) {
    const day = task.repeatDay;
    return Number.isInteger(day) && day >= 1 && day <= 31 ? day : Number(task.dueDate.slice(8));
  }

  /** The first date of the series after the task's due date that has not passed yet, or null. */
  function nextDue(task, today = Utils.dayStr()) {
    const repeat = cleanRepeat(task.repeat);
    if (!repeat || !isDay(task.dueDate) || !Utils.parseDay(task.dueDate)) return null;
    let next;
    if (repeat === 'monthly') {
      const due = Utils.parseDay(task.dueDate);
      const now = Utils.parseDay(today);
      const inMonths = n => {
        const last = new Date(due.getFullYear(), due.getMonth() + n + 1, 0);
        return Utils.dayStr(new Date(last.getFullYear(), last.getMonth(), Math.min(repeatDayOf(task), last.getDate())));
      };
      const n = Math.max(1, (now.getFullYear() - due.getFullYear()) * 12 + now.getMonth() - due.getMonth());
      next = inMonths(n) < today ? inMonths(n + 1) : inMonths(n);
    } else if (repeat === 'weekdays') {
      next = Utils.addDays(task.dueDate, Math.max(1, daysBetween(task.dueDate, today)));
      while ([0, 6].includes(Utils.parseDay(next).getDay())) next = Utils.addDays(next, 1);
    } else {
      const step = { daily: 1, weekly: 7, biweekly: 14 }[repeat];
      next = Utils.addDays(task.dueDate, step * Math.max(1, Math.ceil(daysBetween(task.dueDate, today) / step)));
    }
    return isDay(next) ? next : null;
  }

  /** Opens the task that follows a repeating one, unless it is already there. Returns { task, opened: whether this call made it }, or null when none can come. */
  function openNext(task) {
    const project = ProjectManager.getById(task.projectId);
    const dueDate = mayRepeat(project, task.parentTaskId) && PermissionGuard.canCreateTaskIn(project) ? nextDue(task) : null;
    if (!dueDate) return null;
    const repeatOf = typeof task.repeatOf === 'string' && /^[\w-]{1,64}$/.test(task.repeatOf) ? task.repeatOf : task.id;
    // The same id on every device: two people finishing it at once still get one next task.
    let id = `${repeatOf}_${dueDate}`;
    const there = getById(id);
    if (there && id !== task.id && there.projectId === task.projectId && there.status !== 'done' && cleanRepeat(there.repeat)) return { task: there, opened: false };
    if (DataStore.get('tasks', id)) id = Utils.uid();
    const u = me();
    const assigneeIds = cleanAssignees(project, task.assigneeIds, task.assigneeIds || []);
    const at = now();
    const reminder = typeof task.reminder === 'string' && isDay(task.reminder.slice(0, 10))
      ? Utils.addDays(task.reminder.slice(0, 10), daysBetween(task.dueDate, dueDate)) + task.reminder.slice(10) : '';
    const next = DataStore.insert('tasks', {
      ...task, id, status: 'todo', dueDate, reminder, repeatOf, repeatDay: repeatDayOf(task),
      assigneeIds: assigneeIds.length ? assigneeIds : [u],
      createdBy: u, assignedBy: task.assignedBy && ProjectManager.roleOf(project, task.assignedBy) ? task.assignedBy : u,
      approvedBy: null, approvedAt: null, submittedAt: null, completedAt: null, revisionCount: 0,
      createdAt: at, updatedAt: at
    });
    return { task: next, opened: true };
  }

  /** A finished task whose next one is still missing: someone who may not add tasks (an assigned viewer) finished it. */
  function canRepeatNow(task) {
    return !!task && task.status === 'done' && PermissionGuard.canEditTask(task)
      && PermissionGuard.canCreateTaskIn(ProjectManager.getById(task.projectId))
      && mayRepeat(ProjectManager.getById(task.projectId), task.parentTaskId) && !!nextDue(task);
  }

  function repeatNow(id) {
    const task = getById(id);
    const next = canRepeatNow(task) ? openNext(task)?.task : null;
    if (!next) return fail('There is no next task to open');
    DataStore.update('tasks', id, { repeat: '', updatedAt: now() });
    return { ok: true, task: next, msg: nextText(next).trim() };
  }

  const nextText = next => (next ? ` The next one is due ${Utils.fmtShort(next.dueDate)}.` : '');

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
    const repeat = mayRepeat(project, data.parentTaskId) ? cleanRepeat(data.repeat) : '';
    if (repeat && !data.dueDate) return fail('A repeating task needs a due date');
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
      repeat,
      createdAt: now(),
      updatedAt: now()
    };
    if (repeat) task.repeatDay = repeatDayOf({ dueDate: task.dueDate });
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
    const next = canRepeatNow(saved) ? repeatNow(saved.id).task : null;
    NotificationManager.showToast('created', `Task "${saved.title}" created${next ? '.' + nextText(next) : ''}`);
    return { ok: true, task: getById(saved.id) };
  }

  /** A copy in To Do on the same board. Comments, approval history, the reminder and the repetition are not copied. */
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
    if (data.requiresApproval !== undefined && !data.requiresApproval && task.scope === 'org' && !PermissionGuard.canLiftApproval(task)) {
      return fail('Only someone who can approve this task can switch its approval off');
    }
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

    const repeats = mayRepeat(project, task.parentTaskId);
    const repeat = repeats ? cleanRepeat(data.repeat !== undefined ? data.repeat : task.repeat) : '';
    const due = data.dueDate !== undefined ? data.dueDate : task.dueDate;
    if (repeat && !due) return fail('A repeating task needs a due date');
    if (repeats && data.repeat !== undefined) patch.repeat = repeat;
    if (repeat && (repeat !== task.repeat || due !== task.dueDate)) patch.repeatDay = repeatDayOf({ dueDate: due });

    let added = [];
    if (data.assigneeIds) {
      const next = cleanAssignees(project, data.assigneeIds, task.assigneeIds || []);
      if (!next.length) return fail('A task needs at least one assignee');
      added = next.filter(a => !(task.assigneeIds || []).includes(a));
      patch.assigneeIds = next;
      // In the same write as the people, so it is never theirs without them seeing it. Employees
      // leave it alone while the people stay the same: only a lead may take someone's sight of it.
      if (task.scope === 'org' && (!sameList(next, task.assigneeIds) || PermissionGuard.isLead(task.orgId))) {
        patch.visibleTo = computeVisibleTo({ ...task, assigneeIds: next });
      }
    }

    const updated = DataStore.update('tasks', id, patch);
    if (patch.title && patch.title !== task.title) {
      getAll().filter(c => c.parentTaskId === id && PermissionGuard.canViewTask(c))
        .forEach(c => DataStore.update('tasks', c.id, { parentTitle: patch.title }));
    }
    if (patch.visibleTo) syncVisibility(updated); // its comments follow
    if (task.scope !== 'personal') {
      if (added.length) notify(added, 'assigned', updated, 'assigned you');
      notify(watchers(updated).filter(w => !added.includes(w)), 'updated', updated, 'updated');
    }

    let next = null;
    if (data.status && data.status !== task.status) {
      const moved = moveTask(id, data.status, { silent: true });
      if (!moved.ok) return { ok: true, task: getById(id), warning: moved.msg };
      next = moved.next;
    }
    if (canRepeatNow(getById(id))) next = repeatNow(id).task;
    NotificationManager.showToast('updated', `Task "${updated.title}" updated${next ? '.' + nextText(next) : ''}`);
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
    const { task: next = null, opened: madeNext = false } = (toStatus === 'done' && openNext(task)) || {};
    if (next) patch.repeat = '';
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
    if (opts.silent) return { ok: true, task: updated, next };
    const waiting = toStatus === 'done' && !next && mayRepeat(project, task.parentTaskId) && nextDue(task);
    const message = `"${updated.title}" moved to ${STATUS_LABELS[toStatus]}${next ? '.' + nextText(next) : waiting ? '. An editor of this board can open the next one.' : ''}`;
    if (task.scope !== 'personal') {
      NotificationManager.showToast('moved', message);
      return { ok: true, task: updated };
    }
    const undo = () => {
      const current = getById(id);
      if (me() !== u || !current || current.status !== toStatus) return fail('Nothing to undo: the task has changed since');
      const patch = { status: task.status, completedAt: task.completedAt || null, updatedAt: now() };
      if (next) {
        // The next one goes too if this move made it, unless it is already in use: then the series goes on there.
        const opened = getById(next.id);
        const unused = madeNext && opened && opened.updatedAt === next.updatedAt && !getComments(next.id).length;
        if (unused) DataStore.remove('tasks', next.id);
        if (unused || !opened || !madeNext) patch.repeat = task.repeat;
      }
      DataStore.update('tasks', id, patch);
      return { ok: true, msg: `"${current.title}" is back in ${STATUS_LABELS[task.status]}` };
    };
    NotificationManager.showUndo('moved', message, undo);
    return { ok: true, task: updated, undo };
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
    NotificationManager.showToast('approved', `"${updated.title}" approved`);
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
    notify(stillThere(task, task.assignedBy) ? [task.assignedBy] : reviewersToNotify(task), 'request', task, 'requested a change on', note);
    NotificationManager.showToast('info', 'Change request sent');
    return { ok: true };
  }

  /** saved: whether the comment is stored, or (cloud) a promise of it. Keep the person's text until it is true. */
  function addComment(id, text) {
    const task = getById(id);
    if (!PermissionGuard.canComment(task)) return fail('You cannot comment on this task');
    const body = String(text || '').trim();
    if (!body) return fail('Write a comment first');
    if (body.length > COMMENT_MAX) return fail(`A comment can have up to ${COMMENT_MAX} characters`);
    return say(task, 'comment', body, 'commented on');
  }

  /** One line on a company task about where the work stands, left when closing the day. Returns what addComment does. */
  function addHandover(id, text) {
    const task = getById(id);
    if (!canHandOver(task)) return fail('You cannot leave a handover note on this task');
    const body = String(text || '').replace(/\s+/g, ' ').trim();
    if (!body) return fail('Write a note first');
    if (body.length > HANDOVER_MAX) return fail(`A handover note can have up to ${HANDOVER_MAX} characters`);
    return say(task, 'handover', body, 'left a handover note on');
  }

  /** An open company task you can see. */
  function canHandOver(task) {
    return !!task && task.scope === 'org' && task.status !== 'done' && PermissionGuard.canComment(task);
  }

  function say(task, kind, body, told) {
    const u = me();
    const comment = addActivity(task.id, kind, body);
    // People hear about it only once it is really stored; one that was refused leaves no trace.
    const settled = stored => {
      if (!stored) DataStore.discard('comments', comment.id);
      else if (task.scope !== 'personal' && me() === u) notify(watchers(task), 'comment', task, told, body.slice(0, 200));
      return stored;
    };
    const stored = DataStore.saved('comments', comment.id);
    return { ok: true, comment, saved: typeof stored === 'boolean' ? settled(stored) : stored.then(settled) };
  }

  function getComments(taskId) {
    return DataStore.find('comments', c => c.taskId === taskId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /* ── Delete ── */
  function deleteTask(id) {
    const task = getById(id);
    if (!task) return fail('Task not found');
    if (!PermissionGuard.canDeleteTask(task)) {
      return fail(`Only the person who ${task.scope === 'shared' ? 'added this task or the board owner' : 'assigned this task'} can delete it`);
    }
    const message = `Task "${task.title}" deleted`;
    const u = me();
    if (task.scope === 'personal' && saveTrash(u, {
      ...trash(u), [id]: { due: Date.now() + UNDO_GRACE, projectId: task.projectId, version: task.updatedAt, comments: getComments(id).length }
    })) {
      undoable.set(id, u);
      DataStore.touch('tasks');
      const undo = () => {
        if (!Object.hasOwn(trash(u), id) || !DataStore.get('tasks', id)) return fail('Nothing to undo: the task is already deleted');
        takeFromTrash(u, id);
        DataStore.touch('tasks');
        return { ok: true, msg: `"${task.title}" is back` };
      };
      NotificationManager.showUndo('deleted', message, undo, () => finishDelete(u, id));
      return { ok: true, undo };
    }
    if (task.scope !== 'personal') notify(task.assigneeIds, 'deleted', task, 'deleted');
    erase(id);
    NotificationManager.showToast('deleted', message);
    return { ok: true };
  }

  /** Really deletes a task and its comments; its pieces stay, unlinked. */
  function erase(id) {
    DataStore.find('tasks', c => c.parentTaskId === id && PermissionGuard.canViewTask(c))
      .forEach(c => DataStore.update('tasks', c.id, { parentTaskId: null, parentTitle: '' }));
    DataStore.removeWhere('comments', c => c.taskId === id);
    DataStore.remove('tasks', id);
  }

  /** Finishes one waiting delete of person u, unless the task was used since. The id is forgotten only once the task is certainly gone. */
  function finishDelete(u, id) {
    const entry = trash(u)[id];
    if (!entry || me() !== u) return; // undone, or signed out: finished at the next sign-in
    undoable.delete(id);
    const showAgain = () => { takeFromTrash(u, id); DataStore.touch('tasks'); };
    if (!DataStore.boardLoaded(entry.projectId)) return; // too early to tell: the next check decides
    const task = DataStore.get('tasks', id);
    if (task) {
      if (task.updatedAt !== entry.version || getComments(id).length > entry.comments) {
        showAgain();
        NotificationManager.showToast('info', `"${task.title}" was changed after you deleted it, so it was kept`);
        return;
      }
      if (!PermissionGuard.canEditTask(task)) { showAgain(); return; }
      erase(id);
    }
    const stored = DataStore.saved('tasks', id);
    if (stored === true) takeFromTrash(u, id);
    else if (task && stored) stored.then(done => { if (done) takeFromTrash(u, id); else showAgain(); });
  }

  /** The page closes or the person signs out: their Undo is over, so finish now what this tab deleted. */
  function finishDeletes() {
    const u = me();
    const ids = [...undoable].filter(([id, owner]) => owner === u && Object.hasOwn(trash(u), id)).map(([id]) => id);
    if (!u || !ids.length) return;
    // Due from now on: if the cloud does not hear about it in time, settleDeletes() finishes the job.
    saveTrash(u, { ...trash(u), ...Object.fromEntries(ids.map(id => [id, { ...trash(u)[id], due: 0 }])) });
    ids.forEach(id => finishDelete(u, id));
  }

  /** Finishes deletes whose tab went away before it could. Runs at sign-in and with every reminder check. */
  function settleDeletes() {
    const u = me();
    if (!u) return;
    Object.entries(trash(u)).filter(([, entry]) => !(entry.due > Date.now())).forEach(([id]) => finishDelete(u, id));
  }

  window.addEventListener('pagehide', finishDeletes);
  window.addEventListener('storage', e => { if (e.key && e.key === trashKey(me())) DataStore.touch('tasks'); });

  function deleteByProject(projectId) {
    const ids = DataStore.find('tasks', t => t.projectId === projectId).map(t => t.id);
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
    STATUS_LABELS, PRIORITY_LABELS, STATUSES, REPEATS, COMMENT_MAX, HANDOVER_MAX, statusesFor,
    getAll, getById, getVisible, getByProject, getAssignedTo, getAwaitingMyReview,
    getChildren, getChainStats, getFamilyIds,
    nextDue, repeatOf: task => cleanRepeat(task && task.repeat), canRepeatNow, repeatNow,
    create, duplicate, update, moveTask, submitForReview, approve, requestRevision, requestChange,
    addComment, addHandover, canHandOver, getComments, deleteTask, finishDeletes, settleDeletes, deleteByProject, isOverdue, isDueSoon, watchers,
    computeVisibleTo, refreshOrgVisibility, setAssignees
  };
})();
