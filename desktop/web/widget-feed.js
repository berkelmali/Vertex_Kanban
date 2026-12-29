/* ═══════════════════════════════════════════
   WIDGET FEED — what the desktop widget shows (desktop app only)
   Vertex KANBAN System

   Built in the app window from data the signed-in person can already see:
   their own private day plan (time blocks, Top 3) and the open tasks that
   are theirs (personal tasks, tasks assigned to them on shared boards and in
   the active company). Nothing about other people's plans is ever included.

   The result is plain JSON for two days, today and tomorrow. It contains no
   timestamps, so an unchanged day produces an identical feed and nothing is
   re-sent to the widget.
   ═══════════════════════════════════════════ */

const WidgetFeed = (() => {
  const VERSION = 1;
  const MAX_ITEMS = 40;
  const MAX_BOARDS = 100;
  const PRIORITY = { critical: 0, high: 1, medium: 2, low: 3 };

  const projectOf = task => (task ? ProjectManager.getById(task.projectId) : null);
  const colorOf = task => Utils.safeColor(projectOf(task)?.color);

  /** done; locked too when it is the task that is done, not a tick: there is nothing to untick. */
  const doneIn = item => (PersonalPlanner.isFinished(item) ? { done: true, ...(item.done ? {} : { locked: true }) } : { done: false });

  function blocksFor(plan) {
    return plan.blocks
      .slice()
      .sort((a, b) => a.hour - b.hour || String(a.title || '').localeCompare(String(b.title || '')))
      .slice(0, MAX_ITEMS)
      .map(b => {
        const task = b.taskId ? TaskManager.getById(b.taskId) : null;
        return {
          id: b.id,
          hour: b.hour,
          time: Utils.hourLabel(b.hour),
          title: task ? task.title : String(b.title || ''),
          ...doneIn(b),
          taskId: task ? task.id : null,
          board: task ? task.projectId : null,
          status: task ? task.status : null,
          color: task ? colorOf(task) : null
        };
      });
  }

  function focusFor(plan) {
    return plan.top
      .map((s, slot) => {
        const task = s && s.taskId ? TaskManager.getById(s.taskId) : null;
        return { slot, title: PersonalPlanner.focusTitle(s), ...doneIn(s), taskId: task ? task.id : null, board: task ? task.projectId : null };
      })
      .filter(f => f.title);
  }

  /** Open tasks due that day (today also lists overdue ones), unless already in a time block. */
  function dueFor(date, today, tasks, planned) {
    return tasks
      .filter(t => !planned.has(t.id) && t.dueDate && (t.dueDate === date || (date === today && t.dueDate < today)))
      .map(t => ({ t, overdue: t.dueDate < today }))
      .sort((a, b) => (b.overdue - a.overdue)
        || ((PRIORITY[a.t.priority] ?? 9) - (PRIORITY[b.t.priority] ?? 9))
        || a.t.title.localeCompare(b.t.title))
      .slice(0, MAX_ITEMS)
      .map(({ t, overdue }) => ({
        taskId: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        overdue,
        color: colorOf(t),
        board: t.projectId,
        project: projectOf(t)?.name || ''
      }));
  }

  function day(date, label, today, tasks) {
    const plan = PersonalPlanner.getPlan(date);
    const blocks = blocksFor(plan);
    const planned = new Set(plan.blocks.map(b => b.taskId).filter(Boolean));
    const due = dueFor(date, today, tasks, planned);
    return {
      date, label, blocks, focus: focusFor(plan), due,
      counts: { blocks: blocks.length, done: blocks.filter(b => b.done).length, due: due.length }
    };
  }

  /** The feed for the signed-in person, or a signed-out feed. */
  function build(now = new Date()) {
    const user = AuthManager.getCurrentUser();
    if (!user) return { version: VERSION, signedIn: false, days: [] };
    const today = Utils.dayStr(now);
    const tasks = PersonalPlanner.plannableTasks();
    return {
      version: VERSION,
      signedIn: true,
      user: { name: user.name },
      today,
      // For the widget's "Board" choice: the boards of the workspace that is open in the app.
      boards: ProjectManager.getVisible().slice(0, MAX_BOARDS).map(p => ({ id: p.id, name: p.name })),
      days: [day(today, 'Today', today, tasks), day(Utils.addDays(today, 1), 'Tomorrow', today, tasks)]
    };
  }

  /**
   * The widget's quick add: the task goes on the person's own first personal board, never on a
   * shared or company one, due on the day the widget shows unless the text names a date.
   * Returns the reply the widget waits for: { id, ok, msg }.
   */
  function quickAdd({ requestId, day: date, text }) {
    const reply = (ok, msg) => ({ id: requestId, ok, msg });
    if (!AuthManager.getCurrentUser()) return reply(false, 'Sign in to Vertex first');
    const board = ProjectManager.getPersonal()[0];
    if (!board) return reply(false, 'Create a personal board in Vertex first');
    const r = QuickAdd.create(text, board, 'todo', date);
    return r.ok ? reply(true, `Added to ${board.name} · ${Utils.fmtShort(r.task.dueDate)}`) : reply(false, r.msg);
  }

  return { VERSION, MAX_ITEMS, build, quickAdd };
})();
