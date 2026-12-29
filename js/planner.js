/* ═══════════════════════════════════════════
   PERSONAL PLANNER — Today (Top 3, Time blocks, To-dos, Notes)
   and Week calendar
   Vertex KANBAN System

   Plans belong to one user and are never shown to anyone else,
   bosses included. A block can link to a company task: the task's
   status stays in sync with the company board, while the block,
   its time and the notes stay private.
   ═══════════════════════════════════════════ */

const PersonalPlanner = (() => {
  const FIRST_HOUR = 8;
  const LAST_HOUR = 21; // last block starts 21:00, day ends 22:00
  const esc = Utils.esc;
  const $ = id => document.getElementById(id);
  const me = () => AuthManager.getCurrentUser()?.userId;

  let todayBound = false;
  let weekBound = false;
  let currentDate = Utils.dayStr();
  let currentWeek = Utils.dayStr();

  /* ── Plan storage ── */
  function planId(date, userId = me()) { return `${userId}_${date}`; }

  function emptyPlan(date) {
    return { id: planId(date), userId: me(), date, top: [null, null, null], blocks: [], todos: [], notes: '' };
  }

  function getPlan(date) {
    const stored = DataStore.get('plans', planId(date));
    if (!stored || !PermissionGuard.canViewPlan(stored)) return emptyPlan(date);
    return {
      ...emptyPlan(date), ...stored,
      top: [0, 1, 2].map(i => (stored.top || [])[i] || null),
      blocks: [...(stored.blocks || [])],
      todos: [...(stored.todos || [])]
    };
  }

  function savePlan(plan) {
    if (plan.userId !== me()) return;
    DataStore.put('plans', { ...plan, updatedAt: new Date().toISOString() });
  }

  function myFuturePlans() {
    const u = me();
    const today = Utils.dayStr();
    return DataStore.find('plans', p => p.userId === u && p.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  }

  function isPlanned(taskId) {
    return myFuturePlans().some(p => (p.blocks || []).some(b => b.taskId === taskId) || (p.top || []).some(t => t && t.taskId === taskId));
  }

  function describePlacement(taskId) {
    const today = Utils.dayStr();
    for (const p of myFuturePlans()) {
      const when = p.date === today ? 'Today' : Utils.fmtDayLong(p.date);
      const block = (p.blocks || []).find(b => b.taskId === taskId);
      if (block) return `${when} at ${Utils.hourLabel(block.hour)}`;
      if ((p.top || []).some(t => t && t.taskId === taskId)) return `${when} · Top 3 focus`;
    }
    return '';
  }

  function nextFreeHour(plan, date) {
    const isToday = date === Utils.dayStr();
    const start = isToday ? Math.min(LAST_HOUR, Math.max(FIRST_HOUR, new Date().getHours() + 1)) : FIRST_HOUR;
    const taken = new Set(plan.blocks.map(b => b.hour));
    for (let h = start; h <= LAST_HOUR; h++) if (!taken.has(h)) return h;
    for (let h = FIRST_HOUR; h < start; h++) if (!taken.has(h)) return h;
    return start;
  }

  function canPlanTask(task) {
    if (!task || !PermissionGuard.canViewTask(task)) return false;
    return task.scope === 'personal' ? PermissionGuard.ownsPersonalTask(task) : PermissionGuard.isAssignee(task);
  }

  /* ── Undo ──
     Every change below returns an undo that reverses only that change, on the
     day it was made, so anything else edited in the plan meanwhile is kept.
     An undo runs once; it never touches another person's plan. */

  /** Applies fn to the signed-in person's plan for date; fn returns false when nothing changed. */
  function editPlan(date, fn) {
    const plan = getPlan(date);
    if (plan.userId !== me() || fn(plan) === false) return false;
    savePlan(plan);
    return true;
  }

  function undoOnce(fn, doneMsg) {
    let used = false;
    return () => {
      if (used) return { ok: false, msg: 'Already undone' };
      used = true;
      return fn() ? { ok: true, msg: doneMsg } : { ok: false, msg: 'Nothing to undo: the plan has changed since' };
    };
  }

  const whenLabel = date => (date === Utils.dayStr() ? 'today' : Utils.fmtShort(date));

  /** "Add to my plan" bridge from a board/assigned task into the private timeline. */
  function addTaskToDay(taskId, date = Utils.dayStr(), hour = null, { silent = false } = {}) {
    const task = TaskManager.getById(taskId);
    if (!canPlanTask(task)) return { ok: false, msg: 'You can only plan tasks that are assigned to you' };
    const plan = getPlan(date);
    const existing = plan.blocks.find(b => b.taskId === taskId);
    let placed;
    let undo;
    if (existing) {
      if (hour === null) return { ok: false, msg: `Already in your plan at ${Utils.hourLabel(existing.hour)}` };
      const blockId = existing.id;
      const previous = existing.hour;
      existing.hour = hour;
      placed = hour;
      undo = undoOnce(() => editPlan(date, p => {
        const b = p.blocks.find(x => x.id === blockId);
        if (!b || b.hour !== placed) return false;
        b.hour = previous;
      }), `"${task.title}" is back at ${Utils.hourLabel(previous)}`);
    } else {
      placed = hour === null ? nextFreeHour(plan, date) : hour;
      const block = { id: Utils.uid(), hour: placed, title: task.title, taskId, done: false };
      plan.blocks.push(block);
      undo = undoOnce(() => editPlan(date, p => {
        const before = p.blocks.length;
        p.blocks = p.blocks.filter(b => b.id !== block.id);
        return p.blocks.length !== before;
      }), `"${task.title}" is no longer planned for ${whenLabel(date)}`);
    }
    savePlan(plan);
    if (!silent) NotificationManager.showUndo('planned', `"${task.title}" planned for ${whenLabel(date)} at ${Utils.hourLabel(placed)}`, undo);
    return { ok: true, hour: placed, undo };
  }

  /**
   * Takes a task out of the signed-in person's plan: one day (date) or every day
   * from today on (default), time blocks and, with includeTop3, Top 3 slots.
   */
  function removeTaskFromPlan(taskId, { date = null, includeTop3 = true, silent = false } = {}) {
    const dates = date ? [date] : myFuturePlans().map(p => p.date);
    const removed = [];
    dates.forEach(d => editPlan(d, plan => {
      const blocks = plan.blocks.filter(b => b.taskId === taskId);
      const top = includeTop3 ? plan.top.map((slot, index) => (slot && slot.taskId === taskId ? { index, slot } : null)).filter(Boolean) : [];
      if (!blocks.length && !top.length) return false;
      plan.blocks = plan.blocks.filter(b => b.taskId !== taskId);
      top.forEach(({ index }) => { plan.top[index] = null; });
      removed.push({ date: d, blocks, top });
    }));
    if (!removed.length) return { ok: false, msg: 'This task is not in your plan' };

    const title = TaskManager.getById(taskId)?.title || removed[0].blocks[0]?.title || 'Task';
    const undo = undoOnce(() => removed.map(r => editPlan(r.date, p => {
      let changed = false;
      r.blocks.forEach(b => { if (!p.blocks.some(x => x.id === b.id)) { p.blocks.push(b); changed = true; } });
      r.top.forEach(({ index, slot }) => { if (!p.top[index]) { p.top[index] = slot; changed = true; } });
      return changed;
    })).some(Boolean), `"${title}" is back in your plan`);
    const where = removed.length === 1 ? whenLabel(removed[0].date) : `${removed.length} days`;
    if (!silent) NotificationManager.showUndo('unplanned', `"${title}" removed from your plan (${where})`, undo);
    return { ok: true, removed, undo };
  }

  /* ── Close the day ── */
  const filledSlot = s => !!(s && (s.text || s.taskId));
  const sameSlot = (a, b) => filledSlot(a) && filledSlot(b) && (a.taskId || null) === (b.taskId || null) && (a.text || '') === (b.text || '');
  /** Ticked in the plan, or its task is done: either way there is nothing left to do. */
  const isFinished = x => !!x && (!!x.done || (!!x.taskId && TaskManager.getById(x.taskId)?.status === 'done'));
  const dayLabel = date => (date === Utils.addDays(Utils.dayStr(), 1) ? 'tomorrow' : whenLabel(date));

  /** hour itself if it is free in plan, else the next free hour after it, else any free hour, else hour. */
  function freeHourFrom(plan, hour) {
    const taken = new Set(plan.blocks.map(b => b.hour));
    for (let h = Math.max(hour, FIRST_HOUR); h <= LAST_HOUR; h++) if (!taken.has(h)) return h;
    for (let h = FIRST_HOUR; h < hour; h++) if (!taken.has(h)) return h;
    return hour;
  }

  /**
   * "Close the day": unfinished time blocks and Top 3 slots move to the next day, with one Undo.
   * A block keeps its hour when that hour is free, else takes the next free one. A task that is
   * already planned for the next day, or a focus when the next day's Top 3 is full, stays where it
   * is. Only the signed-in person's own plan changes; to-dos and notes never move.
   */
  function rollOver(date = Utils.dayStr(), { silent = false } = {}) {
    if (!me()) return { ok: false, msg: 'Sign in first' };
    const next = Utils.addDays(date, 1);
    const from = getPlan(date);
    const to = getPlan(next);
    const movedBlocks = [];
    const movedTop = [];
    let kept = 0;

    from.blocks.filter(b => !isFinished(b)).forEach(b => {
      if (b.taskId && to.blocks.some(x => x.taskId === b.taskId)) { kept++; return; }
      to.blocks.push({ ...b, hour: freeHourFrom(to, b.hour) });
      movedBlocks.push(b);
    });
    from.top.forEach((s, index) => {
      if (!filledSlot(s) || isFinished(s)) return;
      const free = to.top.findIndex(t => !filledSlot(t));
      if (to.top.some(t => sameSlot(t, s)) || free < 0) { kept++; return; }
      to.top[free] = { ...s };
      from.top[index] = null;
      movedTop.push({ from: index, to: free, slot: s });
    });
    if (!movedBlocks.length && !movedTop.length) {
      return { ok: false, msg: kept ? `Nothing could move: it is already planned for ${dayLabel(next)}, or that day's Top 3 is full` : 'Nothing unfinished to move' };
    }
    const movedIds = new Set(movedBlocks.map(b => b.id));
    from.blocks = from.blocks.filter(b => !movedIds.has(b.id));
    savePlan(from);
    savePlan(to);

    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const parts = [movedBlocks.length && plural(movedBlocks.length, 'time block'), movedTop.length && `${movedTop.length} Top 3 focus${movedTop.length === 1 ? '' : 'es'}`].filter(Boolean);
    const msg = `Moved ${parts.join(' and ')} to ${dayLabel(next)}`
      + (kept ? ` · ${kept} stay${kept === 1 ? 's' : ''} here (already planned for ${dayLabel(next)}, or its Top 3 is full)` : '');

    // Undo takes back only what is still in the next day's plan, and a focus only if there is room for it.
    const undo = undoOnce(() => {
      let room = getPlan(date).top.filter(t => !filledSlot(t)).length;
      const back = { blocks: [], top: [] };
      editPlan(next, p => {
        movedBlocks.forEach(b => {
          const i = p.blocks.findIndex(x => x.id === b.id);
          if (i >= 0) { p.blocks.splice(i, 1); back.blocks.push(b); }
        });
        movedTop.forEach(m => {
          if (room > 0 && sameSlot(p.top[m.to], m.slot)) { p.top[m.to] = null; back.top.push(m); room--; }
        });
        if (!back.blocks.length && !back.top.length) return false;
      });
      if (!back.blocks.length && !back.top.length) return false;
      editPlan(date, p => {
        back.blocks.forEach(b => { if (!p.blocks.some(x => x.id === b.id)) p.blocks.push(b); });
        back.top.forEach(m => {
          const i = filledSlot(p.top[m.from]) ? p.top.findIndex(t => !filledSlot(t)) : m.from;
          if (i >= 0) p.top[i] = m.slot;
        });
      });
      return true;
    }, `Your unfinished work is back on ${whenLabel(date)}`);

    if (!silent) NotificationManager.showUndo('planned', msg, undo);
    return { ok: true, moved: { blocks: movedBlocks.length, top: movedTop.length }, kept, msg, undo };
  }

  /** The open company tasks in a day's time blocks (ticked or not) and Top 3, each once: a handover note can go on them. */
  function handoverTasks(date = Utils.dayStr()) {
    const plan = getPlan(date);
    const ids = [...plan.blocks].sort((a, b) => a.hour - b.hour).concat(plan.top).map(x => x && x.taskId).filter(Boolean);
    return [...new Set(ids)].map(TaskManager.getById).filter(TaskManager.canHandOver);
  }

  /** Leaves the notes [{ taskId, text }] on their tasks. Resolves with { sent, failed }; a failed one waits in its task's comment box. */
  async function leaveNotes(notes) {
    const done = await Promise.all(notes.map(async n => {
      const r = TaskManager.addHandover(n.taskId, n.text);
      return r.ok && await r.saved;
    }));
    const failed = notes.filter((n, i) => !done[i]);
    const sent = notes.length - failed.length;
    const tasks = n => `${n} task${n === 1 ? '' : 's'}`;
    if (sent) NotificationManager.showToast('info', `Handover note left on ${tasks(sent)}`);
    if (failed.length) {
      failed.forEach(n => ModalController.keepDraft(n.taskId, n.text));
      NotificationManager.showToast('info', `The note on ${tasks(failed.length)} was not saved. The text is in the task's comment box.`);
    }
    return { sent, failed };
  }

  /** The button: asks for handover notes when the day had company tasks, then moves the unfinished work. */
  async function closeDay(date) {
    const u = me();
    const tasks = handoverTasks(date);
    const notes = tasks.length ? await ModalController.askHandover(tasks) : [];
    if (!notes || me() !== u) return;
    const r = rollOver(date);
    if (!r.ok) NotificationManager.showToast('info', r.msg);
    leaveNotes(notes);
    rerenderToday();
  }

  /** Personal tasks you own; shared-board and active-company tasks assigned to you. */
  function isMine(t, u, orgId) {
    if (t.scope === 'personal') return PermissionGuard.ownsPersonalTask(t, u);
    if (!(t.assigneeIds || []).includes(u) || !PermissionGuard.canViewTask(t)) return false;
    return t.scope === 'shared' || t.orgId === orgId;
  }

  function scopeLabel(t) { return t.scope === 'org' ? 'Company' : t.scope === 'shared' ? 'Shared' : 'Personal'; }

  /** Tasks the user can pull into the plan: own personal tasks + team tasks assigned to them. */
  function plannableTasks() {
    const u = me();
    const orgId = AuthManager.getActiveOrgId();
    return TaskManager.getAll()
      .filter(t => t.status !== 'done')
      .filter(t => isMine(t, u, orgId))
      .sort((a, b) => {
        const ao = TaskManager.isOverdue(a) ? 0 : 1;
        const bo = TaskManager.isOverdue(b) ? 0 : 1;
        if (ao !== bo) return ao - bo;
        return (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
      });
  }

  /* ── Notes autosave ──
     Notes are saved shortly after typing stops. The day is captured when
     the text is typed, and anything pending is written before the view
     switches day, so a note can never land on (and overwrite) another day. */
  let pendingNotes = null;

  function flushNotes() {
    if (!pendingNotes) return;
    clearTimeout(pendingNotes.timer);
    const { date, value } = pendingNotes;
    pendingNotes = null;
    const plan = getPlan(date);
    if (plan.notes === value) return;
    plan.notes = value;
    savePlan(plan);
  }

  function queueNotes(date, value) {
    if (pendingNotes && pendingNotes.date !== date) flushNotes();
    if (pendingNotes) clearTimeout(pendingNotes.timer);
    pendingNotes = { date, value, timer: setTimeout(flushNotes, 400) };
  }

  /* ═════════ TODAY VIEW ═════════ */
  function renderToday(date) {
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      if (date !== currentDate) flushNotes();
      currentDate = date;
    }
    const el = $('viewToday');
    if (!el) return;
    bindToday();

    const plan = getPlan(currentDate);
    const today = Utils.dayStr();
    const isToday = currentDate === today;
    const nowHour = new Date().getHours();
    const doneBlocks = plan.blocks.filter(b => b.done).length;
    const unfinished = [...plan.blocks, ...plan.top.filter(filledSlot)].filter(x => !isFinished(x)).length;

    const focusHtml = plan.top.map((slot, i) => {
      const task = slot && slot.taskId ? TaskManager.getById(slot.taskId) : null;
      const filled = !!(slot && (slot.text || slot.taskId));
      const label = task ? task.title : (slot ? slot.text : '');
      return `
        <div class="focus-slot${filled ? ' filled' : ''}${slot && slot.done ? ' done' : ''}" data-drop-focus="${i}">
          <span class="focus-num">${i + 1}</span>
          ${filled ? `<input type="checkbox" class="plan-check" data-plan-action="toggle-focus" data-index="${i}" ${slot.done ? 'checked' : ''} aria-label="Mark focus ${i + 1} done">` : ''}
          ${slot && slot.taskId
            ? `<button class="focus-linked" data-plan-action="open-task" data-task-id="${esc(slot.taskId)}">${esc(label || 'Deleted task')}${task ? ` <span class="detail-status s-${esc(task.status)}">${TaskManager.STATUS_LABELS[task.status]}</span>` : ''}</button>`
            : `<input class="focus-input" data-focus-key="focus-${i}" data-focus-input="${i}" value="${esc(label)}" placeholder="${['What must get done today?', 'Second most important…', 'Third…'][i]}" maxlength="120">`}
          ${filled ? `<button class="icon-btn" data-plan-action="clear-focus" data-index="${i}" title="Clear">×</button>` : ''}
        </div>`;
    }).join('');

    const hoursHtml = [];
    for (let h = FIRST_HOUR; h <= LAST_HOUR; h++) {
      const blocks = plan.blocks.filter(b => b.hour === h);
      const cls = isToday ? (h === nowHour ? ' is-now' : h < nowHour ? ' is-past' : '') : '';
      hoursHtml.push(`
        <div class="hour-row${cls}">
          <div class="hour-label">${Utils.hourLabel(h)}</div>
          <div class="hour-slot" data-drop-hour="${h}">
            ${blocks.map(renderBlock).join('')}
            <button class="hour-add" data-plan-action="add-block" data-hour="${h}">+ Add</button>
          </div>
        </div>`);
    }

    const tasks = plannableTasks();
    const tasksHtml = tasks.length ? tasks.slice(0, 15).map(t => {
      const project = ProjectManager.getById(t.projectId);
      const planned = plan.blocks.some(b => b.taskId === t.id);
      const pTitle = t.parentTaskId ? (TaskManager.getById(t.parentTaskId)?.title || t.parentTitle) : t.parentTitle;
      return `
        <div class="plan-task ${esc(t.scope)}${planned ? ' planned' : ''}" draggable="true" data-task-id="${esc(t.id)}">
          <span class="plan-task-dot" style="background:${Utils.safeColor(project?.color)}"></span>
          <div class="plan-task-main">
            <div class="plan-task-title">${esc(t.title)}</div>
            <div class="plan-task-meta">
              <span class="scope-tag ${esc(t.scope)}">${scopeLabel(t)}</span>
              ${pTitle ? `<span class="plan-parent-tag" title="Part of ${esc(pTitle)}">↳ ${esc(pTitle)}</span>` : ''}
              ${t.dueDate ? `<span class="${TaskManager.isOverdue(t) ? 'overdue-text' : ''}">Due ${Utils.fmtShort(t.dueDate)}</span>` : ''}
              ${planned ? '<span>· planned</span>' : ''}
            </div>
          </div>
          ${planned
            ? `<button class="icon-btn" data-plan-action="unplan" data-task-id="${esc(t.id)}" title="Remove from this day's plan" aria-label="Remove ${esc(t.title)} from this day's plan">−</button>`
            : `<button class="icon-btn" data-plan-action="quick-plan" data-task-id="${esc(t.id)}" title="Add at next free hour" aria-label="Add ${esc(t.title)} at the next free hour">+</button>`}
        </div>`;
    }).join('') : '<div class="muted small">Nothing open. Tasks assigned to you and your personal tasks show up here.</div>';

    const todosHtml = plan.todos.map(t => `
      <label class="todo-item${t.done ? ' done' : ''}">
        <input type="checkbox" class="plan-check" data-plan-action="toggle-todo" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''}>
        <span>${esc(t.text)}</span>
        <button class="icon-btn" data-plan-action="remove-todo" data-id="${esc(t.id)}" title="Remove">×</button>
      </label>`).join('');

    el.innerHTML = `
      <div class="planner">
        <div class="planner-head">
          <div>
            <div class="private-eyebrow">🔒 Private · only you can see this page</div>
            <h2>${isToday ? 'Today · ' : ''}${esc(Utils.fmtDayLong(currentDate))}</h2>
            <div class="muted small">${plan.blocks.length} time block${plan.blocks.length === 1 ? '' : 's'} planned · ${doneBlocks} done</div>
          </div>
          <div class="planner-nav">
            ${isToday && unfinished ? `<button class="btn btn-ghost btn-sm" data-plan-action="close-day" title="Move unfinished time blocks and Top 3 to tomorrow, at the same hours where they are free">🌙 Close the day</button>` : ''}
            <button class="btn btn-ghost btn-sm" data-plan-nav="${Utils.addDays(currentDate, -1)}" aria-label="Previous day">‹</button>
            <button class="btn btn-ghost btn-sm" data-plan-nav="${today}" ${isToday ? 'disabled' : ''}>Today</button>
            <button class="btn btn-ghost btn-sm" data-plan-nav="${Utils.addDays(currentDate, 1)}" aria-label="Next day">›</button>
          </div>
        </div>

        <section class="focus3">
          <div class="section-title">Top 3 focus <span class="muted small">Type, or drag a task here</span></div>
          <div class="focus-grid">${focusHtml}</div>
        </section>

        <div class="planner-grid">
          <section class="timeline">
            <div class="section-title">Time blocks <span class="muted small">08:00 – 22:00 · drag tasks onto an hour</span></div>
            <div class="hours">${hoursHtml.join('')}</div>
          </section>
          <aside class="planner-side">
            <div class="side-card">
              <div class="section-title">My open tasks <span class="muted small">${tasks.length}</span></div>
              <div class="plan-task-list">${tasksHtml}</div>
            </div>
            <div class="side-card">
              <div class="section-title">Private to-dos</div>
              <div class="todo-list">${todosHtml}</div>
              <input class="form-input todo-input" data-focus-key="todo-input" data-plan-todo-input placeholder="Add a to-do and press Enter" maxlength="160">
            </div>
            <div class="side-card">
              <div class="section-title">Notes</div>
              <textarea class="form-input plan-notes" data-focus-key="plan-notes" data-plan-notes rows="5" placeholder="Thoughts, blockers, wins…">${esc(plan.notes)}</textarea>
            </div>
          </aside>
        </div>
      </div>`;
  }

  function renderBlock(b) {
    const task = b.taskId ? TaskManager.getById(b.taskId) : null;
    const project = task ? ProjectManager.getById(task.projectId) : null;
    const title = task ? task.title : b.title;
    const linkCls = b.taskId ? (task ? ` linked-${task.scope}` : ' linked-missing') : '';
    const pTitle = task && (task.parentTaskId || task.parentTitle) ? (TaskManager.getById(task.parentTaskId)?.title || task.parentTitle) : '';
    return `
      <div class="plan-block${b.done ? ' done' : ''}${linkCls}" draggable="true" data-block-id="${esc(b.id)}">
        <input type="checkbox" class="plan-check" data-plan-action="toggle-block" data-id="${esc(b.id)}" ${b.done ? 'checked' : ''} aria-label="Mark block done">
        <div class="plan-block-main">
          <div class="plan-block-title">${esc(title)}${b.taskId && !task ? ' <span class="muted">(task deleted)</span>' : ''}</div>
          ${task ? `<div class="plan-block-meta"><span class="detail-status s-${esc(task.status)}">${TaskManager.STATUS_LABELS[task.status]}</span>${esc(project?.name || '')}${pTitle ? `<span class="plan-parent-tag" title="Part of ${esc(pTitle)}">↳ ${esc(pTitle)}</span>` : ''}</div>` : ''}
        </div>
        ${task ? `<button class="icon-btn" data-plan-action="open-task" data-task-id="${esc(task.id)}" title="Open task">↗</button>` : ''}
        <button class="icon-btn" data-plan-action="remove-block" data-id="${esc(b.id)}" title="Remove">×</button>
      </div>`;
  }

  function rerenderToday() {
    App.withFocusPreserved($('viewToday'), () => renderToday());
  }

  function mutate(fn) {
    const plan = getPlan(currentDate);
    if (fn(plan) === false) return;
    savePlan(plan);
    rerenderToday();
  }

  /** Ticks a time block in the signed-in person's own plan (used by the desktop widget). */
  function setBlockDone(date, blockId, done) {
    const changed = editPlan(date, p => {
      const b = p.blocks.find(x => x.id === blockId);
      if (!b || b.done === !!done) return false;
      b.done = !!done;
    });
    return changed ? { ok: true } : { ok: false, msg: 'That block is no longer in your plan' };
  }

  /** What a Top 3 slot says: its task's present title, or its own text. */
  function focusTitle(slot) {
    const task = slot && slot.taskId ? TaskManager.getById(slot.taskId) : null;
    return task ? task.title : String(slot?.text || '');
  }

  /**
   * Ticks a Top 3 item in the signed-in person's own plan (used by the desktop widget).
   * title is what the widget showed: if the slot holds something else by now, nothing is ticked.
   */
  function setFocusDone(date, index, title, done) {
    const changed = editPlan(date, p => {
      const slot = p.top[index];
      if (!filledSlot(slot) || focusTitle(slot) !== title || !!slot.done === !!done) return false;
      p.top[index] = { ...slot, done: !!done };
    });
    return changed ? { ok: true } : { ok: false, msg: 'That is no longer in your Top 3' };
  }

  /** × on a time block, with Undo (the block comes back with its hour and done state). */
  function removeBlock(blockId) {
    const date = currentDate;
    const block = getPlan(date).blocks.find(b => b.id === blockId);
    mutate(p => { p.blocks = p.blocks.filter(b => b.id !== blockId); });
    if (!block) return;
    const undo = undoOnce(() => editPlan(date, p => {
      if (p.blocks.some(b => b.id === block.id)) return false;
      p.blocks.push(block);
    }), `"${block.title}" is back at ${Utils.hourLabel(block.hour)}`);
    NotificationManager.showUndo('unplanned', `"${block.title}" removed from ${Utils.hourLabel(block.hour)}`, undo);
  }

  function bindToday() {
    if (todayBound) return;
    const el = $('viewToday');
    if (!el) return;
    todayBound = true;

    el.addEventListener('click', e => {
      const nav = e.target.closest('[data-plan-nav]');
      if (nav) { flushNotes(); Router.go('today', nav.dataset.planNav); return; }
      const btn = e.target.closest('[data-plan-action]');
      if (!btn || btn.tagName === 'INPUT') return;
      const action = btn.dataset.planAction;
      if (action === 'open-task') { ModalController.openDetailModal(btn.dataset.taskId); return; }
      if (action === 'quick-plan') { addTaskToDay(btn.dataset.taskId, currentDate); rerenderToday(); return; }
      if (action === 'unplan') { removeTaskFromPlan(btn.dataset.taskId, { date: currentDate, includeTop3: false }); rerenderToday(); return; }
      if (action === 'remove-block') { removeBlock(btn.dataset.id); return; }
      if (action === 'close-day') { closeDay(currentDate); return; }
      if (action === 'remove-todo') { e.preventDefault(); mutate(p => { p.todos = p.todos.filter(t => t.id !== btn.dataset.id); }); return; }
      if (action === 'clear-focus') { mutate(p => { p.top[Number(btn.dataset.index)] = null; }); return; }
      if (action === 'add-block') { openInlineAdd(btn); }
    });

    el.addEventListener('change', e => {
      const t = e.target;
      const action = t.dataset.planAction;
      if (action === 'toggle-block') mutate(p => { const b = p.blocks.find(x => x.id === t.dataset.id); if (b) b.done = t.checked; });
      if (action === 'toggle-todo') mutate(p => { const x = p.todos.find(y => y.id === t.dataset.id); if (x) x.done = t.checked; });
      if (action === 'toggle-focus') mutate(p => { const s = p.top[Number(t.dataset.index)]; if (s) s.done = t.checked; });
      if (t.dataset.focusInput !== undefined) {
        const i = Number(t.dataset.focusInput);
        mutate(p => {
          const text = t.value.trim();
          p.top[i] = text ? { text, taskId: null, done: p.top[i]?.done || false } : null;
        });
      }
    });

    el.addEventListener('keydown', e => {
      const t = e.target;
      if (t.dataset.planTodoInput !== undefined && e.key === 'Enter') {
        e.preventDefault();
        const text = t.value.trim();
        if (!text) return;
        mutate(p => { p.todos.push({ id: Utils.uid(), text, done: false }); });
      }
      if (t.dataset.focusInput !== undefined && e.key === 'Enter') { e.preventDefault(); t.blur(); }
    });

    el.addEventListener('input', e => { if (e.target.dataset.planNotes !== undefined) queueNotes(currentDate, e.target.value); });
    el.addEventListener('focusout', e => { if (e.target.dataset.planNotes !== undefined) flushNotes(); });

    /* Drag & drop: tasks/blocks → hours or Top 3 */
    el.addEventListener('dragstart', e => {
      const task = e.target.closest?.('.plan-task');
      const block = e.target.closest?.('.plan-block');
      if (task) { e.dataTransfer.setData('application/x-vertex-task', task.dataset.taskId); e.dataTransfer.effectAllowed = 'copyMove'; }
      else if (block) { e.dataTransfer.setData('application/x-vertex-block', block.dataset.blockId); e.dataTransfer.effectAllowed = 'move'; }
      else return;
      el.classList.add('is-dragging');
    });
    el.addEventListener('dragend', () => {
      el.classList.remove('is-dragging');
      el.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target'));
    });
    el.addEventListener('dragover', e => {
      const zone = e.target.closest?.('[data-drop-hour], [data-drop-focus]');
      const types = [...(e.dataTransfer?.types || [])];
      if (!zone || !(types.includes('application/x-vertex-task') || types.includes('application/x-vertex-block'))) return;
      e.preventDefault();
      el.querySelectorAll('.drop-target').forEach(x => { if (x !== zone) x.classList.remove('drop-target'); });
      zone.classList.add('drop-target');
    });
    el.addEventListener('dragleave', e => {
      const zone = e.target.closest?.('[data-drop-hour], [data-drop-focus]');
      if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('drop-target');
    });
    el.addEventListener('drop', e => {
      const zone = e.target.closest?.('[data-drop-hour], [data-drop-focus]');
      if (!zone) return;
      e.preventDefault();
      const taskId = e.dataTransfer.getData('application/x-vertex-task');
      const blockId = e.dataTransfer.getData('application/x-vertex-block');
      if (zone.dataset.dropHour !== undefined) {
        const hour = Number(zone.dataset.dropHour);
        if (taskId) {
          const r = addTaskToDay(taskId, currentDate, hour);
          if (!r.ok) NotificationManager.showToast('info', r.msg);
          rerenderToday();
        } else if (blockId) {
          mutate(p => { const b = p.blocks.find(x => x.id === blockId); if (!b) return false; b.hour = hour; });
        }
      } else {
        const i = Number(zone.dataset.dropFocus);
        mutate(p => {
          if (taskId) {
            const task = TaskManager.getById(taskId);
            if (!canPlanTask(task)) return false;
            p.top[i] = { text: task.title, taskId, done: false };
          } else if (blockId) {
            const b = p.blocks.find(x => x.id === blockId);
            if (!b) return false;
            p.top[i] = { text: b.title, taskId: b.taskId || null, done: b.done };
          }
        });
      }
    });
  }

  function openInlineAdd(button) {
    const hour = Number(button.dataset.hour);
    const input = document.createElement('input');
    input.className = 'form-input hour-inline-input';
    input.placeholder = `What's at ${Utils.hourLabel(hour)}? Enter to add`;
    input.maxLength = 120;
    button.replaceWith(input);
    input.focus();
    let done = false;
    const finish = save => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      if (save && text) {
        mutate(p => { p.blocks.push({ id: Utils.uid(), hour, title: text, taskId: null, done: false }); });
      } else {
        rerenderToday();
      }
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  /* ═════════ WEEK VIEW ═════════ */
  function renderWeek(anchor) {
    if (anchor && /^\d{4}-\d{2}-\d{2}$/.test(anchor)) currentWeek = anchor;
    const el = $('viewWeek');
    if (!el) return;
    bindWeek();

    const start = Utils.startOfWeek(currentWeek);
    const today = Utils.dayStr();
    const days = Array.from({ length: 7 }, (_, i) => Utils.addDays(start, i));
    const end = days[6];
    const u = me();
    const orgId = AuthManager.getActiveOrgId();
    const tasks = TaskManager.getAll().filter(t => t.status !== 'done' && t.dueDate && isMine(t, u, orgId));

    // In the current week, unfinished overdue work rolls forward onto today instead of
    // staying on (and being repeated from) the day it was due.
    const rollToToday = today >= start && today <= end;
    const cols = days.map(date => {
      const plan = getPlan(date);
      const blocks = [...plan.blocks].sort((a, b) => a.hour - b.hour);
      let due = rollToToday && date < today ? [] : tasks.filter(t => t.dueDate === date);
      if (date === today) due = [...tasks.filter(t => t.dueDate < today), ...due];
      const companyDue = due.filter(t => t.scope === 'org').length;
      const busy = companyDue >= 3 || (companyDue >= 1 && blocks.length >= 8);
      const items = [
        ...blocks.map(b => {
          const task = b.taskId ? TaskManager.getById(b.taskId) : null;
          return `<div class="wk-item wk-block${b.done ? ' done' : ''}${task ? ' ' + esc(task.scope) : ''}" ${task ? `data-week-task="${esc(task.id)}"` : ''}>
            <span class="wk-time">${Utils.hourLabel(b.hour)}</span><span class="wk-title">${esc(task ? task.title : b.title)}</span></div>`;
        }),
        ...due.map(t => {
          const overdue = TaskManager.isOverdue(t);
          return `<div class="wk-item wk-task ${esc(t.scope)}${overdue ? ' overdue' : ''}" data-week-task="${esc(t.id)}">
            <span class="wk-dot"></span><span class="wk-title">${esc(t.title)}</span>
            <span class="wk-sub">${overdue ? `Overdue · was due ${Utils.fmtShort(t.dueDate)}` : `Due · ${esc(ProjectManager.getById(t.projectId)?.name || '')}`}</span></div>`;
        })
      ];
      return `
        <div class="week-day${date === today ? ' is-today' : ''}${date < today ? ' is-past' : ''}">
          <button class="week-day-head" data-week-open="${date}" title="Open day planner">
            <span>${Utils.dayName(date)}</span><strong>${Utils.parseDay(date).getDate()}</strong>
            ${busy ? '<span class="busy-badge" title="Several company deadlines on a busy day">⚠ Busy</span>' : ''}
          </button>
          <div class="week-items">${items.join('') || '<div class="wk-empty">Free</div>'}</div>
          <button class="wk-plan-btn" data-week-open="${date}">Plan day →</button>
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="planner week">
        <div class="planner-head">
          <div>
            <div class="private-eyebrow">🔒 Private · only you can see this page</div>
            <h2>Week of ${Utils.fmtShort(start)} – ${Utils.fmtShort(end)}, ${Utils.parseDay(end).getFullYear()}</h2>
            <div class="week-legend">
              <span><i class="lg personal"></i>Personal</span><span><i class="lg shared"></i>Shared board</span><span><i class="lg org"></i>Company deadline</span>
              <span><i class="lg overdue"></i>Overdue</span><span><i class="lg block"></i>Time block</span>
            </div>
          </div>
          <div class="planner-nav">
            <button class="btn btn-ghost btn-sm" data-week-nav="${Utils.addDays(start, -7)}" aria-label="Previous week">‹</button>
            <button class="btn btn-ghost btn-sm" data-week-nav="${today}" ${today >= start && today <= end ? 'disabled' : ''}>This week</button>
            <button class="btn btn-ghost btn-sm" data-week-nav="${Utils.addDays(start, 7)}" aria-label="Next week">›</button>
          </div>
        </div>
        <div class="week-grid">${cols}</div>
      </div>`;
  }

  function bindWeek() {
    if (weekBound) return;
    const el = $('viewWeek');
    if (!el) return;
    weekBound = true;
    el.addEventListener('click', e => {
      const nav = e.target.closest('[data-week-nav]');
      if (nav) { Router.go('week', nav.dataset.weekNav); return; }
      const open = e.target.closest('[data-week-open]');
      if (open) { Router.go('today', open.dataset.weekOpen); return; }
      const task = e.target.closest('[data-week-task]');
      if (task) ModalController.openDetailModal(task.dataset.weekTask);
    });
  }

  return { getPlan, addTaskToDay, removeTaskFromPlan, rollOver, handoverTasks, leaveNotes, setBlockDone, setFocusDone, focusTitle, isFinished, isPlanned, describePlacement, renderToday, renderWeek, plannableTasks };
})();
