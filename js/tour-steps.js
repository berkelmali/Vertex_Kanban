/* ═══════════════════════════════════════════
   TOUR STEPS — What the tour shows, and how it knows that you did it
   Vertex KANBAN System

   CHAPTERS  what the tour plays by itself, and what you can try, step by step
   The page around the copy reads only the words of these lists. What a step does (act, done …) runs
   in the copy of the app alone (js/sandbox.js), on the demo company there.

   A chapter with a start is one story: it begins at that place, and each step goes on where the one
   before ended. To begin in the middle, the steps before are done at once, unseen. Nothing is put
   in place for a step, so what you see is what the pointer (js/tour-hand.js) has done.
   The other chapters still put in place what each step needs (prepare, show).

   A place:  who (first name of a demo person), view, board; without a view any page will do
   A step:   say              what is happening; [with a mouse, on a touch screen] if that differs
             act              how it is done, with the pointer, as a person does it
             ask              [with a mouse, on a touch screen] if you can do it; null: there it is only shown
             lit, focus       what is lit, where the keyboard goes, when it is your turn
             win, via         the window the step happens in, a window on the way to it
             done, after      looks at what the app holds now, not at how you did it; what is lit then
             typed            what you write in this step: it is done only once you have stopped writing
             drawing          what a picture (js/tour-drawings.js) shows instead of the app
   ═══════════════════════════════════════════ */

