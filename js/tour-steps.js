/* ═══════════════════════════════════════════
   TOUR STEPS — What the tour shows, and how it knows that you did it
   Vertex KANBAN System

   CHAPTERS  what the tour plays by itself, and what you can try, step by step
   The page around the copy reads only the words of these lists. What a step does (act, done …) runs
   in the copy of the app alone (js/sandbox.js), on the demo company there.

   A chapter with a start is one story: it begins at that place, and each step goes on where the one
   before ended. To begin in the middle, the steps before are done at once, unseen. Nothing is put
   in place for a step, so what you see is what the pointer (js/tour-hand.js) has done. Somebody else
   is at the screen only after the pointer has chosen them in the sidebar.

   A place:  who (first name of a demo person), view, board, or out (nobody is signed in);
             without a view any page will do
   A step:   say              what is happening; [with a mouse, on a touch screen] if that differs
             act              how it is done, with the pointer, as a person does it
             ask              [with a mouse, on a touch screen] if you can do it; null: there it is only shown
             lit, focus       what is lit, where the keyboard goes, when it is your turn
             win, via         the window the step happens in, a window on the way to it
             there            what else has to be so for this step, if the place does not say it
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
  let before = null; // the board as it was when the step began, and what a step has noticed since

  const onBoard = () => TaskManager.getByProject(ProjectManager.getActive());
  const cardOf = task => [...document.querySelectorAll('#board .task-card')].find(c => c.dataset.taskId === task?.id) || null;
  const cardTitled = title => cardOf(onBoard().find(t => t.title === title));
  const comments = () => onBoard().reduce((n, t) => n + TaskManager.getComments(t.id).length, 0);

  const FORM = '#taskModal.active';
  const NOTE = '#promptOverlay.active';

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

  /* ── What a step has noticed: there is more of something than before, or less, or it was once so ── */
  const grew = (what, count) => { const n = count(); before[what] ??= n; return (before[`more ${what}`] ||= n > before[what]); };
  const fell = (what, count) => { const n = count(); before[what] = Math.max(before[what] ?? n, n); return (before[`less ${what}`] ||= n < before[what]); };
  const once = (what, is) => (before[what] ||= !!is());

  /* ── The sidebar: pages, people ── */
  const navLink = view => () => $(`#sidebarNav .nav-item[data-nav="${view}"]`);
  /** What is lit in the sidebar: on a phone ☰ first. */
  const inSidebar = find => () => (narrow() && !$('#sidebar.open') ? $('#menuToggle') : find());
  const handleOf = name => DataStore.find('users', u => u.name.startsWith(`${name} `))[0].handle;

  async function openPage(view) {
    await openSidebar();
    await Hand.press(navLink(view));
  }

  /** A step that opens a page from the sidebar. look: what the pointer does there. */
  const goTo = (view, label, look = () => Hand.see(1.5)) => ({
    ask: [`Press ${label} in the sidebar`, `Tap ☰, then ${label}`],
    lit: inSidebar(navLink(view)), focus: navLink(view),
    act: async () => { await openPage(view); await look(); }
  });

  /** A step that puts somebody else of the demo company at the screen, where everybody can see it: in the list at the bottom of the sidebar. */
  const become = (name, say) => ({
    say, ask: [`Choose ${name} in the list at the bottom left`, `Tap ☰, and choose ${name} in the list at the bottom`],
    lit: inSidebar(() => $('#demoSwitchWrap')), focus: () => $('#demoSwitch'),
    act: async () => {
      await openSidebar();
      await Hand.choose('#demoSwitch', DataStore.find('users', u => u.name.startsWith(`${name} `))[0].id);
      await Hand.see(1.5);
    },
    done: () => Sandbox.isAt({ who: name }), after: () => $('#sidebarUser')
  });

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

  /* ═════════ YOUR DAY ═════════ */
  const DAY = { who: 'Can', view: 'today' };
  const HANDOVER = '#handoverOverlay.active';
  const today = () => PersonalPlanner.getPlan(Utils.dayStr());
  const unfinished = () => today().blocks.filter(b => !PersonalPlanner.isFinished(b)).length;
  const blocks = () => today().blocks.length;
  const blockOf = title => () => [...document.querySelectorAll('#viewToday .plan-block')].find(b => b.textContent.includes(title));
  const openTask = title => () => [...document.querySelectorAll('#viewToday .plan-task')].find(t => t.textContent.includes(title));
  const todoOf = text => () => [...document.querySelectorAll('#viewToday .todo-item')].find(t => t.textContent.includes(text));
  const inPlan = action => `[data-plan-action="${action}"]`;
  const closeDay = () => $(`#viewToday ${inPlan('close-day')}`);
  const backToToday = () => [...document.querySelectorAll('#viewToday [data-plan-nav]')].find(b => b.textContent === 'Today');
  const COURSE = 'Finish TypeScript generics course';
  const POST = 'Write a blog post about CSS';
  const DEMO = 'Prepare the demo';

  const PLAN = {
    id: 'day', title: 'Your day', line: 'Plan today by the hour, look at the week, and close the day.', minutes: 5,
    start: { who: 'Can', view: 'board', board: 'Learning' },
    steps: [
      {
        who: 'Can', say: 'This is Can now, who works in a company. Today is a page of your own: nobody else can see it, not even your boss.',
        ...goTo('today', 'Today'), done: () => Sandbox.isAt(DAY), after: () => $('#viewToday .planner-head')
      },
      {
        ...DAY, say: 'The three things that matter most go to the top. Tick them off, or clear them with ×.',
        ask: ['Type a third thing at the top and press Enter', 'Tap the third line at the top, type something and press Enter'],
        lit: () => $('#viewToday .focus3'), focus: () => $('[data-focus-input="2"]'),
        act: async () => {
          await Hand.type('[data-focus-input="2"]', 'Call the bank');
          await Hand.keys('Enter');
          Hand.done();
          await Hand.see();
          await Hand.press(`#viewToday ${inPlan('toggle-focus')}[data-index="1"]`);
          await Hand.see();
          await Hand.press(`#viewToday ${inPlan('clear-focus')}[data-index="1"]`);
          await Hand.see();
        },
        done: () => grew('top', () => today().top.filter(Boolean).length)
      },
      {
        ...DAY, say: 'Below are the hours of your day. Say what you will do, and when.',
        ask: ['Press + Add beside an hour, type something and press Enter', 'Tap + Add beside an hour, type something and press Enter'],
        lit: () => $('#viewToday .timeline'), focus: () => $(`#viewToday ${inPlan('add-block')}[data-hour="11"]`),
        act: async () => {
          await Hand.press(`#viewToday ${inPlan('add-block')}[data-hour="11"]`);
          await Hand.type('.hour-inline-input', DEMO);
          await Hand.keys('Enter');
          await Hand.point(blockOf(DEMO));
          await Hand.see();
        },
        done: () => grew('blocks', blocks), after: blockOf(DEMO)
      },
      {
        ...DAY, say: 'Bring work from any of your boards into your day: + puts it at the next free hour, − takes it out again.',
        ask: ['Press + beside a task', 'Tap + beside a task'],
        lit: () => $('#viewToday .side-card'), focus: () => $(`#viewToday ${inPlan('quick-plan')}`),
        act: async () => {
          await Hand.press(inCard(openTask(COURSE), inPlan('quick-plan')));
          await Hand.point(blockOf(COURSE));
          await Hand.see(1.5);
          await Hand.press(inCard(openTask(COURSE), inPlan('unplan')));
          await Hand.see();
        },
        done: () => grew('blocks', blocks)
      },
      {
        ...DAY, say: ['Or drag it onto the hour you want, and move it again the same way.', 'With a mouse you can also drag a task onto the hour you want.'],
        ask: ['Drag a task onto an hour', null],
        lit: () => $('#viewToday .planner-grid'), focus: openTask(POST),
        act: async () => {
          if (touch()) { await Hand.press(inCard(openTask(POST), inPlan('quick-plan'))); await Hand.point(blockOf(POST)); await Hand.see(); return; }
          await Hand.drag(openTask(POST), '[data-drop-hour="13"]');
          await Hand.drag(blockOf(POST), '[data-drop-hour="12"]');
        },
        done: () => grew('blocks', blocks), after: blockOf(POST)
      },
      {
        ...DAY, say: 'Done with something? Tick it. ↗ opens the task itself, and × takes it out of your day.',
        ask: [`Tick “${DEMO}”`, `Tick “${DEMO}”`],
        via: DETAILS, lit: () => blockOf(DEMO)() || $('#viewToday .timeline'), focus: inCard(blockOf(DEMO), inPlan('toggle-block')),
        act: async () => {
          await Hand.press(inCard(blockOf(DEMO), inPlan('toggle-block')));
          await Hand.see();
          await Hand.press(inCard(blockOf(PRICING), inPlan('open-task')));
          await Hand.see(1.5);
          await closeDetails();
          await Hand.press(inCard(blockOf('Gym'), inPlan('remove-block')));
          await Hand.see(1.5);
        },
        done: () => grew('ticked', () => today().blocks.filter(b => b.done).length), after: blockOf(DEMO)
      },
      {
        ...DAY, say: 'Small things go into your to-dos.',
        ask: ['Type a to-do and press Enter', 'Tap the line, type a to-do and press Enter'],
        lit: () => $('[data-plan-todo-input]')?.closest('.side-card'), focus: () => $('[data-plan-todo-input]'),
        act: async () => {
          await Hand.type('[data-plan-todo-input]', 'Buy coffee for the team');
          await Hand.keys('Enter');
          await Hand.see();
          await Hand.press(inCard(todoOf('Buy coffee'), inPlan('toggle-todo')));
          await Hand.see();
          await Hand.press(inCard(todoOf('Reply to recruiter'), inPlan('remove-todo')));
          await Hand.see();
        },
        done: () => grew('todos', () => today().todos.length)
      },
      {
        ...DAY, say: 'And what goes through your head goes into your notes. They save themselves.',
        ask: ['Write something into your notes', 'Tap the notes and write something'],
        lit: () => $('[data-plan-notes]')?.closest('.side-card'), focus: () => $('[data-plan-notes]'),
        act: async () => { await Hand.type('[data-plan-notes]', '\nThe demo went well. Show the new totals first.', { add: true }); Hand.done(); await Hand.see(); },
        typed: () => $('[data-plan-notes]')?.value,
        done: () => { before.notes ??= today().notes; return today().notes !== before.notes; }
      },
      {
        ...DAY, say: ['Each day has its page. The arrows turn it, and so do the comma and the full stop.', 'Each day has its page. The arrows turn it.'],
        ask: ['Press › to see tomorrow', 'Tap › to see tomorrow'],
        lit: () => $('#viewToday .planner-nav'), focus: () => $('#viewToday [aria-label="Next day"]'),
        act: async () => {
          await Hand.press('#viewToday [aria-label="Next day"]');
          await Hand.see(1.5);
          if (!touch()) { await Hand.keys(','); await Hand.keys(','); await Hand.see(); }
          if (!backToToday().disabled) await Hand.press(backToToday);
          await Hand.see();
        },
        done: () => once('turned', () => backToToday() && !backToToday().disabled)
      },
      {
        who: 'Can', say: 'This week puts your plans and everything that is due side by side.',
        ...goTo('week', 'This week', async () => {
          await Hand.point(narrow() ? '#viewWeek .is-today .week-day-head' : '#viewWeek .is-today');
          await Hand.see(2);
        }),
        done: () => Sandbox.isAt({ who: 'Can', view: 'week' }), after: () => $(narrow() ? '#viewWeek .is-today' : '#viewWeek .week-grid')
      },
      {
        who: 'Can', say: 'Look at the next week too. From any day in it you get to its page.',
        ask: ['Press a day', 'Tap a day'], there: () => Sandbox.isAt({ who: 'Can', view: 'week' }) || Sandbox.isAt(DAY),
        lit: () => $(narrow() ? '#viewWeek .is-today' : '#viewWeek .week-grid'), focus: () => $('#viewWeek .is-today [data-week-open]'),
        act: async () => {
          await Hand.press('#viewWeek [aria-label="Next week"]');
          await Hand.see(1.5);
          await Hand.press('#viewWeek [aria-label="Previous week"]');
          await Hand.see();
          await Hand.press('#viewWeek .is-today .wk-plan-btn');
          await Hand.see();
        },
        done: () => Sandbox.isAt(DAY), after: () => $('#viewToday .planner-head')
      },
      {
        ...DAY, say: 'Not everything got done? Close the day. What is left moves to tomorrow.',
        ask: ['Press 🌙 Close the day', 'Tap 🌙 Close the day'], via: HANDOVER, there: () => !!closeDay(),
        lit: closeDay, focus: closeDay,
        act: async () => { await Hand.press(closeDay); await Hand.see(1.5); },
        done: () => !!$(HANDOVER), after: () => $(`${HANDOVER} .confirm-dialog`)
      },
      {
        ...DAY, say: 'Tell the others where the work stands: your line goes to the task as a comment.',
        ask: ['Write a line, or none, and press Close the day', 'Write a line, or none, and tap Close the day'],
        win: HANDOVER, lit: () => $(`${HANDOVER} .confirm-dialog`), focus: () => $('#handoverList input'),
        act: async () => {
          await Hand.type('#handoverList input', 'The totals are right, two tests are missing');
          await Hand.press('#handoverOk');
          await Hand.see(1.5);
          await Hand.press('#viewToday [aria-label="Next day"]');
          await Hand.see(2);
        },
        done: () => fell('left', unfinished), after: () => $('#viewToday .planner-head')
      }
    ]
  };

  /* ═════════ SHARE AND JOIN ═════════ */
  const SHARE = '#shareModal.active';
  const FILM = 'Film club';
  const HACK = 'Weekend Hackathon';
  const LINK = 'PJ-DEMO-HACK';
  const FILMS = { who: 'Can', view: 'board', board: FILM };
  const MEMBER = { who: 'Mert', view: 'board', board: FILM };
  const PICK = 'Pick the next film';
  const inShare = action => `#shareBody [data-share="${action}"]`;
  const film = () => Sandbox.boardNamed(FILM);
  const waiting = () => (film() ? InviteManager.pendingForTarget({ projectId: film().id }).length : 0);
  const links = () => (film() ? InviteManager.listLinks({ projectId: film().id }).length : 0);
  const myInvitations = () => InviteManager.pendingFor().length;
  const invitation = name => () => [...document.querySelectorAll('#viewAccount .invite-card-row')].find(row => row.textContent.includes(name));
  /** In your account, or the way there. */
  const inAccount = find => () => { const el = find(); return el?.checkVisibility() ? el : inSidebar(() => $('#accountLink'))(); };
  const atInvitations = () => { const el = $('#viewAccount .invite-cards'); return el?.checkVisibility() ? el : inSidebar(() => $('#sidebarNav .invite-banner'))(); };
  const mySpaces = (action, name) => () => [...document.querySelectorAll(`#viewAccount [data-acc="${action}"]`)].find(b => b.parentElement.textContent.includes(name));
  const picks = status => DataStore.find('tasks', t => t.title === PICK && (!status || t.status === status));
  const shareFilms = async () => { if (!ShareDialog.isOpen()) await Hand.press('#shareBtn'); };

  const SHARING = {
    id: 'share', title: 'Share and join', line: 'Share a board with anyone, see it from the other side, and take it back.', minutes: 6,
    start: { who: 'Can', view: 'board', board: 'Learning' },
    steps: [
      {
        who: 'Can', say: 'You can share a board with anyone. Nobody needs a company for that.',
        ask: ['Press + beside Shared boards, type a name and press Create', 'Tap ☰ and + beside Shared boards, type a name and tap Create'],
        via: `#projectModal.active, ${SHARE}`, lit: () => $('#projectModal.active .modal') || inSidebar(() => $('[data-new-project="shared"]'))(), focus: () => $('[data-new-project="shared"]'),
        act: async () => {
          await openSidebar();
          await Hand.press('[data-new-project="shared"]');
          await Hand.type('#projectName', FILM);
          await Hand.press('#projectModalSave');
          await Hand.see(1.5);
        },
        done: () => grew('boards', () => ProjectManager.getShared().length), after: () => $(`${SHARE} .modal`)
      },
      {
        ...FILMS, win: SHARE, say: 'Invite somebody by their @name. Editors change tasks, Viewers read and comment.',
        ask: [`Type mert.yilmaz, choose Viewer and press Invite`, `Type mert.yilmaz, choose Viewer and tap Invite`],
        lit: () => $('#shareBody .share-section'), focus: () => $('#shareHandle'),
        act: async () => {
          await Hand.type('#shareHandle', handleOf('Mert'));
          await Hand.see(); // whose name it is stands below
          await Hand.choose('#shareRole', 'viewer');
          await Hand.press(inShare('invite'));
          await Hand.see(1.5);
        },
        done: () => grew('waiting', waiting), after: () => $('#shareBody .people-list')
      },
      {
        ...FILMS, win: SHARE, say: 'The wrong person? Until they have answered, you can take the invitation back.',
        ask: [`Invite elif.demir too, then press Cancel beside the name`, `Invite elif.demir too, then tap Cancel beside the name`],
        lit: () => $(`${SHARE} .modal`), focus: () => $('#shareHandle'),
        act: async () => {
          await Hand.type('#shareHandle', handleOf('Elif'));
          await Hand.press(inShare('invite'));
          await Hand.see();
          const row = () => [...document.querySelectorAll('#shareBody .person-row')].find(r => r.textContent.includes('Elif'));
          await Hand.press(inCard(row, '[data-share="cancel"]'));
          await Hand.see();
        },
        done: () => fell('waiting', waiting), after: () => $('#shareBody .people-list')
      },
      {
        ...FILMS, win: SHARE, say: 'Or send a link. Whoever opens it can join, for seven days.',
        ask: ['Choose who they join as, and press Create & copy link', 'Choose who they join as, and tap Create & copy link'],
        lit: () => $('#shareBody .share-section:has(#shareLinkRole)'), focus: () => $('#shareLinkRole'),
        act: async () => {
          await Hand.choose('#shareLinkRole', 'viewer');
          await Hand.press(inShare('link'));
          await Hand.see(1.5);
          await Hand.press(inShare('copy'));
          await Hand.see(1.5);
        },
        done: () => grew('links', links)
      },
      {
        ...FILMS, win: SHARE, say: 'Does the link go around too far? Revoke it, and it opens nothing any more.',
        ask: ['Press Revoke beside the link', 'Tap Revoke beside the link'],
        lit: () => $('#shareBody .share-section:has(#shareLinkRole)'), focus: () => $(inShare('revoke')),
        act: async () => { await Hand.press(inShare('revoke')); await Hand.see(); await Hand.press(inShare('done')); },
        done: () => fell('links', links)
      },
      become('Mert', 'Now from the other side: this is Mert, whom you have just invited.'),
      {
        who: 'Mert', say: 'An invitation waits in the app until you accept or decline it. Here are two.',
        ask: ['Press the invitations in the sidebar, then Accept or Decline', 'Tap ☰ and the invitations, then Accept or Decline'],
        lit: atInvitations, focus: () => $('#sidebarNav .invite-banner'),
        act: async () => {
          await openSidebar();
          await Hand.press('#sidebarNav .invite-banner');
          await Hand.see(1.5);
          await Hand.press(inCard(invitation(HACK), '[data-acc="decline"]'));
          await Hand.see();
          await Hand.press(inCard(invitation(FILM), '[data-acc="accept"]'));
          await Hand.see(1.5);
        },
        done: () => fell('invitations', myInvitations), after: () => $('#viewAccount .invite-cards') || $('#board')
      },
      {
        who: 'Mert', say: 'Changed your mind? With a link, or just the code in it, you get in as well.',
        ask: [`Open your account at the bottom left, type ${LINK} and press Join`, `Tap ☰ and your name, type ${LINK} and tap Join`],
        there: () => !!film() && (!Sandbox.boardNamed(HACK) || before.joined), lit: inAccount(() => $('#viewAccount .code-join')), focus: () => $('#accCode') || $('#accountLink'),
        act: async () => {
          await openSidebar();
          await Hand.press('#accountLink');
          await Hand.type('#accCode', LINK);
          await Hand.press('[data-acc="join-code"]');
          await Hand.see(1.5);
        },
        done: () => once('joined', () => Sandbox.boardNamed(HACK)), after: () => $('#board')
      },
      become('Can', 'Back to Can, whose boards they are.'),
      {
        who: 'Can', say: 'The bell keeps what is meant for you: invitations, new work, reviews and comments.',
        ask: ['Press the bell', 'Tap the bell'],
        lit: () => $('#notifPanel.open') || $('#notifBtn'), focus: () => $('#notifBtn'),
        act: async () => {
          await Hand.press('#notifBtn');
          await Hand.see(2.5);
          await Hand.press('#clearNotifs');
          await Hand.see(1.5);
          await Hand.press('#notifCloseBtn');
        },
        done: () => once('open', () => $('#notifPanel.open')), after: () => $('#notifPanel.open')
      },
      {
        who: 'Can', say: 'On a shared board you hand tasks to each other: type @ and the name.',
        ask: [`Open ${FILM} and type “${PICK} tomorrow @mert.yilmaz” under To Do`, `Open ${FILM} and type “${PICK} tomorrow @mert.yilmaz” under To Do`],
        lit: () => (Sandbox.isAt(FILMS) ? $('#board [data-quick-add="todo"]')?.parentElement : inSidebar(boardLink(FILM))()), focus: () => (Sandbox.isAt(FILMS) ? $('#board [data-quick-add="todo"] .quick-add-input') : boardLink(FILM)()),
        act: async () => {
          await openSidebar();
          await Hand.press(boardLink(FILM));
          await Hand.type('#board [data-quick-add="todo"] .quick-add-input', `${PICK} tomorrow @${handleOf('Mert')}`);
          await Hand.see(1.5);
          await Hand.keys('Enter');
          Hand.done();
          await Hand.see();
        },
        done: () => picks().length > 0, after: titled(PICK)
      },
      {
        ...FILMS, say: 'This one shall come back every week.',
        ask: [`Press Edit on “${PICK}”, choose Every week and save`, `Tap “${PICK}”, then Edit, choose Every week and save`],
        via: `${FORM}, ${DETAILS}`, lit: () => ($(FORM) ? [$('#repeatGroup'), $('#taskModalSave')] : $(`${DETAILS} [data-detail-action="edit"]`) || titled(PICK)()), focus: titled(PICK),
        act: async () => { await onCard(titled(PICK), 'edit'); await Hand.choose('#taskRepeat', 'weekly'); await Hand.press('#taskModalSave'); await Hand.see(); },
        done: () => !$(FORM) && picks().some(t => t.repeat), after: titled(PICK)
      },
      become('Mert', 'Mert is a Viewer there, and gets the task.'),
      {
        who: 'Mert', say: 'A Viewer cannot add or change tasks, but can finish their own. Your boards are in your account too.',
        ask: [`Open ${FILM}, and press Start and then Complete on “${PICK}”`, `Open ${FILM}, tap “${PICK}”, then Start and Complete`],
        via: DETAILS, lit: () => (Sandbox.isAt(MEMBER) ? $(`${DETAILS} .modal`) || titled(PICK)() : inSidebar(boardLink(FILM))()), focus: () => (Sandbox.isAt(MEMBER) ? titled(PICK)() : boardLink(FILM)()),
        act: async () => {
          await openSidebar();
          await Hand.press('#accountLink');
          await Hand.press(mySpaces('open-board', FILM));
          await onCard(titled(PICK), 'start');
          if (touch()) await Hand.press(`${DETAILS} [data-detail-action="complete"]`); else await onCard(titled(PICK), 'complete');
          await closeDetails();
          await Hand.see();
        },
        done: () => picks('done').length > 0, after: titled(PICK)
      },
      {
        who: 'Mert', say: 'A board you no longer need? Leave it whenever you like.',
        ask: [`Open your account and press Leave beside ${HACK}`, `Open your account and tap Leave beside ${HACK}`],
        via: ASKS, lit: () => $(`${ASKS} .confirm-dialog`) || inAccount(() => mySpaces('leave-board', HACK)()?.parentElement)(), focus: () => $('#accountLink'),
        act: async () => {
          await openSidebar();
          await Hand.press('#accountLink');
          await Hand.press(mySpaces('leave-board', HACK));
          await Hand.see(1.5);
          await Hand.press('#confirmOk');
          await Hand.see();
        },
        done: () => fell('boards', () => ProjectManager.getShared().length)
      },
      become('Can', 'And once more to Can.'),
      {
        who: 'Can', say: 'A Viewer may not add tasks, so the next film waits for you: Open the next one.',
        ask: [`Open ${FILM} and “${PICK}”, then press Open the next one`, `Open ${FILM} and “${PICK}”, then tap Open the next one`],
        via: DETAILS, lit: () => $(`${DETAILS} [data-detail-action="repeat"]`) || (Sandbox.isAt(FILMS) ? titled(PICK)() : inSidebar(boardLink(FILM))()), focus: () => (Sandbox.isAt(FILMS) ? titled(PICK)() : boardLink(FILM)()),
        act: async () => {
          await openSidebar();
          await Hand.press(boardLink(FILM));
          await Hand.press(inCard(titled(PICK), '.task-card-title'));
          await Hand.see(1.5);
          await Hand.press(`${DETAILS} [data-detail-action="repeat"]`);
          await Hand.see();
          await closeDetails();
          await Hand.see();
        },
        done: () => grew('films', () => picks().length), after: () => $('#board')
      },
      {
        ...FILMS, say: 'You decide who may do what: change a role, or remove somebody from the board.',
        ask: ['Press Share, and change the role of Mert or remove them with ×', 'Tap Share, and change the role of Mert or remove them with ×'],
        via: `${SHARE}, ${ASKS}`, lit: () => $(`${ASKS} .confirm-dialog`) || $(`${SHARE} .share-section:has(.people-list)`) || $('#shareBtn'), focus: () => $('#shareBtn'),
        act: async () => {
          await shareFilms();
          await Hand.choose('#shareBody [data-member-role]', 'editor');
          await Hand.see(1.5);
          await Hand.press(inShare('remove'));
          await Hand.see(1.5);
          await Hand.press('#confirmOk');
          await Hand.see();
        },
        done: () => { const now = JSON.stringify(film()?.members || []); before.members ??= now; return now !== before.members; }, after: () => $('#shareBody .people-list')
      },
      {
        ...FILMS, say: 'Alone again? Then the board can go back to being private.',
        ask: ['Press Make private again in the Share window', 'Tap Make private again in the Share window'],
        via: SHARE, there: () => !film()?.members?.length, lit: () => $(inShare('private')) || $('#shareBtn'), focus: () => $(inShare('private')) || $('#shareBtn'),
        act: async () => { await shareFilms(); await Hand.press(inShare('private')); await Hand.see(1.5); await Hand.press('#shareClose'); await Hand.see(); },
        done: () => film()?.scope === 'personal', after: () => $(`${SHARE} .modal`) || $('#board')
      }
    ]
  };

  /* ═════════ YOUR COMPANY ═════════ */
  const DEMO_CO = 'Vertex Demo Co.';
  const ACME = 'Acme Studio';
  const ACME_NEW = 'Acme Design';
  const CAMPAIGN = 'Spring campaign';
  const TEAM = { who: 'Deniz', view: 'team' };
  const MENU = '.popover-menu';
  const inTeam = action => `#viewTeam [data-team-action="${action}"]`;
  const org = () => OrgManager.getOrg(AuthManager.getActiveOrgId());
  const companies = () => OrgManager.membershipsOf(AuthManager.getCurrentUser().userId).length;
  const memberRow = name => () => [...document.querySelectorAll('#viewTeam tr[data-member]')].find(r => r.textContent.includes(name));
  const switchTo = name => () => [...document.querySelectorAll(`${MENU} [data-switch-org]`)].find(b => b.textContent.includes(name));
  const teamLinks = () => OrgManager.listInvites(org()?.id);
  /** The code of the link that is still good. */
  const acmeCode = () => OrgManager.listInvites(DataStore.find('orgs', o => o.name === ACME_NEW)[0]?.id)[0]?.code;
  const openCompanies = async () => { await openSidebar(); await Hand.press('#orgSwitcher'); await Hand.see(1.2); };
  const askForIt = lit => () => $(`${NOTE} .confirm-dialog`) || $(`${ASKS} .confirm-dialog`) || lit();

  const COMPANY = {
    id: 'company', title: 'Your company', line: 'Start a company, bring people in, and say who works for whom.', minutes: 6,
    start: { who: 'Deniz', view: 'board', board: 'Website Relaunch' },
    steps: [
      {
        who: 'Deniz', say: 'You can be in several companies with one account, and start one of your own.',
        ask: ['Press the company at the top left, then Create a company, and give it a name', 'Tap ☰ and the company at the top, then Create a company, and give it a name'],
        via: NOTE, lit: askForIt(inSidebar(() => [$('#orgSwitcher'), $(MENU)])), focus: () => $('#orgSwitcher'),
        act: async () => {
          await openCompanies();
          await Hand.press(`${MENU} [data-org-action="create"]`);
          await Hand.type('#promptInput', ACME);
          await Hand.press('#promptOk');
          await Hand.see(1.5);
        },
        done: () => grew('companies', companies), after: () => $('#viewTeam .ws-head')
      },
      {
        ...TEAM, say: 'You are its Owner. Its name can still change.',
        ask: ['Press Rename, type another name and press Save', 'Tap Rename, type another name and tap Save'],
        via: NOTE, lit: askForIt(() => $('#viewTeam .ws-head')), focus: () => $(inTeam('rename')),
        act: async () => { await Hand.press(inTeam('rename')); await Hand.type('#promptInput', ACME_NEW); await Hand.press('#promptOk'); await Hand.see(); },
        done: () => { before.name ??= org()?.name; return org()?.name !== before.name; }, after: () => $('#viewTeam .ws-head')
      },
      {
        ...TEAM, say: 'Bring people in by their @name, and say what they will be and who they report to.',
        ask: [`Type mert.yilmaz, choose a role and press Send invitation`, `Type mert.yilmaz, choose a role and tap Send invitation`],
        there: () => org()?.name !== DEMO_CO, lit: () => $('#viewTeam .invite-card'), focus: () => $('#inviteHandle'),
        act: async () => {
          await Hand.type('#inviteHandle', handleOf('Mert'));
          await Hand.choose('#inviteRole', 'manager');
          await Hand.point('#inviteManager');
          await Hand.see();
          await Hand.press(inTeam('invite-handle'));
          await Hand.see(1.5);
        },
        done: () => grew('waiting', () => (org() ? InviteManager.pendingForTarget({ orgId: org().id }).length : 0)), after: () => $('#viewTeam .invite-card')
      },
      {
        ...TEAM, say: 'Or make a link for them. It works for seven days, or until you take it back.',
        ask: ['Press Create link', 'Tap Create link'],
        there: () => org()?.name !== DEMO_CO, lit: () => $('#viewTeam .invite-card'), focus: () => $(inTeam('create-invite')),
        act: async () => {
          await Hand.choose('#inviteRole', 'employee');
          await Hand.press(inTeam('create-invite'));
          await Hand.see();
          await Hand.press(inTeam('copy-invite'));
          await Hand.see(1.2);
          await Hand.press(inTeam('create-invite')); // one too many
          await Hand.see();
          await Hand.press('#viewTeam .invite-item:last-child [data-team-action="revoke-invite"]');
          await Hand.see();
        },
        done: () => grew('links', () => teamLinks().length), after: () => $('#viewTeam .invite-list')
      },
      become('Mert', 'This is Mert, a manager in the other company, with an invitation to the new one.'),
      {
        who: 'Mert', say: 'Accept it, and you are in both.',
        ask: [`Press the invitations in the sidebar, then Accept beside ${ACME_NEW}`, `Tap ☰ and the invitations, then Accept beside ${ACME_NEW}`],
        lit: atInvitations, focus: () => $('#sidebarNav .invite-banner'),
        act: async () => {
          await openSidebar();
          await Hand.press('#sidebarNav .invite-banner');
          await Hand.see();
          await Hand.press(inCard(invitation('Acme'), '[data-acc="accept"]'));
          await Hand.see(1.5);
        },
        done: () => grew('companies', companies), after: () => $('#viewAssigned .ws')
      },
      {
        who: 'Mert', say: 'Here you go from one company to the other. Each has its own projects, people and work.',
        ask: ['Press the company at the top left and choose the other one', 'Tap ☰ and the company at the top, and choose the other one'],
        lit: inSidebar(() => [$('#orgSwitcher'), $(MENU)]), focus: () => $('#orgSwitcher'),
        act: async () => { await openCompanies(); await Hand.press(switchTo(DEMO_CO)); await Hand.see(1.5); },
        done: () => { before.org ??= org()?.id; return org()?.id !== before.org; }
      },
      {
        who: 'Mert', say: 'It was not for you after all? You can leave. Your own boards and your day stay with you.',
        ask: [`Open your account and press Leave beside ${ACME_NEW}`, `Open your account and tap Leave beside ${ACME_NEW}`],
        via: ASKS, lit: askForIt(inAccount(() => mySpaces('leave-org', 'Acme')()?.parentElement)), focus: () => $('#accountLink'),
        act: async () => {
          await openSidebar();
          await Hand.press('#accountLink');
          await Hand.press(mySpaces('leave-org', 'Acme'));
          await Hand.see(1.5);
          await Hand.press('#confirmOk');
          await Hand.see();
          await Hand.press(mySpaces('open-org', DEMO_CO));
          await Hand.see();
        },
        done: () => fell('companies', companies)
      },
      become('Can', 'Can has got the link by mail.'),
      {
        who: 'Can', say: 'The link opens Vertex and asks whether to join. The code in it does the same.',
        ask: ['Press the company at the top left, then Join with invite code, and type VX-DEMO-TEAM', 'Tap ☰ and the company at the top, then Join with invite code, and type VX-DEMO-TEAM'],
        via: NOTE, lit: askForIt(inSidebar(() => [$('#orgSwitcher'), $(MENU)])), focus: () => $('#orgSwitcher'),
        act: async () => {
          await openCompanies();
          await Hand.press(`${MENU} [data-org-action="join"]`);
          await Hand.type('#promptInput', acmeCode());
          await Hand.press('#promptOk');
          await Hand.see(1.5);
        },
        done: () => once('asked', () => $(NOTE)) && !$(NOTE), after: () => $('#viewAssigned .ws') || $('#board')
      },
      become('Deniz', 'Back to Deniz, the Owner of both.'),
      {
        who: 'Deniz', say: 'A company has an Owner, Managers and Employees. Each sees the work their place allows.',
        ask: [`Choose ${DEMO_CO} at the top left, then press Team & hierarchy`, `Tap ☰, choose ${DEMO_CO} at the top, then tap Team & hierarchy`],
        lit: inSidebar(() => $(MENU) || (org()?.name === DEMO_CO ? navLink('team')() : $('#orgSwitcher'))), focus: () => $('#orgSwitcher'),
        act: async () => {
          await openCompanies();
          await Hand.press(switchTo(DEMO_CO));
          await openPage('team');
          for (const name of ['Deniz', 'Mert', 'Can']) { await Hand.point(() => [...document.querySelectorAll('#viewTeam .org-node')].find(n => n.textContent.includes(name))); await Hand.see(.8); }
        },
        done: () => org()?.name === DEMO_CO && Sandbox.isAt(TEAM), after: () => $('#viewTeam .org-chart')
      },
      {
        ...TEAM, say: 'The Owner says who is what: role, department, job title, and who they report to.',
        ask: ['Change what somebody is, or who they report to', 'Change what somebody is, or who they report to'],
        there: () => org()?.name === DEMO_CO, lit: () => $('#viewTeam .data-table')?.closest('.table-card'), focus: () => $('#viewTeam [data-team-field]'),
        act: async () => {
          const field = name => inCard(memberRow('Can Öztürk'), `[data-team-field="${name}"]`);
          await Hand.choose(field('manager'), DataStore.find('users', u => u.name.startsWith('Elif '))[0].id);
          await Hand.type(field('department'), 'Design');
          Hand.done();
          await Hand.type(field('jobTitle'), 'Design engineer');
          Hand.done();
          await Hand.choose(field('role'), 'manager');
          await Hand.point(() => [...document.querySelectorAll('#viewTeam .org-node')].find(n => n.textContent.includes('Can')));
          await Hand.see(1.5);
        },
        done: () => { const now = JSON.stringify(OrgManager.getMembers(org()?.id).map(m => [m.userId, m.role, m.managerId, m.department, m.jobTitle])); before.people ??= now; return now !== before.people; }, after: () => $('#viewTeam .org-chart')
      },
      {
        ...TEAM, say: 'Somebody goes? Remove them. Their open tasks go to the person they reported to.',
        ask: ['Press Remove beside Ece Koç', 'Tap Remove beside Ece Koç'],
        via: ASKS, there: () => org()?.name === DEMO_CO, lit: askForIt(() => memberRow('Ece')() || $('#viewTeam .data-table')), focus: inCard(memberRow('Ece'), '[data-team-action="remove"]'),
        act: async () => { await Hand.press(inCard(memberRow('Ece'), '[data-team-action="remove"]')); await Hand.see(2); await Hand.press('#confirmOk'); await Hand.see(); },
        done: () => fell('members', () => OrgManager.getMembers(org()?.id).length), after: () => $('#viewTeam .data-table')?.closest('.table-card')
      },
      {
        who: 'Deniz', say: 'A project is a board of the company. Owners and managers can make one.',
        ask: ['Press + beside Projects, type a name and press Create', 'Tap ☰ and + beside Projects, type a name and tap Create'],
        via: '#projectModal.active', there: () => org()?.name === DEMO_CO, lit: () => $('#projectModal.active .modal') || inSidebar(() => $('[data-new-project="org"]'))(), focus: () => $('[data-new-project="org"]'),
        act: async () => {
          await openSidebar();
          await Hand.press('[data-new-project="org"]');
          await Hand.type('#projectName', CAMPAIGN);
          await Hand.press('#projectModalSave');
          await Hand.see(1.5);
        },
        done: () => grew('projects', () => ProjectManager.getOrgProjects(org()?.id).length), after: () => $('#board')
      },
      {
        who: 'Deniz', view: 'board', say: 'Share brings your colleagues straight to it. Somebody new joins the company on the way.',
        ask: [`Press Share, type ece.koc and press Invite`, `Tap Share, type ece.koc and tap Invite`],
        via: SHARE, lit: () => $(`${SHARE} .modal`) || $('#shareBtn'), focus: () => $('#shareBtn'),
        act: async () => {
          await Hand.press('#shareBtn');
          await Hand.press(inShare('copy-url'));
          await Hand.see(1.2);
          await Hand.type('#shareHandle', handleOf('Ece'));
          await Hand.choose('#shareManager', DataStore.find('users', u => u.name.startsWith('Elif '))[0].id);
          await Hand.press(inShare('invite'));
          await Hand.see(1.5);
          await Hand.press('#shareClose');
        },
        done: () => grew('waiting', () => InviteManager.pendingForTarget({ orgId: org()?.id }).length), after: () => $(`${SHARE} .modal`)
      }
    ]
  };

  /* ═════════ WORK IN A COMPANY ═════════ */
  const PROJECT = { who: 'Deniz', view: 'board', board: 'Website Relaunch' };
  const LEAD = { ...PROJECT, who: 'Mert' };
  const LAUNCH = 'Conversion & analytics launch';
  const PRICING = 'Implement pricing page';
  const MAIL = 'Write the launch email';
  const SEO = 'SEO audit & meta tags';
  const MINE = { who: 'Can', view: 'assigned' };
  const REVIEW = { who: 'Mert', view: 'review' };
  const LOAD = { who: 'Deniz', view: 'dashboard' };
  const companyTask = title => DataStore.find('tasks', t => t.title === title)[0];
  const rowOf = (view, title) => () => [...document.querySelectorAll(`${view} [data-open-task]`)].find(r => r.querySelector('.ws-row-title, .review-card-title')?.textContent.includes(title));
  const ws = (view, title, action) => inCard(rowOf(view, title), `[data-ws-action="${action}"]`);
  const person = name => () => [...document.querySelectorAll('#assigneeSuggestionsDropdown .tag-suggestion-item')].find(i => i.textContent.includes(name));
  const chip = name => () => [...document.querySelectorAll('.assignee-tag')].find(c => c.textContent.includes(name));
  const withStatus = (...all) => DataStore.find('tasks', t => t.scope === 'org' && all.includes(t.status)).length;

  const WORK = {
    id: 'work', title: 'Work in a company', line: 'Hand out work, send it for review, approve it, and see who has too much.', minutes: 6,
    start: PROJECT,
    steps: [
      {
        ...PROJECT, say: 'Company boards have one more column: In Review, for work that waits for approval.',
        lit: () => $('#board .column[data-status="inreview"]'),
        act: async () => { await Hand.point('#board .column[data-status="inreview"] .column-title'); await Hand.see(); await Hand.point('#board .column[data-status="inreview"] .task-card'); await Hand.see(1.5); }
      },
      become('Mert', 'This is Mert, a manager, who has been given the launch.'),
      {
        ...LEAD, say: 'Too big for one person? A manager hands out a piece of it.',
        ask: [`Point at “${LAUNCH}” and press ↳ Delegate`, `Tap “${LAUNCH}”, then ↳ Delegate a piece`],
        via: `${DETAILS}, ${FORM}`, lit: () => $(`${DETAILS} #detailDelegateBtn`) || titled(LAUNCH)(), focus: titled(LAUNCH),
        act: async () => {
          if (touch()) { await Hand.press(inCard(titled(LAUNCH), '.task-card-title')); await Hand.press('#detailDelegateBtn'); } else await onCard(titled(LAUNCH), 'delegate');
        },
        done: () => !!$(FORM), after: () => $(`${FORM} .modal`)
      },
      {
        ...LEAD, win: FORM, say: 'Say what the piece is and who does it. Owners can choose anyone, managers their team.',
        ask: ['Type a title, and choose Can as the assignee', 'Type a title, and choose Can as the assignee'],
        lit: () => $(`${FORM} .modal`), focus: () => $('#taskTitle'),
        act: async () => {
          await Hand.type('#taskTitle', MAIL);
          await Hand.type('#assigneeInput', 'Zey');
          await Hand.press(person('Zeynep'));
          await Hand.see(.8);
          await Hand.press(inCard(chip('Zeynep'), 'button')); // somebody else after all
          await Hand.type('#assigneeInput', 'Can');
          await Hand.press(person('Can'));
          await Hand.see(.8);
        },
        typed: () => value('taskTitle'),
        done: () => !!$(FORM) && !!value('taskTitle').trim() && !!chip('Can')()
      },
      {
        ...LEAD, win: FORM, say: 'With approval on, it is only done once you have seen it. Small things can do without.',
        ask: ['Leave Require approval on, and press Delegate Task', 'Leave Require approval on, and tap Delegate Task'],
        lit: () => [$('#taskRequiresApproval')?.closest('label, .form-group'), $('#taskModalSave')], focus: () => $('#taskModalSave'),
        act: async () => {
          await Hand.press('#taskRequiresApproval');
          await Hand.see();
          if (!$('#taskRequiresApproval').checked) await Hand.press('#taskRequiresApproval');
          await Hand.see();
          await Hand.press('#taskModalSave');
          await Hand.see();
        },
        done: () => grew('tasks', () => onBoard().length), after: titled(LAUNCH)
      },
      {
        ...LEAD, say: 'Threads lead from the card to its pieces, and it counts how many are done.',
        lit: () => $('#board'),
        act: async () => { await closeDetails(); await Hand.point(titled(LAUNCH)); await Hand.see(3); }
      },
      become('Can', 'Can has just been given that piece.'),
      {
        who: 'Can', say: 'Employees find their work under Assigned to me: what is open, in review and done.',
        ...goTo('assigned', 'Assigned to me', async () => {
          await Hand.see();
          for (const tab of ['review', 'done', 'active']) { await Hand.press(`[data-assigned-filter="${tab}"]`); await Hand.see(.8); }
        }),
        done: () => Sandbox.isAt(MINE), after: () => $('#viewAssigned .ws')
      },
      {
        ...MINE, say: 'Start it from here, and give it an hour of your day.',
        ask: [`Press Start on “${MAIL}”`, `Tap Start on “${MAIL}”`],
        lit: () => rowOf('#viewAssigned', MAIL)() || $('#viewAssigned .ws-list'), focus: ws('#viewAssigned', MAIL, 'start'),
        act: async () => {
          await Hand.press(ws('#viewAssigned', MAIL, 'start'));
          await Hand.see();
          await Hand.press(ws('#viewAssigned', MAIL, 'plan'));
          await Hand.see(1.5);
        },
        done: () => companyTask(MAIL)?.status === 'inprogress', after: rowOf('#viewAssigned', MAIL)
      },
      {
        ...MINE, say: 'Something about it has to change? What you were given you cannot edit, but you can ask.',
        ask: [`Open “${SEO}”, press Request change and say what you need`, `Tap “${SEO}”, then Request change, and say what you need`],
        via: `${DETAILS}, ${NOTE}`, lit: askForIt(() => $(`${DETAILS} [data-detail-action="request"]`) || rowOf('#viewAssigned', SEO)()), focus: rowOf('#viewAssigned', SEO),
        act: async () => {
          await Hand.press(inCard(rowOf('#viewAssigned', SEO), '.ws-row-title'));
          await Hand.see(1.2);
          await Hand.press(`${DETAILS} [data-detail-action="request"]`);
          await Hand.type('#promptInput', 'Can this wait until Friday?');
          await Hand.press('#promptOk');
          await Hand.see();
          await closeDetails();
        },
        done: () => grew('notes', () => TaskManager.getComments(companyTask(SEO).id).length), after: () => $(`${DETAILS} .modal`) || rowOf('#viewAssigned', SEO)()
      },
      {
        ...MINE, say: 'Finished? Send it for review, with a note if you like.',
        ask: [`Press Send for review on “${PRICING}”`, `Tap Send for review on “${PRICING}”`],
        via: `${NOTE}, ${DETAILS}`, lit: askForIt(() => rowOf('#viewAssigned', PRICING)() || $('#viewAssigned .ws-list')), focus: ws('#viewAssigned', PRICING, 'submit'),
        act: async () => {
          await Hand.press(ws('#viewAssigned', PRICING, 'submit'));
          await Hand.type('#promptInput', 'The totals are right now');
          await Hand.press('#promptOk');
          await Hand.see();
          await Hand.press(ws('#viewAssigned', MAIL, 'submit'));
          await Hand.see(.8);
          await Hand.press('#promptOk');
          await Hand.see();
        },
        done: () => grew('sent', () => withStatus('inreview')), after: () => $('#viewAssigned .segmented')
      },
      become('Mert', 'Mert gave out the work, so it comes back to Mert.'),
      {
        who: 'Mert', say: 'The manager approves it, or asks for a revision and says what is missing.',
        ask: ['Press Needs review in the sidebar, then Approve or Request revision', 'Tap ☰ and Needs review, then Approve or Request revision'],
        via: `${NOTE}, ${DETAILS}`, lit: askForIt(() => (Sandbox.isAt(REVIEW) ? $('#viewReview .review-grid') : inSidebar(navLink('review'))())), focus: () => (Sandbox.isAt(REVIEW) ? $('#viewReview [data-ws-action="approve"]') : navLink('review')()),
        act: async () => {
          await openPage('review');
          await Hand.see();
          await Hand.press(ws('#viewReview', PRICING, 'open'));
          await Hand.see(1.5);
          await closeDetails();
          await Hand.press(ws('#viewReview', PRICING, 'revise'));
          await Hand.type('#promptInput', 'Please add the yearly price too.');
          await Hand.press('#promptOk');
          await Hand.see();
          await Hand.press(ws('#viewReview', MAIL, 'approve'));
          await Hand.see(1.5);
        },
        done: () => fell('sent', () => withStatus('inreview')), after: () => $('#viewReview .review-grid')
      },
      become('Deniz', 'And how does it look from the top? Back to Deniz, the Owner.'),
      {
        who: 'Deniz', say: 'Workload shows what is late and what is due. Every number leads to its tasks.',
        ask: ['Press Workload in the sidebar, then one of the numbers', 'Tap ☰ and Workload, then one of the numbers'],
        via: DETAILS, lit: () => (Sandbox.isAt(LOAD) ? [$('#viewDashboard .kpi-grid'), $('#viewDashboard .chart-grid')] : inSidebar(navLink('dashboard'))()), focus: () => $('#viewDashboard .kpi[data-load]') || navLink('dashboard')(),
        act: async () => {
          await openPage('dashboard');
          await Hand.see(1.5);
          await Hand.press('#viewDashboard .kpi[data-load="active"]');
          await Hand.see(1.5);
          await Hand.press('[data-load-clear]');
          await Hand.see();
        },
        done: () => once('led', () => Sandbox.isAt(LOAD) && ($('[data-load-clear]') || ModalController.isDetailOpen())), after: () => $(`${DETAILS} .modal`) || $('#viewDashboard .ws-list')
      },
      {
        ...LOAD, say: 'Does somebody have too much? Look at one person, and give a task to somebody else.',
        ask: ['Choose Can in the list of people, then another name beside a task', 'Choose Can in the list of people, then another name beside a task'],
        via: DETAILS, lit: () => [$('#viewDashboard .ws-subhead'), $('#viewDashboard .ws-list')], focus: () => $('#dashboardMember'),
        act: async () => {
          const id = name => DataStore.find('users', u => u.name.startsWith(`${name} `))[0].id;
          await Hand.choose('#dashboardMember', id('Can'));
          await Hand.see(1.5);
          await Hand.choose(inCard(rowOf('#viewDashboard', SEO), '[data-reassign]'), id('Zeynep'));
          await Hand.see(1.5);
          await Hand.choose('#dashboardMember', '');
          await Hand.see();
        },
        done: () => { const now = JSON.stringify(DataStore.find('tasks', t => t.scope === 'org').map(t => [t.id, t.assigneeIds]).sort()); before.who ??= now; return now !== before.who; }, after: () => $('#viewDashboard .ws-list')
      }
    ]
  };

  /* ═════════ FIND AND ADJUST ═════════ */
  const pop = () => [$('#filterBtn'), $('#filterPop')];
  const HELP = '#helpModal.active';
  const stacked = () => $('[data-density="compact"]');
  const canStack = () => !!stacked()?.checkVisibility();
  const sidebarShown = () => (narrow() ? !!$('#sidebar.open') : !document.body.classList.contains('sidebar-collapsed'));

  const FIND = {
    id: 'find', title: 'Find and adjust', line: 'Search, filter, and get anywhere with a few keys.', minutes: 4,
    start: PROJECT,
    steps: [
      {
        ...PROJECT, say: 'One search finds every task, board, page and action.',
        ask: ['Press Ctrl + K, type “pricing” and press Enter', 'Tap ⚡, type “pricing” and tap the task'],
        via: `${PALETTE}, ${DETAILS}`, lit: () => $(`${PALETTE} .palette`) || $('#paletteBtn'), focus: () => $('#paletteBtn'),
        act: async () => {
          if (touch()) await Hand.press('#paletteBtn'); else await Hand.keys('Ctrl', 'k');
          await Hand.type('#paletteInput', 'pricing');
          await Hand.see();
          if (touch()) await Hand.press('#paletteList .palette-item'); else await Hand.keys('Enter');
          await Hand.see(1.5);
        },
        done: () => ModalController.isDetailOpen(), after: () => $(`${DETAILS} .modal`)
      },
      {
        ...PROJECT, say: 'To search only this board, use the field above it. It filters as you type.',
        ask: ['Type “seo” into Search tasks', 'Tap Search tasks and type “seo”'],
        via: DETAILS, lit: () => $('#searchBox'), focus: () => $('#searchInput'),
        act: async () => {
          await closeDetails();
          if (!touch()) await Hand.keys('/');
          await Hand.type('#searchInput', 'seo');
          await Hand.see(1.8);
          await Hand.type('#searchInput', '');
          Hand.done();
          await Hand.see(.6);
        },
        typed: () => value('searchInput'), done: () => once('searched', () => value('searchInput')), after: () => $('#board')
      },
      {
        ...PROJECT, say: 'Or filter and sort it by date, priority and person.',
        ask: ['Press Filter and choose High as the priority', 'Tap the filter and choose High as the priority'],
        lit: pop, focus: () => $('#filterBtn'),
        act: async () => {
          await Hand.press('#filterBtn');
          await Hand.choose('#filterSort', 'due');
          await Hand.choose('#filterDue', 'week');
          await Hand.see();
          await Hand.choose('#filterPriority', 'high');
          await Hand.see();
          await Hand.choose('#filterAssignee', DataStore.find('users', u => u.name.startsWith('Mert '))[0].id);
          await Hand.see(1.5);
          await Hand.press('#filterClear');
          await Hand.see(.6);
          await Hand.press('#filterBtn');
        },
        done: () => once('filtered', () => value('filterPriority')), after: () => $('#board')
      },
      {
        ...PROJECT, say: 'The line above the board says how far you are, what is overdue and what is due soon. Press a number to see only that.',
        ask: ['Press the number that is overdue', 'Tap the number that is overdue'],
        lit: () => $('#boardSummary'), focus: () => $('[data-due-chip]'),
        act: async () => {
          await Hand.press('[data-due-chip="overdue"]');
          await Hand.see(1.8);
          await Hand.press('[data-clear-filters]');
          await Hand.see();
        },
        done: () => once('chip', () => $('[data-due-chip][aria-pressed="true"]')), after: () => $('#board')
      },
      {
        ...PROJECT, say: 'A long column? With a mouse, Stacked folds the cards into a deck.',
        ask: ['Press Stacked', null],
        lit: () => (canStack() ? stacked()?.parentElement : $('#board')), focus: stacked,
        act: async () => {
          if (!canStack()) { await Hand.see(); return; }
          await Hand.press(stacked);
          await Hand.see();
          await Hand.point(titled(PRICING)); // it opens under the pointer
          await Hand.see(1.5);
          await Hand.press('[data-density="comfort"]');
          await Hand.see();
        },
        done: () => once('stacked', () => BoardRenderer.getDensity() === 'compact'), after: () => $('#board')
      },
      {
        ...PROJECT, say: 'Light or dark? Vertex follows your device until you choose.',
        ask: ['Press the moon or the sun', 'Tap the moon or the sun'],
        lit: () => $('#themeBtn'), focus: () => $('#themeBtn'),
        act: async () => { await Hand.press('#themeBtn'); await Hand.see(2.5); await Hand.press('#themeBtn'); await Hand.see(); },
        done: () => { before.theme ??= Theme.resolved(); return once('themed', () => Theme.resolved() !== before.theme); }
      },
      {
        who: 'Deniz', say: ['More room for the board? Fold the sidebar away. How to Use in it explains Vertex in a few lines.', 'The sidebar opens with ☰. How to Use in it explains Vertex in a few lines.'],
        ask: ['Press ☰', 'Tap ☰'],
        lit: () => [$('#menuToggle'), sidebarShown() ? $('#sidebarGuide') : null], focus: () => $('#menuToggle'),
        act: async () => {
          await Hand.press('#menuToggle');
          await Hand.see();
          if (!sidebarShown()) { await Hand.press('#menuToggle'); await Hand.see(.6); }
          await Hand.press('#guideToggle');
          await Hand.see(2);
          await Hand.press('#guideToggle');
          if (narrow()) await Hand.press(boardLink(PROJECT.board));
        },
        done: () => { before.side ??= sidebarShown(); return once('folded', () => sidebarShown() !== before.side); }
      },
      {
        who: 'Deniz', say: 'Nearly everything has a key of its own. The ? shows them all.',
        ask: ['Press ?', null],
        via: HELP, lit: () => $(`${HELP} .modal`) || $('#paletteBtn'), focus: () => $('#paletteBtn'),
        act: async () => { await Hand.keys('?'); await Hand.see(3); await Hand.press('#helpClose'); },
        done: () => once('helped', () => $(HELP)), after: () => $(`${HELP} .modal`)
      },
      {
        who: 'Deniz', say: ['N begins a new task. G and a letter takes you to a page: G W to the week, G L to the workload.', 'With a keyboard, N begins a new task, and G and a letter takes you to a page.'],
        ask: ['Press G, then W', null],
        via: FORM, lit: () => $('.view.active'), focus: () => $('#paletteBtn'),
        act: async () => {
          await Hand.keys('n');
          await Hand.see();
          await Hand.keys('Escape');
          await Hand.chord('g', 'w');
          await Hand.see(1.2);
          await Hand.chord('g', 'l');
          await Hand.see(1.2);
          await openSidebar();
          await Hand.press(boardLink(GOALS.board));
        },
        done: () => once('went', () => Sandbox.isAt({ who: 'Deniz', view: 'week' })), after: () => $('.view.active')
      },
      {
        ...GOALS, say: ['Tab brings you to a card, the arrows from card to card, and Shift with an arrow moves it. Ctrl Z takes it back.', 'With a keyboard you can also walk from card to card, move them with Shift and an arrow, and take it back with Ctrl Z.'],
        ask: ['Go to a card with Tab, and press Shift + →', null],
        via: DETAILS, lit: () => $('#board'), focus: titled('Renew passport'),
        act: async () => {
          await Hand.take(titled('Renew passport'));
          await Hand.keys('ArrowRight');
          await Hand.keys('ArrowLeft');
          await Hand.take(titled('Renew passport'));
          await Hand.keys('Shift', 'ArrowRight');
          await Hand.see(1.5);
          await Hand.keys('Ctrl', 'z');
          await Hand.see();
        },
        done: () => { const now = JSON.stringify(onBoard().map(t => [t.id, t.status])); before.places ??= now; return once('moved', () => now !== before.places); }
      },
      {
        ...GOALS, say: ['On a card, E edits it, C makes a copy, and T plans it for today.', 'On a card, the keys E, C and T edit it, copy it and plan it for today.'],
        ask: ['Go to a card with Tab, and press E', null],
        via: FORM, lit: () => $(`${FORM} .modal`) || $('#board'), focus: titled('Renew passport'),
        act: async () => {
          await Hand.take(titled('Renew passport'));
          await Hand.keys('e');
          await Hand.see(1.5);
          await Hand.keys('Escape');
          await Hand.take(titled('Renew passport'));
          await Hand.keys('c');
          await Hand.see(1.5);
          await Hand.take(titled('Renew passport'));
          await Hand.keys('t');
          await Hand.see(1.5);
        },
        done: () => once('edited', () => $(FORM)), after: () => $(`${FORM} .modal`)
      }
    ]
  };

  /* ═════════ YOUR ACCOUNT ═════════ */
  const OUTSIDE = { out: true };
  const AYLA = { who: 'Ayla', view: 'account' };
  const EXAMPLE_PW = 'Only-an-example-1';
  const me = () => AuthManager.getProfile();
  const save = '#profileForm [type="submit"]';
  const accountCard = selector => () => $(selector)?.closest('.account-card');

  /** A picture to choose, as a file. */
  async function portrait() {
    const c = Object.assign(document.createElement('canvas'), { width: 320, height: 320 });
    const g = c.getContext('2d');
    const round = (x, y, r, colour) => { g.fillStyle = colour; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    g.fillStyle = '#f5b971';
    g.fillRect(0, 0, 320, 320);
    round(160, 128, 84, '#4a2c1d');
    round(160, 345, 120, '#1a8a7d');
    round(160, 150, 62, '#f2cda8');
    const blob = await new Promise(done => c.toBlob(done, 'image/png'));
    return new File([blob], 'me.png', { type: 'image/png' });
  }

  const ACCOUNT = {
    id: 'account', title: 'Your account', line: 'Sign up, choose your @name and photo, keep quiet hours, and save a backup.', minutes: 4,
    start: OUTSIDE,
    steps: [
      {
        ...OUTSIDE, say: 'This is where it begins. Sign up just for yourself, with a new company, or with an invitation you were sent.',
        lit: () => $('.auth-card'),
        act: async () => {
          await Hand.press('#registerTab');
          await Hand.see();
          for (const type of ['create', 'join', 'personal']) { await Hand.press(() => $(`#registerForm [value="${type}"]`)?.nextElementSibling); await Hand.see(); }
        }
      },
      {
        ...OUTSIDE, say: 'You see at once if your @name is free, and how strong your password is.',
        lit: () => $('#registerForm'),
        act: async () => {
          await Hand.type('#regName', 'Ayla Kılıç');
          await Hand.point('#regHandleStatus');
          await Hand.see();
          await Hand.type('#regEmail', 'ayla@example.com');
          await Hand.type('#regPassword', EXAMPLE_PW);
          await Hand.point('#regPwMeter');
          await Hand.see();
          await Hand.type('#regPassword2', EXAMPLE_PW);
          await Hand.press('[data-toggle-pw="regPassword"]');
          await Hand.see();
          await Hand.press('[data-toggle-pw="regPassword"]');
        }
      },
      {
        ...OUTSIDE, say: 'Create the account, and a first board is waiting for you.',
        lit: () => $('#registerForm [type="submit"]') || $('#board'),
        act: async () => { await Hand.press('#registerForm [type="submit"]'); await Hand.point('#board .task-card'); await Hand.see(2); }
      },
      {
        who: 'Ayla', say: 'Under My account you change your name, photo, colour and password.',
        ask: ['Press your name at the bottom left', 'Tap ☰, then your name at the bottom'],
        lit: inSidebar(() => $('#accountLink')), focus: () => $('#accountLink'),
        act: async () => { await openSidebar(); await Hand.press('#accountLink'); await Hand.see(1.5); },
        done: () => Sandbox.isAt(AYLA), after: () => $('#viewAccount .account-card')
      },
      {
        ...AYLA, say: 'Your Vertex ID is your name in Vertex: people invite you with it. You can copy it, or change it.',
        ask: ['Type another @name and press Save profile', 'Type another @name and tap Save profile'],
        lit: () => [$('#viewAccount .profile-hero'), $('#accHandle')?.closest('.form-group')], focus: () => $('#accHandle'),
        act: async () => {
          await Hand.press('[data-acc="copy-id"]');
          await Hand.see();
          await Hand.type('#accHandle', handleOf('Deniz'));
          await Hand.point('#accHandleStatus');
          await Hand.see(1.2);
          await Hand.press('#accHandleStatus [data-use-handle]');
          await Hand.see(.6);
          await Hand.type('#accHandle', 'ayla');
          await Hand.see();
          await Hand.type('#accName', 'Ayla Kılıç Demir');
          await Hand.press(save);
          await Hand.see();
        },
        done: () => { before.handle ??= me()?.handle; return me()?.handle !== before.handle; }, after: () => $('#viewAccount .profile-hero')
      },
      {
        ...AYLA, say: 'With a photo or a colour, people recognise you at once.',
        ask: ['Choose a colour or a photo, and press Save profile', 'Choose a colour or a photo, and tap Save profile'],
        lit: () => [$('#accPhotoPick')?.closest('.form-group'), $('#accColors')?.closest('.form-group'), $(save)], focus: () => $('#accColors .color-dot'),
        act: async () => {
          await Hand.press('#accColors .color-dot:nth-child(4)');
          await Hand.see(.8);
          await Hand.file('#accPhotoPick', () => $('#accPhotoFile'), 'me.png', portrait);
          await Hand.wait('#accPhotoCancel');
          await Hand.see();
          await Hand.press(save);
          await Hand.point('#accAvatar');
          await Hand.see(1.5);
          await Hand.press('#accPhotoRemove');
          await Hand.see();
          await Hand.press('#accPhotoCancel'); // better with it
          await Hand.see();
        },
        done: () => { const now = `${me()?.avatarColor} ${me()?.avatarPhoto?.length}`; before.looks ??= now; return now !== before.looks; }, after: () => $('#viewAccount .profile-hero')
      },
      {
        ...AYLA, say: 'Need quiet? Outside your working hours, messages from others can wait.',
        ask: ['Tick Stay quiet outside these hours, and press Save quiet hours', 'Tick Stay quiet outside these hours, and tap Save quiet hours'],
        lit: accountCard('#quietForm'), focus: () => $('#accQuietOn'),
        act: async () => {
          await Hand.time('#accQuietStart', '08:00');
          await Hand.time('#accQuietEnd', '17:00');
          await Hand.press('#accQuietOn');
          await Hand.press('#quietForm [type="submit"]');
          await Hand.see();
        },
        done: () => QuietHours.get().quietOutsideHours
      },
      {
        ...AYLA, say: 'Or focus for an hour. What came in meanwhile, you get in one go.',
        ask: ['Press Focus for 1 hour', 'Tap Focus for 1 hour'],
        lit: accountCard('#quietForm'), focus: () => $('[data-acc="focus-hour"]'),
        act: async () => { await Hand.press('[data-acc="focus-hour"]'); await Hand.see(2); await Hand.press('[data-acc="focus-end"]'); await Hand.see(); },
        done: () => once('focused', () => QuietHours.get().focusUntil)
      },
      {
        ...AYLA, say: 'The look is here as well: light, dark, or the same as your device.',
        ask: ['Press Light or Dark', 'Tap Light or Dark'],
        lit: accountCard('[data-acc="theme"]'), focus: () => $('[data-acc="theme"]'),
        act: async () => { await Hand.press('[data-acc="theme"][data-id="dark"]'); await Hand.see(1.5); await Hand.press('[data-acc="theme"][data-id="light"]'); await Hand.see(); await Hand.press('[data-acc="theme"][data-id="system"]'); await Hand.see(); },
        done: () => { before.look ??= Theme.get(); return once('looked', () => Theme.get() !== before.look); }
      },
      {
        ...AYLA, say: 'Your work is yours: save all of it as a file, or one board as a table for Excel.',
        lit: accountCard('[data-acc="backup-all"]'),
        act: async () => {
          await Hand.press('[data-acc="backup-all"]');
          await Hand.see(1.5);
          await Hand.press('[data-acc="backup-board"]');
          await Hand.see(1.5);
        }
      }
    ]
  };

  const EVERYWHERE = {
    id: 'everywhere', title: 'Everywhere', line: 'On all your devices, on the Windows desktop, and who can see what.', minutes: 1,
    steps: [
      { drawing: 'cloud', say: 'With a cloud account your boards are on all your devices. What one person changes, the others see right away.' },
      { drawing: 'who', say: 'Your day stays yours. For everything else you know who can see it.' },
      { drawing: 'windows', say: 'There is a Windows app too. It waits beside the clock, can start with Windows, and tells you what is new.' },
      { drawing: 'widgets', say: 'Its widgets keep the day on your desktop. Tick things off or add a task there, without opening Vertex.' }
    ]
  };

  const CHAPTERS = [BOARD, CARDS, PLAN, SHARING, COMPANY, WORK, FIND, ACCOUNT, EVERYWHERE];

  if (!Sandbox.inside) {
    const words = ({ id, title, say, ask, act, drawing, line, minutes, steps }) => ({ id, title, say, ask, shown: !!act, drawing, line, minutes, steps: steps?.map(words) });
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
    return !Sandbox.isAt(step) || !!elsewhere || (!!step.win && !$(step.win)) || (!!step.there && !step.there());
  }

  /** What a step has held on to is looked up once it is over: the later steps go on with it. */
  function over() {
    now?.done?.();
    stands = following();
  }

  /** Puts a step on the screen. Unless the one before it has just ended here, everything begins anew and the steps before are done unseen. */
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

  Object.assign(copy, {
    /** Puts step i of a chapter on the screen: what it needs, and nothing of it done yet. */
    async step(id, i) {
      const chapter = CHAPTERS.find(c => c.id === id);
      here = `${id}/${i}`;
      seen = false;
      Sandbox.light(null);
      await tell(chapter, i);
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
        Sandbox.light(() => now.after?.() || now.lit?.()); // what came of it may be closed again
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
