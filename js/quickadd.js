/* ═══════════════════════════════════════════
   QUICK ADD — One line of text becomes a task
   Vertex KANBAN System

   "Send the offer friday !high @elif.demir"
     !low !medium !high !critical   priority, anywhere
     @vertex.id                     assignee, if you may assign them here
     today, tomorrow, friday, +3d, 2027-01-15   due date, at the end
   Anything not recognised stays in the title.
   ═══════════════════════════════════════════ */

const QuickAdd = (() => {
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  function parseDate(word, today) {
    const w = word.toLowerCase();
    if (w === 'today') return today;
    if (w === 'tomorrow') return Utils.addDays(today, 1);
    const plus = w.match(/^\+(\d{1,3})d$/);
    if (plus) return Utils.addDays(today, Number(plus[1]));
    if (/^\d{4}-\d{2}-\d{2}$/.test(w)) {
      const d = Utils.parseDay(w);
      return d && Utils.dayStr(d) === w ? w : null; // 2027-02-31 is not a day
    }
    const i = w.length >= 3 ? WEEKDAYS.findIndex(d => d === w || d.slice(0, 3) === w) : -1;
    if (i < 0) return null;
    // The next such day; on a Friday, "friday" is a week away.
    return Utils.addDays(today, ((i - Utils.parseDay(today).getDay() + 7) % 7) || 7);
  }

  /** people: [{ id, handle }] who may be assigned. Returns { title, priority, dueDate, assigneeIds }. */
  function parse(text, { today = Utils.dayStr(), people = [] } = {}) {
    const out = { title: '', priority: 'medium', dueDate: '', assigneeIds: [] };
    const words = String(text || '').trim().split(/\s+/).filter(Boolean).filter(word => {
      const p = word.match(/^!(low|medium|high|critical)$/i);
      if (p) { out.priority = p[1].toLowerCase(); return false; }
      const person = word.startsWith('@') && people.find(x => x.handle && x.handle.toLowerCase() === word.slice(1).toLowerCase());
      if (person) { if (!out.assigneeIds.includes(person.id)) out.assigneeIds.push(person.id); return false; }
      return true;
    });
    if (words.length > 1) {
      const due = parseDate(words[words.length - 1], today);
      if (due) {
        out.dueDate = due;
        words.pop();
        if (words.length > 1 && /^(by|on|due)$/i.test(words[words.length - 1])) words.pop();
      }
    }
    out.title = words.join(' ').slice(0, 140);
    return out;
  }

  function peopleFor(project) {
    return project && project.scope !== 'personal'
      ? PermissionGuard.assignableForProject(project).map(id => ({ id, handle: OrgManager.getUser(id)?.handle }))
      : [];
  }

  /** What the text will become, for the line under the field. */
  function describe(text, project) {
    const t = parse(text, { people: peopleFor(project) });
    if (!t.title) return '';
    return [
      t.dueDate ? `Due ${Utils.dayName(t.dueDate)}, ${Utils.fmtShort(t.dueDate)}` : 'No due date',
      TaskManager.PRIORITY_LABELS[t.priority],
      ...t.assigneeIds.map(OrgManager.userName)
    ].join(' · ');
  }

  /**
   * Creates the task on a board. With no @id it is yours; approval follows the same default as the task form.
   * fallbackDue: the due date when the text names none (the desktop widget adds to the day it shows).
   */
  function create(text, project, status = 'todo', fallbackDue = '') {
    const t = parse(text, { people: peopleFor(project) });
    if (!t.title) return { ok: false, msg: 'Type a title for the task' };
    return TaskManager.create({
      ...t,
      dueDate: t.dueDate || fallbackDue,
      projectId: project ? project.id : null,
      status,
      assigneeIds: t.assigneeIds.length ? t.assigneeIds : [AuthManager.getCurrentUser()?.userId],
      requiresApproval: !!project && project.scope === 'org' && PermissionGuard.isLead(project.orgId)
    });
  }

  return { parse, describe, create };
})();