const TourSteps = (() => {
  const EXAMPLE = 'Send the offer friday !high';
  const $ = selector => document.querySelector(selector);
  const DETAILS = '#taskDetailModal.active';
  const PALETTE = '#paletteOverlay.active';
  const narrow = () => innerWidth <= 768;

  /* ── The board in front of you ── */
  let made = null;   // the card you added: the later steps go on with it
  let before = null; // the board as it was when the step began

  const onBoard = () => TaskManager.getByProject(ProjectManager.getActive());
  const cardOf = task => [...document.querySelectorAll('#board .task-card')].find(c => c.dataset.taskId === task?.id) || null;
  const cardTitled = title => cardOf(onBoard().find(t => t.title === title));
  const button = (card, action) => card.querySelector(`[data-card-action="${action}"]`);
  const comments = () => onBoard().reduce((n, t) => n + TaskManager.getComments(t.id).length, 0);

  const mine = () => cardOf(TaskManager.getById(made));

  /* ── The demo company, put back to what a step needs if you have already done it ── */
  const me = () => AuthManager.getCurrentUser().userId;
  const named = (collection, name) => DataStore.find(collection, x => (x.title || x.name) === name)[0];
  const HACK = 'Weekend Hackathon';
  /** The person on the screen is not on the hackathon board (any more). */
  function offTheBoard() {
    const { id, members } = named('projects', HACK);
    if (members.some(m => m.userId === me())) DataStore.update('projects', id, { members: members.filter(m => m.userId !== me()) });
  }

  /** The company task with this title, as far along as the step needs it. */
  function work(title, status) {
    const task = named('tasks', title);
    made = task.id;
    if (task.status !== status) {
      DataStore.update('tasks', task.id, { status, submittedAt: status === 'inreview' ? new Date().toISOString() : null, approvedBy: null, approvedAt: null, completedAt: null });
      App.renderView();
    }
    return task;
  }
  const row = view => $(`${view} [data-open-task="${made}"]`);
  const status = () => TaskManager.getById(made)?.status;
  const pieces = () => TaskManager.getChildren(made).length;

  function showSidebar() {
    document.body.classList.remove('sidebar-collapsed');
    if (narrow()) $('#sidebar').classList.add('open');
  }

  /* ── The day ── */
  const today = () => PersonalPlanner.getPlan(Utils.dayStr());
  const unfinished = () => today().blocks.filter(b => !PersonalPlanner.isFinished(b)).length;
  const chosen = () => today().top.filter(Boolean).length;
  const planButton = () => $('#viewToday [data-plan-action="quick-plan"]');
  const HANDOVER = '#handoverOverlay.active';

  /* ═════════ THE CHAPTERS ═════════ */
  const DAY = { who: 'Can', view: 'today' };
  const SHARED = { who: 'Can', view: 'board', board: HACK };
  const PROJECT = { who: 'Deniz', view: 'board', board: 'Website Relaunch' };
  const LAUNCH = 'Conversion & analytics launch';
  const PRICING = 'Implement pricing page';
  const FORM = '#taskModal.active';
  const NOTE = '#promptOverlay.active';
  const LINK = 'PJ-DEMO-HACK';

  /** The sign-up form with an example in it. It is only to look at: nobody should type a password here. */
  function signUp(type) {
    $('#appView').classList.remove('active');
    $('#authView').classList.add('active');
    $('#registerTab').click();
    $(`#registerForm [value="${type}"]`).click();
    Object.entries({ regName: 'Ayla Kılıç', regEmail: 'ayla@example.com', regPassword: 'Only-an-example-1', regPassword2: 'Only-an-example-1', regOrgName: 'Acme Studio' }).forEach(([id, value]) => {
      $(`#${id}`).value = value;
      $(`#${id}`).dispatchEvent(new Event('input', { bubbles: true }));
    });
    $('#authView').inert = true;
  }

  const stacked = () => $('[data-density="compact"]');
  /** Pointing at a card draws the threads to its pieces. */
  const pointAtMine = () => mine()?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
  /** Later, if this step is still on the screen then. */
  function soon(fn, ready) {
    const step = now;
    ready.then(() => { if (now === step) Sandbox.quietly(fn); }, () => {});
  }
  const rest = ms => new Promise(done => setTimeout(done, ms));

  const closeDay = () => $('#viewToday [data-plan-action="close-day"]');
  /** A day with a company task still open: closing it asks for a handover note. */
  function workLeft() {
    if (PersonalPlanner.handoverTasks().length && unfinished()) return;
    const task = TaskManager.getAssignedTo(me(), AuthManager.getActiveOrgId()).find(t => t.status !== 'done');
    PersonalPlanner.removeTaskFromPlan(task.id, { silent: true }); // from tomorrow, where closing the day has put it
    PersonalPlanner.addTaskToDay(task.id, Utils.dayStr(), null, { silent: true });
    App.renderView();
  }

  /* ═════════ YOUR BOARD ═════════ */
  const { copy } = Sandbox;
  const touch = () => !matchMedia('(hover:hover) and (pointer:fine)').matches;
  const ASKS = '#confirmOverlay.active';
  const SPLIT = 'Plan team offsite';
  const COPIED = 'Renew passport';

  const ids = {};                                        // the tasks the tour has made, by what they are for
  const task = key => TaskManager.getById(ids[key]);
  const card = key => () => cardOf(task(key));
  const titled = title => () => cardTitled(title);
  const inCard = (find, selector) => () => find()?.querySelector(selector) || null;
  const added = () => (before.board === ProjectManager.getActive() ? onBoard().find(t => !before.status.has(t.id)) : undefined); // elsewhere every task would look new
  const moved = (from, to) => onBoard().some(t => before.status.get(t.id) === from && t.status === to);
  const day = n => Utils.addDays(Utils.dayStr(), n);
  const value = id => $(`#${id}`)?.value;
  const boardLink = name => () => [...document.querySelectorAll('#sidebarNav .project-item')].find(a => a.textContent.includes(name));

  /** Uses a button of a card. They come up when a mouse points at it; on a touch screen they are in the card's details. */
  async function onCard(find, action, detail = action) {
    if (!touch()) {
      await Hand.point(find);
      await Hand.see(.6);
      await Hand.press(inCard(find, `[data-card-action="${action}"]`));
      return;
    }
    await Hand.press(inCard(find, '.task-card-title'));
    await Hand.see(.6);
    await Hand.press(`${DETAILS} [data-detail-action="${detail}"]`);
  }

  async function closeDetails() {
    if (ModalController.isDetailOpen()) await Hand.press('#detailClose');
  }

  async function fromMenu(find, item) {
    await Hand.point(find);
    await Hand.press(inCard(find, '.task-card-menu'));
    await Hand.see(.8);
    await Hand.press(`.context-menu [data-menu="${item}"]`);
  }

  /** On a phone the sidebar is behind ☰. */
  async function openSidebar() {
    if (narrow() && !$('#sidebar.open')) await Hand.press('#menuToggle');
  }

  const nextReport = () => onBoard().find(t => t.title === task('report')?.title && t.status === 'todo');

  const GOALS = { who: 'Deniz', view: 'board', board: 'Personal Goals' };
  const INFORM = { ...GOALS, win: FORM };

  const BOARD = {
    id: 'board', title: 'Your board', line: 'Add tasks, move them, open them, change them, and undo what went wrong.', minutes: 4,
    start: { who: 'Deniz', view: 'board', board: 'Website Relaunch' },
    steps: [
      {
        who: 'Deniz', say: 'Your boards are in the sidebar. A personal board is private: only you can see it.',
        ask: ['Click Personal Goals in the sidebar', 'Tap ☰, then Personal Goals'],
        lit: () => $('#sidebar.open') || (narrow() ? $('#menuToggle') : boardLink(GOALS.board)()), focus: boardLink(GOALS.board),
        act: async () => { await openSidebar(); await Hand.press(boardLink(GOALS.board)); },
        done: () => Sandbox.isAt(GOALS), after: () => $('#board')
      },
      {
        ...GOALS, say: 'Every task is a card. It goes from To Do to In Progress to Done.',
        lit: () => $('#board'),
        act: async () => {
          for (const status of ['todo', 'inprogress', 'done']) { await Hand.point(`#board .column[data-status="${status}"] .column-title`); await Hand.see(.8); }
        }
      },
      {
        ...GOALS, say: 'Type a task the way you would say it. A day and a !priority are understood.',
        ask: [`Type “${EXAMPLE}” under To Do and press Enter`, 'Tap the line under To Do, type a task and press Enter'],
        lit: () => $('#board [data-quick-add="todo"]')?.parentElement, focus: () => $('#board [data-quick-add="todo"] .quick-add-input'),
        act: async () => {
          await Hand.type('#board [data-quick-add="todo"] .quick-add-input', EXAMPLE);
          await Hand.see(1.6); // what has been understood is under the line
          await Hand.keys('Enter');
          Hand.done();
        },
        done: () => { ids.offer = added()?.id || ids.offer; return !!added(); }, after: () => card('offer')()
      },
      {
        ...GOALS, say: 'Need more than one line? Add Task opens the whole form.',
        ask: ['Press Add Task, then type a title and a description', 'Tap Add Task, then type a title and a description'],
        via: FORM, lit: () => $(`${FORM} .form-group:has(#taskDesc)`) || $(`${FORM} .modal`) || $('#board [data-add-status="todo"]'), focus: () => $('#board [data-add-status="todo"]'),
        act: async () => {
          await Hand.press('#board [data-add-status="todo"]');
          await Hand.type('#taskTitle', 'Write the weekly report');
          await Hand.type('#taskDesc', 'The numbers from sales, and three lines on what comes next.');
        },
        typed: () => `${value('taskTitle')}\n${value('taskDesc')}`,
        done: () => !!$(FORM) && !!value('taskTitle').trim() && !!value('taskDesc').trim()
      },
      {
        ...INFORM, say: 'How much does it matter, and has it begun already?',
        ask: ['Choose High as the priority and In Progress as the status', 'Choose High as the priority and In Progress as the status'],
        lit: () => $('#taskForm .form-row:has(#taskPriority)'), focus: () => $('#taskPriority'),
        act: async () => { await Hand.choose('#taskPriority', 'high'); await Hand.choose('#taskStatus', 'inprogress'); },
        done: () => value('taskPriority') === 'high' && value('taskStatus') === 'inprogress'
      },
      {
        ...INFORM, say: 'Give it a due date, and a reminder if you want to hear about it in time.',
        ask: ['Pick a due date and a reminder', 'Pick a due date and a reminder'],
        lit: () => $('#taskForm .form-row:has(#taskDue)'), focus: () => $('#taskDue'),
        act: async () => { await Hand.date('#taskDue', day(2)); await Hand.date('#taskReminder', `${day(2)}T09:00`); },
        done: () => !!value('taskDue') && !!value('taskReminder')
      },
      {
        ...INFORM, say: 'Does it come back? Say how often. Then create it.',
        ask: ['Choose Every week, then press Create Task', 'Choose Every week, then tap Create Task'],
        lit: () => [$('#repeatGroup'), $('#taskModalSave')], focus: () => $('#taskRepeat'),
        act: async () => { await Hand.choose('#taskRepeat', 'weekly'); await Hand.see(); await Hand.press('#taskModalSave'); await Hand.point(titled('Write the weekly report')); await Hand.see(); },
        done: () => { const t = added(); ids.report = t?.id || ids.report; return !!t; }, after: () => card('report')()
      },
      {
        ...GOALS, say: ['Point at a card and it comes forward with what you can do next.', 'Tap a card, and below are the things you can do next.'],
        ask: ['Point at “Send the offer” and press Start', 'Tap “Send the offer”, then ▶ Start'],
        via: DETAILS, lit: () => $(`${DETAILS} [data-detail-action="start"]`) || card('offer')(), focus: () => card('offer')(),
        act: async () => { await onCard(card('offer'), 'start'); await closeDetails(); await Hand.see(); },
        done: () => moved('todo', 'inprogress'), after: () => $(`${DETAILS} .modal`) || card('offer')()
      },
      {
        ...GOALS, say: ['Or take a card and drop it where it belongs.', 'Start moves any card on. With a mouse you can also drag it.'],
        ask: [`Drag “${SPLIT}” to In Progress`, null],
        lit: () => [titled(SPLIT)(), $('#board .column[data-status="inprogress"]')], focus: titled(SPLIT),
        act: async () => {
          if (touch()) { await onCard(titled(SPLIT), 'start'); await closeDetails(); } else await Hand.drag(titled(SPLIT), '#board .column[data-status="inprogress"] .column-body');
        },
        done: () => moved('todo', 'inprogress'), after: titled(SPLIT)
      },
      {
        ...GOALS, say: 'Open a card to see everything about it.',
        ask: ['Click “Send the offer”', 'Tap “Send the offer”'],
        lit: card('offer'), focus: card('offer'),
        act: async () => { await closeDetails(); await Hand.press(inCard(card('offer'), '.task-card-title')); await Hand.see(2); },
        done: () => ModalController.isDetailOpen(), after: () => $(`${DETAILS} .modal`), via: DETAILS
      },
      {
        ...GOALS, win: DETAILS, say: 'Write down how it is going. Web addresses become links.',
        ask: ['Write a comment and press Post', 'Write a comment and tap Post'],
        lit: () => $('#detailBody .activity-composer'), focus: () => $('#commentInput'),
        act: async () => {
          await Hand.type('#commentInput', 'The draft is ready: https://example.com/offer');
          await Hand.press('#commentPost');
          await Hand.point('#detailBody .activity-list .activity-text');
          await Hand.see(1.5);
        },
        done: () => comments() > before.comments, after: () => $('#detailBody .activity-list')
      },
      {
        ...GOALS, say: 'Something has changed? Edit it, and save.',
        ask: ['Press Edit, change the priority to Critical and press Save Changes', 'Tap Edit, change the priority to Critical and tap Save Changes'],
        via: `${DETAILS}, ${FORM}`, lit: () => ($(FORM) ? [$('#taskForm .form-row:has(#taskPriority)'), $('#taskModalSave')] : $(`${DETAILS} [data-detail-action="edit"]`) || card('offer')()),
        focus: () => $(`${DETAILS} [data-detail-action="edit"]`) || card('offer')(),
        act: async () => {
          await Hand.press(`${DETAILS} [data-detail-action="edit"]`);
          await Hand.type('#taskDesc', 'They want it before the weekend.');
          await Hand.choose('#taskPriority', 'critical');
          await Hand.press('#taskModalSave');
          await Hand.point(card('offer'));
          await Hand.see();
        },
        done: () => !$(FORM) && task('offer')?.priority === 'critical', after: () => card('offer')()
      },
      {
        ...GOALS, say: 'Finish work that repeats, and the next one opens by itself, a week later.',
        ask: ['Point at “Write the weekly report” and press Complete', 'Tap “Write the weekly report”, then 🏁 Complete'],
        via: DETAILS, lit: () => $(`${DETAILS} [data-detail-action="complete"]`) || card('report')(), focus: () => card('report')(),
        act: async () => {
          await onCard(card('report'), 'complete');
          await closeDetails();
          await Hand.see();
          await Hand.point(() => cardOf(nextReport()));
          await Hand.see(1.5);
        },
        done: () => task('report')?.status === 'done', after: () => $('#board')
      },
      {
        ...GOALS, say: ['The ⋯ on a card has more. Delete asks first, and for a few seconds you can still take it back.', 'Delete asks first, and for a few seconds you can still take it back.'],
        ask: ['Press ⋯ on “Send the offer”, then Delete, and then Undo', 'Tap “Send the offer”, then Delete, and then Undo'],
        via: `${ASKS}, ${DETAILS}`, lit: () => (before.gone && [...document.querySelectorAll('.toast.has-action:not(.removing)')].at(-1)) || $(`${ASKS} .confirm-dialog`) || $('.context-menu') || $(`${DETAILS} [data-detail-action="delete"]`) || card('offer')(), focus: () => card('offer')(),
        act: async () => {
          if (touch()) await onCard(card('offer'), 'delete'); else await fromMenu(card('offer'), 'delete');
          await Hand.see(1.2);
          await Hand.press('#confirmOk');
          const news = () => [...document.querySelectorAll('.toast.has-action:not(.removing)')].at(-1); // others may still be there
          const undo = () => news()?.querySelector('.toast-action');
          await Hand.wait(undo);
          news().dispatchEvent(new MouseEvent('mouseenter')); // it stays, however long you pause here
          await Hand.see();
          await Hand.press(undo);
          await Hand.point(card('offer'));
          await Hand.see();
        },
        // Gone, and there again.
        done: () => { before.gone ||= !task('offer'); return before.gone && !!task('offer'); }, after: () => card('offer')()
      }
    ]
  };

  /* ═════════ BIGGER JOBS ═════════ */
  const PIECE = 'Ask three hotels for a price';
  const GARDEN = 'Garden';
  const childRow = title => () => [...document.querySelectorAll('#detailBody .chain-child-row')].find(r => r.textContent.includes(title));
  const partOf = title => onBoard().filter(t => t.parentTaskId && TaskManager.getById(t.parentTaskId)?.title === title);

  const CARDS = {
    id: 'cards', title: 'Bigger jobs and more boards', line: 'Split a job into pieces, copy and plan cards, and make boards of your own.', minutes: 4,
    start: GOALS,
    steps: [
      {
        ...GOALS, say: 'Is it a big one? Split it into pieces you can finish.',
        ask: [`Point at “${SPLIT}”, press ↳ Split, type a title and press Create Sub-task`, `Tap “${SPLIT}”, then ↳ Add sub-task, type a title and tap Create Sub-task`],
        via: `${FORM}, ${DETAILS}`, lit: () => $(`${FORM} .modal`) || $('#detailDelegateBtn') || titled(SPLIT)(), focus: titled(SPLIT),
        act: async () => {
          if (touch()) { await Hand.press(inCard(titled(SPLIT), '.task-card-title')); await Hand.press('#detailDelegateBtn'); } else await onCard(titled(SPLIT), 'delegate');
          await Hand.type('#taskTitle', PIECE);
          await Hand.press('#taskModalSave');
          await Hand.see();
        },
        done: () => partOf(SPLIT).length > 0 && !$(FORM), after: titled(SPLIT)
      },
      {
        ...GOALS, say: 'You can add the next piece from inside the card too.',
        ask: [`Open “${SPLIT}”, press Add sub-task, type a title and create it`, `Tap “${SPLIT}”, then Add sub-task, type a title and create it`],
        via: `${FORM}, ${DETAILS}`, lit: () => $(`${FORM} .modal`) || $('#detailDelegateBtn') || titled(SPLIT)(), focus: titled(SPLIT),
        act: async () => {
          await Hand.press(inCard(titled(SPLIT), '.task-card-title'));
          await Hand.see();
          await Hand.press('#detailDelegateBtn');
          await Hand.type('#taskTitle', 'Choose the date together');
          await Hand.press('#taskModalSave');
          await Hand.see();
        },
        done: () => !!added(), after: titled(SPLIT)
      },
      {
        ...GOALS, say: ['The card counts its pieces. Point at it, and threads lead to them.', 'The card counts its pieces, and each piece says what it belongs to.'],
        lit: () => $('#board'),
        act: async () => { await Hand.point(titled(SPLIT)); await Hand.see(3); }
      },
      {
        ...GOALS, say: 'From a card you go to its pieces, and from a piece back to the whole.',
        ask: [`Open “${SPLIT}”, then the piece in it`, `Tap “${SPLIT}”, then the piece in it`],
        via: DETAILS, lit: () => $(`${DETAILS} .chain-child-list`) || $(`${DETAILS} .parent-link`) || titled(SPLIT)(), focus: titled(SPLIT),
        act: async () => {
          await Hand.press(inCard(titled(SPLIT), '.task-card-title'));
          await Hand.see();
          await Hand.press(childRow(PIECE));
          await Hand.see(1.5);
          await Hand.press('#detailBody .parent-link');
          await Hand.see();
          await Hand.press('#detailClose');
        },
        done: () => !!$(`${DETAILS} .parent-link`), after: () => $(`${DETAILS} .parent-link`)
      },
      {
        ...GOALS, say: 'Finishing the whole while a piece is still open? Vertex asks first.',
        ask: [`Start “${SPLIT}”, press Complete, and answer with Cancel`, `Open “${SPLIT}”, tap Start and Complete, and answer with Cancel`],
        via: `${DETAILS}, ${ASKS}`, lit: () => $(`${ASKS} .confirm-dialog`) || $(`${DETAILS} .detail-footer`) || titled(SPLIT)(), focus: titled(SPLIT),
        act: async () => {
          await closeDetails();
          await onCard(titled(SPLIT), 'start');
          if (touch()) await Hand.press(`${DETAILS} [data-detail-action="complete"]`); else await onCard(titled(SPLIT), 'complete');
          before.asked = !!$(ASKS);
          await Hand.see(2);
          await Hand.press('#confirmCancel');
          await closeDetails();
        },
        done: () => { before.asked ||= !!$(ASKS); return before.asked && !$(ASKS); }, after: titled(SPLIT)
      },
      {
        ...GOALS, say: 'Nearly the same task again? Duplicate the card.',
        ask: [`Press ⋯ on “${COPIED}”, then Duplicate`, `Tap the corner of “${COPIED}”, then Duplicate`],
        via: DETAILS, lit: () => $('.context-menu') || titled(COPIED)(), focus: titled(COPIED),
        act: async () => { await closeDetails(); await fromMenu(titled(COPIED), 'duplicate'); await Hand.point(() => cardOf(added())); await Hand.see(); },
        done: () => !!added(), after: () => $('#board .column[data-status="todo"]')
      },
      {
        ...GOALS, say: '☀ puts a card into your plan for today. Press it again to take it out.',
        ask: [`Point at “${COPIED}” and press ☀ Today`, `Tap “${COPIED}”, then ☀ Add to today`],
        via: DETAILS, lit: () => $(`${DETAILS} [data-detail-action="plan"]`) || titled(COPIED)(), focus: titled(COPIED),
        act: async () => {
          await onCard(titled(COPIED), 'plan');
          await closeDetails();
          await Hand.see(1.5);
          await Hand.press(inCard(titled(COPIED), '[data-card-action="unplan"]'));
          await Hand.see();
        },
        done: () => { const t = onBoard().find(x => x.title === COPIED); before.planned ||= !!t && PersonalPlanner.isPlanned(t.id); return before.planned; }, after: titled(COPIED)
      },
      {
        ...GOALS, say: 'Nothing you typed gets lost by mistake: a form you changed asks before it closes.',
        ask: [`Press Edit on “${COPIED}”, type something, then press Esc`, `Open “${COPIED}”, tap Edit, type something, then tap ×`],
        via: `${FORM}, ${ASKS}, ${DETAILS}`, lit: () => $(`${ASKS} .confirm-dialog`) || $(`${FORM} .modal`) || $(`${DETAILS} [data-detail-action="edit"]`) || titled(COPIED)(), focus: titled(COPIED),
        act: async () => {
          await closeDetails();
          await onCard(titled(COPIED), 'edit');
          await Hand.type('#taskDesc', 'Two photos, and the old one');
          if (touch()) await Hand.press('#taskModalClose'); else await Hand.keys('Escape');
          before.asked = !!$(ASKS);
          await Hand.see(1.5);
          await Hand.press('#confirmCancel');
          await Hand.see();
          await Hand.press('#taskModalClose');
          await Hand.press('#confirmOk');
        },
        done: () => { before.asked ||= !!$(ASKS); return before.asked && !$(ASKS); }, after: () => $(`${FORM} .modal`) || titled(COPIED)()
      },
      {
        ...GOALS, say: 'The + beside a heading makes another board. This one is for you alone.',
        ask: ['Press + beside Personal boards, type a name, choose a colour and press Create', 'Tap ☰ and + beside Personal boards, type a name, choose a colour and tap Create'],
        via: '#projectModal.active', lit: () => $('#projectModal.active .modal') || (narrow() && !$('#sidebar.open') ? $('#menuToggle') : $('[data-new-project="personal"]')), focus: () => $('[data-new-project="personal"]'),
        who: 'Deniz', view: undefined, board: undefined,
        act: async () => {
          await openSidebar();
          await Hand.press('[data-new-project="personal"]');
          await Hand.type('#projectName', GARDEN);
          await Hand.type('#projectDesc', 'What to plant, and when');
          await Hand.press('#colorPicker [data-color="#22c55e"]');
          await Hand.press('#projectModalSave');
          await Hand.see(1.5);
        },
        done: () => { before.boards ??= ProjectManager.getPersonal().length; return ProjectManager.getPersonal().length > before.boards; }, after: () => $('#board')
      },
      {
        who: 'Deniz', say: ['You do not need it any more? Right-click a board of yours in the sidebar to delete it.', 'You do not need it any more? With a mouse, right-click a board of yours to delete it.'],
        ask: ['Right-click the new board and press Delete', null],
        via: ASKS, lit: () => $(`${ASKS} .confirm-dialog`) || (narrow() && !$('#sidebar.open') ? $('#menuToggle') : $('#sidebarNav .project-item.active')), focus: () => $('#sidebarNav .project-item.active'),
        act: async () => {
          await openSidebar();
          await Hand.press('#sidebarNav .project-item.active', { right: true });
          await Hand.see(1.5);
          await Hand.press('#confirmOk');
          await Hand.see();
        },
        done: () => { before.boards ??= ProjectManager.getPersonal().length; return ProjectManager.getPersonal().length < before.boards; }, after: () => $('#sidebarNav')
      }
    ]
  };

  const CHAPTERS = [BOARD, CARDS, {
    id: 'day', title: 'Your day', line: 'Plan today, look at the week, and close the day.', minutes: 1,
    steps: [
      {
        ...DAY, say: 'Today is a page of your own. Nobody else can see it, not even your boss.',
        lit: () => $('#viewToday .planner-head')
      },
      {
        ...DAY, say: 'Bring work from any of your boards into your day. Its status stays the same in both places.',
        ask: ['Press + beside a task, or drag it onto an hour', 'Tap + beside a task'],
        prepare: () => {
          if (!planButton()) PersonalPlanner.removeTaskFromPlan(today().blocks.find(b => b.taskId).taskId, { silent: true });
          before.blocks = new Set(today().blocks.map(b => b.id));
          before.chosen = chosen();
        },
        lit: () => $('#viewToday .side-card'), focus: planButton,
        done: () => today().blocks.some(b => !before.blocks.has(b.id)) || chosen() > before.chosen,
        after: () => [...document.querySelectorAll('#viewToday .plan-block')].find(b => !before.blocks.has(b.dataset.blockId)) || $('#viewToday .focus3'),
        act: () => Hand.press(planButton())
      },
      {
        ...DAY, say: 'The three things that matter most go to the top.',
        lit: () => $('#viewToday .focus3')
      },
      {
        ...DAY, say: 'Small things go into your to-dos, and thoughts into your notes.',
        lit: () => [...document.querySelectorAll('#viewToday .side-card')].slice(1)
      },
      {
        ...DAY, view: 'week', say: 'This week puts your plans and everything that is due side by side.',
        lit: () => $(narrow() ? '#viewWeek .is-today' : '#viewWeek .week-grid')
      },
      {
        ...DAY, say: 'Not everything got done? Close the day.',
        ask: ['Press 🌙 Close the day', 'Tap 🌙 Close the day'],
        prepare: workLeft, lit: closeDay, focus: closeDay,
        done: () => !!$(HANDOVER), after: () => $(`${HANDOVER} .confirm-dialog`),
        act: () => Hand.press(closeDay())
      },
      {
        ...DAY, say: 'Tell the others where the work stands. What you did not finish moves to tomorrow.',
        ask: ['Write a line, or none, and press Close the day', 'Write a line, or none, and tap Close the day'],
        prepare: () => { workLeft(); before.left = unfinished(); closeDay().click(); },
        win: HANDOVER, lit: () => $(`${HANDOVER} .confirm-dialog`), focus: () => $('#handoverList input'),
        done: () => unfinished() < before.left, after: () => [$('#viewToday .planner-head'), $('#viewToday .focus3')],
        act: async () => {
          await Hand.type(() => $('#handoverList input'), 'API done, two tests are missing');
          await Hand.press($('#handoverOk'));
        }
      }
    ]
  }, {
    id: 'share', title: 'Share and join', line: 'Invite people to a board, by name or with a link.', minutes: 1,
    steps: [
      {
        ...SHARED, say: 'You can share a board with anyone. Nobody needs a company for that.',
        ask: ['Press Share', 'Tap Share'],
        lit: () => $('#shareBtn'), focus: () => $('#shareBtn'),
        done: () => ShareDialog.isOpen(), after: () => $('#shareModal .modal'),
        act: () => Hand.press($('#shareBtn'))
      },
      {
        ...SHARED, say: 'Invite someone by their Vertex ID. Editors change tasks, Viewers read and comment.',
        prepare: () => {
          ShareDialog.open(ProjectManager.getActive());
          $('#shareHandle').value = 'ayla.kilic';
        },
        win: '#shareModal.active', lit: () => $('#shareBody .share-section')
      },
      {
        ...SHARED, say: 'Or send a link. Whoever opens it can join, until it expires or you take it back.',
        prepare: () => ShareDialog.open(ProjectManager.getActive()),
        win: '#shareModal.active', lit: () => $('#shareBody .share-section:has(#shareLinkRole)')
      },
      {
        who: 'Deniz', say: 'This is what people see when they open your link.',
        ask: ['Press Accept & join', 'Tap Accept & join'],
        prepare: () => {
          offTheBoard();
          DataStore.update('invites', DataStore.find('invites', i => i.code === LINK)[0].id, { revoked: false });
          Router.follow(`#invite=${LINK}`);
        },
        win: '#confirmOverlay.active', lit: () => $('#confirmOverlay.active .confirm-dialog'), focus: () => $('#confirmOk'),
        done: () => !!Sandbox.boardNamed(HACK), after: () => $('#board'),
        act: () => Hand.press($('#confirmOk'))
      },
      {
        who: 'Mert', view: 'account', say: 'An invitation by Vertex ID waits in the app until you accept or decline it.',
        prepare: () => {
          offTheBoard();
          DataStore.update('invites', DataStore.find('invites', i => i.targetUserId === me())[0].id, { status: 'pending', revoked: false });
          App.renderView();
        },
        lit: () => $('#viewAccount .invite-cards')?.parentElement
      },
      {
        ...SHARED, say: 'The bell keeps what is meant for you: invitations, new work, reviews and comments.',
        show: () => $('#notifBtn').click(), lit: () => $('#notifPanel.open')
      }
    ]
  }, {
    id: 'company', title: 'Your company', line: 'Who does what: hand out work, review it, and see who has too much.', minutes: 2,
    steps: [
      {
        who: 'Deniz', view: 'team', say: 'A company has an Owner, Managers and Employees. Each sees the work their place allows.',
        lit: () => $('#viewTeam .org-chart')
      },
      {
        who: 'Deniz', view: 'team', say: 'Bring people in by Vertex ID or with a link, and say who they report to.',
        lit: () => $('#viewTeam .invite-card')
      },
      {
        ...PROJECT, say: 'Company boards have one more column: In Review, for work that waits for approval.',
        lit: () => $('#board .column[data-status="inreview"]')
      },
      {
        ...PROJECT, who: 'Mert', say: 'Too big for one person? A manager hands out a piece of it.',
        ask: ['Point at the lit card and press ↳ Delegate', 'Tap the lit card, then ↳ Delegate a piece'],
        prepare: () => work(LAUNCH, 'inprogress'), focus: mine, via: DETAILS,
        lit: () => $(`${DETAILS} #detailDelegateBtn`) || mine(),
        done: () => !!$(FORM), after: () => $(`${FORM} .modal`),
        act: () => Hand.press(button(mine(), 'delegate'))
      },
      {
        ...PROJECT, who: 'Mert', say: 'Say what the piece is, who does it and by when. Owners can choose anyone, managers their team.',
        ask: ['Choose Can as the assignee, then press Delegate Task', 'Choose Can as the assignee, then tap Delegate Task'],
        prepare: () => {
          work(LAUNCH, 'inprogress');
          before.pieces = pieces();
          ModalController.openTaskModal('todo', null, { parentTaskId: made });
          $('#taskTitle').value = 'Write the launch email';
        },
        // After the window has given its first field the focus. On a touch screen that would open the keyboard.
        show: () => { if (matchMedia('(hover:hover)').matches) soon(() => $('#assigneeInput').focus(), rest(260)); },
        win: FORM, lit: () => $(`${FORM} .modal`), focus: () => $('#taskTitle'),
        done: () => pieces() > before.pieces, after: mine,
        act: async () => {
          $('#assigneeInput').focus();
          await Hand.type(() => $('#assigneeInput'), 'Can');
          await Hand.pace(400);
          $('#assigneeInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await Hand.press($('#taskModalSave'));
        }
      },
      {
        ...PROJECT, who: 'Mert', say: 'Threads lead from the card to its pieces, and it counts how many are done.',
        prepare: () => work(LAUNCH, 'inprogress'), show: pointAtMine, lit: mine
      },
      {
        who: 'Can', view: 'assigned', say: 'Employees find their work under Assigned to me. When it is done, it goes to review.',
        ask: ['Press Send for review, and add a note if you like', 'Tap Send for review, and add a note if you like'],
        prepare: () => { work(PRICING, 'inprogress'); $('[data-assigned-filter="active"]').click(); }, via: DETAILS,
        lit: () => $(`${NOTE} .confirm-dialog`) || row('#viewAssigned'), focus: () => row('#viewAssigned')?.querySelector('[data-ws-action="submit"]'),
        done: () => status() === 'inreview', after: () => $('[data-assigned-filter="review"]'),
        act: async () => {
          await Hand.press(row('#viewAssigned').querySelector('[data-ws-action="submit"]'));
          await Hand.type(() => $('#promptInput'), 'The totals are right now');
          await Hand.press($('#promptOk'));
        }
      },
      {
        who: 'Mert', view: 'review', say: 'Their manager approves it, or asks for a revision and says what is missing.',
        ask: ['Press Approve or Request revision', 'Tap Approve or Request revision'],
        prepare: () => work(PRICING, 'inreview'), via: DETAILS,
        lit: () => $(`${NOTE} .confirm-dialog`) || row('#viewReview'), focus: () => row('#viewReview')?.querySelector('[data-ws-action="approve"]'),
        done: () => status() !== 'inreview', after: () => $('#viewReview .review-grid'),
        act: () => Hand.press(row('#viewReview').querySelector('[data-ws-action="approve"]'))
      },
      {
        who: 'Deniz', view: 'dashboard', say: 'Workload shows what is late and what is due. Every number leads to its tasks.',
        lit: () => [$('#viewDashboard .kpi-grid'), $('#viewDashboard .chart-grid')]
      },
      {
        ...PROJECT, say: 'You can be in several companies with one account. Here you go from one to another.',
        // Once a phone has slid the sidebar in.
        prepare: showSidebar, show: () => soon(() => $('#orgSwitcher').click(), Promise.all($('#sidebar').getAnimations().map(a => a.finished))),
        lit: () => [$('#orgSwitcher'), $('.popover-menu')]
      }
    ]
  }, {
    id: 'find', title: 'Find and adjust', line: 'Get anywhere with a few keys, and make the board yours.', minutes: 1,
    steps: [
      {
        ...PROJECT, say: 'One search finds every task, board, page and action.',
        ask: ['Press Ctrl + K, type “pricing” and press Enter', 'Tap ⚡, type “pricing” and tap the task'],
        via: PALETTE, lit: () => $(`${PALETTE} .palette`) || $('#paletteBtn'), focus: () => $('#paletteBtn'),
        done: () => ModalController.isDetailOpen(), after: () => $(`${DETAILS} .modal`),
        act: async () => {
          await Hand.press($('#paletteBtn'));
          await Hand.type(() => $('#paletteInput'), 'pricing');
          await Hand.pace(700);
          await Hand.press($('#paletteList .palette-item'));
        }
      },
      {
        ...PROJECT, say: 'Search the board as you type, or filter and sort it by date, priority and person.',
        show: () => $('#filterBtn').click(), lit: () => [$('#searchBox'), $('#filterBtn'), $('#filterPop')]
      },
      {
        ...PROJECT, say: 'The line above the board says how far you are, what is overdue and what is due soon.',
        lit: () => $('#boardSummary')
      },
      {
        ...PROJECT, say: 'A long column? With a mouse, Stacked folds the cards into a deck.',
        ask: ['Press Stacked', null],
        lit: () => (stacked()?.checkVisibility() ? stacked() : $('#board')), focus: stacked,
        done: () => BoardRenderer.getDensity() === 'compact', after: () => $('#board'),
        act: () => Hand.press(stacked())
      },
      {
        ...PROJECT, say: 'Light or dark? Vertex follows your device until you choose.',
        ask: ['Press the moon or the sun', 'Tap the moon or the sun'],
        prepare: () => { before.theme = Theme.resolved(); }, lit: () => $('#themeBtn'), focus: () => $('#themeBtn'),
        done: () => Theme.resolved() !== before.theme, after: () => $('#themeBtn'),
        act: () => Hand.press($('#themeBtn'))
      },
      {
        ...PROJECT, say: 'Nearly everything has a key of its own. Press ? in Vertex to see them all.',
        show: () => $('#helpModal').classList.add('active'), lit: () => $('#helpModal .modal')
      }
    ]
  }, {
    id: 'account', title: 'Your account', line: 'Sign up, choose your @name, keep quiet hours, and save a backup.', minutes: 1,
    steps: [
      {
        who: 'Deniz', say: 'Sign up just for yourself, with a new company, or with an invitation you were sent.',
        prepare: () => signUp('create'), lit: () => $('#registerForm .account-types')
      },
      {
        who: 'Deniz', say: 'Your Vertex ID is your name in Vertex. You see at once if it is free, and how strong your password is.',
        prepare: () => signUp('personal'), lit: () => [$('#regHandle').closest('.form-group'), $('#regPassword').closest('.form-group')]
      },
      {
        who: 'Deniz', view: 'account', say: 'Under My account you change your name, photo, colour and password.',
        lit: () => $('#viewAccount .account-card')
      },
      {
        who: 'Deniz', view: 'account', say: 'Need quiet? Messages from others wait while you focus, and outside your working hours.',
        ask: ['Press Focus for 1 hour', 'Tap Focus for 1 hour'],
        prepare: () => { if (QuietHours.get().focusUntil) QuietHours.endFocus(); App.renderView(); },
        lit: () => $('#quietForm').parentElement, focus: () => $('[data-acc="focus-hour"]'),
        done: () => !!QuietHours.get().focusUntil, after: () => $('#quietForm').parentElement,
        act: () => Hand.press($('[data-acc="focus-hour"]'))
      },
      {
        who: 'Deniz', view: 'account', say: 'Your work is yours: save all of it as a file, or one board as a table for Excel.',
        lit: () => $('[data-acc="backup-all"]').closest('.account-card')
      }
    ]
  }, {
    id: 'everywhere', title: 'Everywhere', line: 'On all your devices, on the Windows desktop, and who can see what.', minutes: 1,
    steps: [
      { drawing: 'cloud', say: 'With a cloud account your boards are on all your devices. What one person changes, the others see right away.' },
      { drawing: 'who', say: 'Your day stays yours. For everything else you know who can see it.' },
      { drawing: 'windows', say: 'There is a Windows app too. It waits beside the clock, can start with Windows, and tells you what is new.' },
      { drawing: 'widgets', say: 'Its widgets keep the day on your desktop. Tick things off or add a task there, without opening Vertex.' }
    ]
  }];

  if (!Sandbox.inside) {
    const words = ({ id, title, say, ask, act, drawing, line, minutes, start, steps }) => ({ id, title, say, ask, shown: !!act, drawing, line, minutes, story: !!start, steps: steps?.map(words) });
    return { EXAMPLE, CHAPTERS: CHAPTERS.map(words) };
  }

  /* ═════════ IN THE COPY ═════════ */
  let now = null;    // the step on the screen
  let here = '';     // that step, as "chapter/number"
  let stands = '';   // the step that can begin right here, without anything put in place for it
  let seen = false;  // the pointer has done it for you
  let written = {};  // what was typed last, and since when it stands
  let seed = null;   // the demo company as it was at first
  const style = Theme.get();
  copy.ready.then(() => { seed = copy.save(); Hand.teach(); });

  const note = () => { before = { board: ProjectManager.getActive(), status: new Map(onBoard().map(t => [t.id, t.status])), comments: comments() }; };
  const following = () => here.replace(/\d+$/, n => Number(n) + 1);
  const next = () => new Promise(done => setTimeout(done, 0)); // the app draws first

  /** You are somewhere this step cannot be done: on another page, or a window lies over it. */
  function isAway(step) {
    const window = $('.modal-overlay.active, .confirm-overlay.active');
    const elsewhere = window && !(step.win && window.matches(step.win)) && !(step.via && window.matches(step.via));
    return !Sandbox.isAt(step) || !!elsewhere || (!!step.win && !$(step.win));
  }

  /** What a step has held on to is looked up once it is over: the later steps go on with it. */
  function over() {
    now?.done?.();
    stands = following();
  }

  /** A step of a story. Unless the one before it has just ended here, everything begins anew and the steps before are done unseen. */
  async function tell(chapter, i) {
    const goesOn = stands === here;
    stands = '';
    Sandbox.newTurn(goesOn && !copy.calm);
    if (!goesOn) {
      Hand.rest();
      Sandbox.quietly(() => {
        Sandbox.closeWindows();
        copy.load(seed);
        Theme.set(style);
        BoardRenderer.clearFilters();
        Sandbox.goTo(chapter.start);
      });
      await Sandbox.during(next());
      await Hand.hidden(async () => {
        for (const step of chapter.steps.slice(0, i)) {
          $('#toastContainer').innerHTML = '';
          now = step;
          note();
          try { await step.act?.(); } catch (e) {
            if (e.name === 'AbortError') throw e;
            console.error('[tour] Without this step', e); // the one you want to see may do without it
          }
          step.done?.();
          await Sandbox.during(next());
        }
      });
    }
    now = chapter.steps[i];
    note();
    now.done?.(); // some notice what was there before
  }

  function put(step) {
    Sandbox.closeWindows();
    Sandbox.goTo(step);
    if (BoardRenderer.getDensity() === 'compact') BoardRenderer.setDensity('comfort');
    note();
    step.prepare?.();
  }

  function begin(step) {
    Sandbox.newTurn();
    Hand.rest();
    now = step;
    stands = '';
    Sandbox.quietly(() => {
      try { put(step); } catch (e) {
        // Somebody deleted the person, the board or the account the step needs: start over with the demo company.
        console.warn('[tour] The demo company is put back', e);
        copy.load(seed);
        put(step);
      }
    });
    // After the page has drawn what prepare() changed.
    setTimeout(() => { if (now === step) Sandbox.quietly(() => step.show?.()); }, 0);
  }

  Object.assign(copy, {
    /** Puts step i of a chapter on the screen: what it needs, and nothing of it done yet. */
    async step(id, i) {
      const chapter = CHAPTERS.find(c => c.id === id);
      here = `${id}/${i}`;
      seen = false;
      Sandbox.light(null);
      if (chapter.start) await tell(chapter, i); else begin(chapter.steps[i]);
    },
    /** Can this step begin where the app stands now? */
    goesOn: (id, i) => stands === `${id}/${i}` && !isAway(CHAPTERS.find(c => c.id === id).steps[i]),
    /** Lights what the step is about. */
    light(on = true) { Sandbox.light(on ? now?.lit : null); },
    /** Does what the step is about, so that you can watch. */
    async act() {
      await now.act?.();
      seen = true;
      over();
    },
    setRate: Hand.setRate,
    /** done: the app holds what the step asked for. away: you are somewhere the step cannot be done. */
    look() {
      const text = now.typed?.();
      if (text !== written.text) written = { text, since: Date.now() };
      if ((now.done?.() && (!now.typed || Date.now() - written.since > 1500)) || (seen && now.done)) {
        stands = following();
        Sandbox.light(now.after || now.lit);
        return { done: true, away: false };
      }
      return { done: false, away: isAway(now) };
    },
    /** Gives the keyboard to what the step is done with; false if there is nothing. */
    focus() {
      const el = now.focus?.();
      if (!el) return false;
      window.focus();
      el.focus({ preventScroll: true });
      return true;
    },
    leave() {
      Sandbox.newTurn();
      Hand.rest();
      now = null;
      here = stands = '';
      Sandbox.light(null);
      Sandbox.quietly(Sandbox.closeWindows);
      Theme.set(style); // the next chapter looks like the tour again
    }
  });
  return { EXAMPLE, CHAPTERS };
})();
