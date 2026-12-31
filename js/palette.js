/* ═══════════════════════════════════════════
   COMMAND PALETTE & SHORTCUTS — Ctrl+K, and single keys
   Vertex KANBAN System

   Finds any task, board, page or action you can already reach.
   Results come from the same permission-checked lists the rest of
   the app uses, so nothing hidden from you can show up here.
   ═══════════════════════════════════════════ */

const Palette = (() => {
  const $ = id => document.getElementById(id);
  const esc = Utils.esc;
  const MAX = { Action: 14, Page: 8, Board: 8, Task: 12 };
  let results = [];
  let index = 0;
  let returnFocus = null;
  const extras = []; // commands other parts of the app add, e.g. the desktop build

  /** Adds a command to the search, with an optional single key (listed in the shortcuts window). */
  function add({ key = '', label, icon = '•', words = '', run }) {
    extras.push({ key: key.toLowerCase(), label, icon, words, run });
    const keys = document.querySelector('#helpModal .key-list');
    if (key && keys) keys.insertAdjacentHTML('beforeend', `<dt><kbd>${esc(key)}</kbd></dt><dd>${esc(label)}</dd>`);
  }

  /** Lower case without accents, so "gorev" finds "Görev". */
  const fold = s => String(s || '').toLowerCase().replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /* ── What can be found ── */
  function actions() {
    const project = ProjectManager.getById(ProjectManager.getActive());
    const orgId = AuthManager.getActiveOrgId();
    const list = [];
    const add = (icon, label, run, keys = '', words = '') => list.push({ kind: 'Action', icon, label, hint: keys, words, run });
    if (project && PermissionGuard.canCreateTaskIn(project)) add('✚', `New task on ${project.name}`, () => ModalController.openTaskModal('todo'), 'N', 'create add');
    add('🗂', 'New personal board', () => ModalController.openProjectModal('personal'), '', 'create add project');
    add('🔗', 'New shared board', () => ModalController.openProjectModal('shared'), '', 'create add project invite');
    if (PermissionGuard.canCreateProject('org', orgId)) add('🏢', 'New company project', () => ModalController.openProjectModal('org'), '', 'create add board');
    add('◐', Theme.resolved() === 'dark' ? 'Switch to light theme' : 'Switch to dark theme', () => Theme.toggle(), '', 'mode night appearance');
    add('🖥', 'Use the system theme', () => Theme.set('system'), '', 'mode appearance');
    add('▤', BoardRenderer.getDensity() === 'compact' ? 'Show full cards (Comfort)' : 'Fold cards into a deck (Stacked)',
      () => BoardRenderer.setDensity(BoardRenderer.getDensity() === 'compact' ? 'comfort' : 'compact'), '', 'density compact');
    add('◧', 'Show or hide the sidebar', () => App.toggleSidebar(), 'B', 'menu');
    if (!Sandbox.inside) add('▶', 'Watch the tour', () => Tour.start(returnFocus), 'H', 'how to use guide help learn');
    if (QuietHours.isQuiet() && QuietHours.get().focusUntil) add('🔔', 'End focus', () => QuietHours.endFocus(), '', 'quiet');
    else add('🔕', 'Focus for 1 hour', () => say(QuietHours.startFocus(60), 'Focus is on for an hour'), '', 'quiet mute do not disturb');
    extras.forEach(x => add(x.icon, x.label, x.run, x.key.toUpperCase(), x.words));
    add('⌨', 'Keyboard shortcuts', openHelp, '?', 'help keys');
    return list;
  }

  function say(r, msg) { NotificationManager.showToast('info', r.ok ? msg : r.msg); }

  function pages() {
    const orgId = AuthManager.getActiveOrgId();
    const list = [['today', '☀', 'Today', 'G T'], ['week', '🗓', 'This week', 'G W']];
    if (orgId) list.push(['assigned', '📌', 'Assigned to me', 'G A']);
    if (orgId && PermissionGuard.canSeeManagement(orgId)) list.push(['review', '✅', 'Needs review', 'G R'], ['dashboard', '📊', 'Workload', 'G L'], ['team', '👥', 'Team & hierarchy', 'G E']);
    list.push(['account', '👤', 'My account', '']);
    return list.map(([view, icon, label, hint]) => ({ kind: 'Page', icon, label, hint, words: 'go open', run: () => Router.go(view) }));
  }

  function boards() {
    const seen = new Set();
    return [...ProjectManager.getPersonal(), ...ProjectManager.getShared(), ...ProjectManager.getOrgProjects(AuthManager.getActiveOrgId())]
      .filter(p => !seen.has(p.id) && seen.add(p.id))
      .map(p => ({ kind: 'Board', color: Utils.safeColor(p.color), label: p.name, hint: { org: 'Company', shared: 'Shared' }[p.scope] || 'Personal', words: 'board', run: () => Router.go('board', p.id) }));
  }

  function tasks() {
    return TaskManager.getVisible().map(t => ({
      kind: 'Task', color: Utils.safeColor(ProjectManager.getById(t.projectId)?.color), label: t.title,
      hint: `${ProjectManager.getById(t.projectId)?.name || ''} · ${TaskManager.STATUS_LABELS[t.status]}`,
      words: `${t.description || ''} ${(t.assigneeIds || []).map(OrgManager.userName).join(' ')}`,
      late: t.status === 'done' ? 1 : 0, taskId: t.id, run: () => App.openTask(t.id)
    }));
  }

  /** Every word must occur; matches in the name come before matches elsewhere, open tasks before done ones. */
  function search(query) {
    if (!AuthManager.getCurrentUser()) return [];
    const words = fold(query).split(/\s+/).filter(Boolean);
    const found = [...actions(), ...pages(), ...boards(), ...(words.length ? tasks() : [])].map(item => {
      const label = fold(item.label);
      const rest = fold(`${item.words} ${item.hint} ${item.kind}`);
      let score = item.late || 0;
      for (const w of words) {
        if (label.startsWith(w)) continue;
        if (label.includes(` ${w}`)) score += 2;
        else if (label.includes(w)) score += 4;
        else if (rest.includes(w)) score += 10;
        else return null;
      }
      return { ...item, score };
    }).filter(Boolean);
    const groups = Object.keys(MAX).map(kind => found.filter(i => i.kind === kind).sort((a, b) => a.score - b.score).slice(0, MAX[kind]));
    // The group holding the best match goes first.
    if (words.length) groups.sort((a, b) => (a[0]?.score ?? 99) - (b[0]?.score ?? 99));
    return groups.flat();
  }

  /* ── The dialog ── */
  const isOpen = () => $('paletteOverlay').classList.contains('active');
  const blocked = () => !!document.querySelector('.modal-overlay.active, .confirm-overlay.active');

  function open() {
    if (!AuthManager.getCurrentUser() || !$('appView').classList.contains('active') || blocked()) return;
    returnFocus = document.activeElement;
    $('paletteInput').value = '';
    $('paletteOverlay').classList.add('active');
    render();
    $('paletteInput').focus();
  }

  function close(restore = true) {
    if (!isOpen()) return;
    $('paletteOverlay').classList.remove('active');
    $('paletteInput').blur();
    if (restore && returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function render() {
    results = search($('paletteInput').value);
    index = 0;
    let kind = '';
    $('paletteList').innerHTML = results.map((r, i) => {
      const head = r.kind !== kind ? `<div class="palette-group" role="presentation">${{ Action: 'Actions', Page: 'Pages', Board: 'Boards', Task: 'Tasks' }[r.kind]}</div>` : '';
      kind = r.kind;
      return `${head}<div class="palette-item" role="option" id="palette-${i}" data-index="${i}">
        ${r.color ? `<span class="project-dot" style="background:${r.color}"></span>` : `<span class="palette-icon" aria-hidden="true">${r.icon}</span>`}
        <span class="palette-label">${esc(r.label)}</span><span class="palette-hint">${esc(r.hint)}</span></div>`;
    }).join('') || '<div class="palette-empty">Nothing found. Try a task, board or person.</div>';
    mark();
  }

  function mark() {
    $('paletteList').querySelectorAll('.palette-item').forEach((el, i) => {
      el.setAttribute('aria-selected', String(i === index));
      if (i === index) el.scrollIntoView({ block: 'nearest' });
    });
    if (results.length) $('paletteInput').setAttribute('aria-activedescendant', `palette-${index}`);
    else $('paletteInput').removeAttribute('aria-activedescendant');
  }

  function choose(i) {
    const item = results[i];
    if (!item) return;
    close(false);
    item.run();
  }

  function onInputKey(e) {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && results.length) { e.preventDefault(); index = (index + step + results.length) % results.length; mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(index); }
    else if (e.key === 'Tab') e.preventDefault(); // the field is the only stop in this dialog
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  }

  /* ── Shortcuts ── */
  function openHelp() { $('helpModal').classList.add('active'); $('helpClose').focus(); }
  function closeHelp() { $('helpModal').classList.remove('active'); }

  let waitingForPage = 0; // time "g" was pressed
  const onBoard = () => document.body.dataset.view === 'board';
  const press = selector => { const b = document.querySelector(selector); if (b && !b.disabled) b.click(); };

  /** Keys that belong to one page; null when the key means nothing there. */
  function pageKey(key) {
    if (onBoard()) {
      if (key === 'q') return () => document.querySelector('#board .quick-add-input')?.focus();
      if (key === 'f') return () => { press('#filterBtn'); if (!$('filterPop').hidden) $('filterSort').focus(); };
      if (key === 'v') return () => BoardRenderer.setDensity(BoardRenderer.getDensity() === 'compact' ? 'comfort' : 'compact');
    }
    const day = { ',': 'Previous', '.': 'Next' }[key];
    if (day && document.body.dataset.view === 'today') return () => press(`#viewToday [aria-label="${day} day"]`);
    if (day && document.body.dataset.view === 'week') return () => press(`#viewWeek [aria-label="${day} week"]`);
    return null;
  }
  const GO = { t: 'today', w: 'week', a: 'assigned', r: 'review', l: 'dashboard', e: 'team' };

  function onKey(e) {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      if (!$('appView').classList.contains('active')) return;
      e.preventDefault();
      if (isOpen()) close(); else open();
      return;
    }
    if (e.key === 'Escape') { closeHelp(); close(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.repeat) return;
    if (!$('appView').classList.contains('active') || blocked()) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const key = e.key.toLowerCase();
    const page = Date.now() - waitingForPage < 1200 ? GO[key] : null;
    waitingForPage = key === 'g' ? Date.now() : 0;
    const run = page ? () => Router.go(page)
      : key === 'n' ? () => ModalController.openTaskModal('todo')
        : key === '/' ? () => (document.body.dataset.view === 'board' ? $('searchInput').focus() : open())
          : key === 'b' ? () => App.toggleSidebar()
            : key === '?' ? openHelp
              : key === 'h' ? () => Tour.start()
              : pageKey(key) || extras.find(x => x.key && x.key === key)?.run || null;
    if (run) { e.preventDefault(); run(); }
  }

  function init() {
    $('paletteBtn').addEventListener('click', open);
    $('paletteInput').addEventListener('input', render);
    $('paletteInput').addEventListener('keydown', onInputKey);
    $('paletteOverlay').addEventListener('mousedown', e => { if (e.target.id === 'paletteOverlay') { e.preventDefault(); close(); } });
    $('paletteList').addEventListener('mousedown', e => e.preventDefault()); // keep focus in the field
    $('paletteList').addEventListener('click', e => { const el = e.target.closest('[data-index]'); if (el) choose(Number(el.dataset.index)); });
    $('helpClose').addEventListener('click', closeHelp);
    $('helpModal').addEventListener('click', e => { if (e.target.id === 'helpModal') closeHelp(); });
    document.addEventListener('keydown', onKey);
  }

  return { init, open, close, search, add };
})();
