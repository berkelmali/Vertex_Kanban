/* ═══════════════════════════════════════════
   BACKUP — Save your boards and plans as files
   Vertex KANBAN System

   everything()  one JSON file: every board you are on, with the
                 tasks and comments you may see, and your day plans.
   board(id)     one board as a table that opens in Excel.

   Both read through the same checks as the screens, so a file never
   holds more than its owner can already see. Emails, passwords,
   photos and invite codes are left out.
   ═══════════════════════════════════════════ */

const Backup = (() => {
  const FORMAT = 'vertex-backup';
  const VERSION = 1; // raise it when the shape of the file changes
  const COLUMNS = ['Title', 'Description', 'Status', 'Priority', 'Assignees', 'Due date', 'Created', 'Completed', 'Part of'];

  const me = () => AuthManager.getCurrentUser()?.userId || null;
  const fail = msg => ({ ok: false, msg });

  /** Every board you are on, whichever company is open. */
  function boards() {
    const u = me();
    if (!u) return [];
    const company = OrgManager.membershipsOf(u).flatMap(({ org }) => ProjectManager.getOrgProjects(org.id));
    return [...ProjectManager.getPersonal(u), ...ProjectManager.getShared(u), ...company];
  }

  function companyOf(project) { return project.scope === 'org' ? OrgManager.getOrg(project.orgId)?.name || null : null; }

  /** In the cloud, boards arrive after sign-in: a file saved too early would have holes nobody notices. */
  function stillLoading(list) {
    const late = list.find(p => !DataStore.boardLoaded(p.id));
    return late ? fail(`"${late.name}" is still loading. Try again in a moment.`) : null;
  }

  /** The columns of the board from left to right, oldest card first. */
  function tasksOf(project) {
    const column = t => TaskManager.STATUSES.indexOf(t.status);
    return TaskManager.getByProject(project.id)
      .sort((a, b) => column(a) - column(b) || String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  /** visibleTo only repeats, for the cloud rules, what assignees and reporting lines already say. */
  function plain({ visibleTo: _derived, ...doc }) { return doc; }

  function everything() {
    const user = AuthManager.getProfile();
    if (!me() || !user) return fail('Sign in first');
    const list = boards();
    const late = stillLoading(list);
    if (late) return late;

    const ids = new Set([user.id]);
    const saved = list.map(p => ({
      id: p.id, name: p.name, description: p.description || '', color: p.color, scope: p.scope,
      orgId: p.orgId || null, company: companyOf(p), ownerId: p.ownerId,
      members: (p.members || []).map(({ userId, role, addedAt }) => ({ userId, role, addedAt })),
      createdAt: p.createdAt,
      tasks: tasksOf(p).map(t => ({ ...plain(t), comments: TaskManager.getComments(t.id).map(plain) }))
    }));
    saved.forEach(p => {
      [p.ownerId, ...p.members.map(m => m.userId)].forEach(id => ids.add(id));
      p.tasks.forEach(t => [...(t.assigneeIds || []), t.createdBy, t.assignedBy, t.approvedBy, ...t.comments.map(c => c.userId)].forEach(id => ids.add(id)));
    });
    const people = {};
    ids.forEach(id => {
      const person = id && DataStore.get('users', id);
      if (person) people[id] = { name: person.name, handle: person.handle };
    });
    const plans = DataStore.find('plans', PermissionGuard.canViewPlan).sort((a, b) => a.date.localeCompare(b.date));

    return {
      ok: true,
      filename: `vertex-backup-${Utils.dayStr()}.json`,
      counts: { boards: saved.length, tasks: saved.reduce((n, p) => n + p.tasks.length, 0), plans: plans.length },
      data: {
        format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(),
        exportedBy: { id: user.id, name: user.name, handle: user.handle },
        people, boards: saved, plans
      }
    };
  }

  /* ── One board as a table ── */
  /** Titles and names can come from other people: text that starts like a formula stays text in Excel. */
  function cell(value) {
    const text = String(value ?? '');
    return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  }

  function dayOf(iso) {
    const d = iso ? new Date(iso) : null;
    return d && !Number.isNaN(d.getTime()) ? Utils.dayStr(d) : '';
  }

  function rows(projectId) {
    const project = ProjectManager.getById(projectId);
    if (!PermissionGuard.canViewProject(project)) return [];
    return [COLUMNS, ...tasksOf(project).map(t => [
      t.title, t.description, TaskManager.STATUS_LABELS[t.status], TaskManager.PRIORITY_LABELS[t.priority],
      (t.assigneeIds || []).map(OrgManager.userName).join(', '),
      String(t.dueDate || '').slice(0, 10), dayOf(t.createdAt), t.status === 'done' ? dayOf(t.completedAt) : '', t.parentTitle
    ].map(cell))];
  }

  function table(list) {
    const quoted = text => (/["\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
    return list.map(row => row.map(quoted).join('\t')).join('\r\n');
  }

  function board(projectId) {
    const project = ProjectManager.getById(projectId);
    if (!PermissionGuard.canViewProject(project)) return fail('Pick one of your boards');
    const late = stillLoading([project]);
    if (late) return late;
    const list = rows(projectId);
    const name = Utils.slugify(project.name).replaceAll('.', '-').slice(0, 60) || 'board';
    return { ok: true, filename: `vertex-${name}-${Utils.dayStr()}.csv`, counts: { tasks: list.length - 1 }, text: table(list) };
  }

  /**
   * UTF-16 with its byte order mark. With tabs between the cells this is what Excel opens correctly
   * in every region: commas end up in one column where the list separator is ";" (Turkey, most of
   * Europe), and a "sep=" line breaks letters such as ş and ğ.
   */
  function utf16(text) {
    const bytes = new DataView(new ArrayBuffer(2 + text.length * 2));
    bytes.setUint16(0, 0xfeff, true);
    for (let i = 0; i < text.length; i++) bytes.setUint16(2 + i * 2, text.charCodeAt(i), true);
    return new Uint8Array(bytes.buffer);
  }

  /* ── Saving ── */
  function download(filename, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000); // the browser may still be reading it
  }

  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function saveEverything() {
    const r = everything();
    if (!r.ok) return r;
    download(r.filename, JSON.stringify(r.data, null, 2), 'application/json');
    return { ok: true, msg: `Saved ${count(r.counts.boards, 'board')}, ${count(r.counts.tasks, 'task')} and ${count(r.counts.plans, 'day plan')}` };
  }

  function saveBoard(projectId) {
    const r = board(projectId);
    if (!r.ok) return r;
    download(r.filename, utf16(r.text), 'text/csv;charset=utf-16');
    return { ok: true, msg: `Saved ${count(r.counts.tasks, 'task')} from "${ProjectManager.getById(projectId).name}"` };
  }

  return { boards, companyOf, everything, board, rows, table, utf16, saveEverything, saveBoard };
})();
