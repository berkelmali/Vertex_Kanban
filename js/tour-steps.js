/* ═══════════════════════════════════════════
   TOUR STEPS — What the tour shows, and how it knows that you did it
   Vertex KANBAN System

   FILM      the overview: scenes on the real pages that play by themselves
   CHAPTERS  what you can try, step by step
   The page around the copy reads only the words of these lists. What a step does (prepare, show,
   act, done …) runs in the copy of the app alone (js/sandbox.js), on the demo company there.

   A place:  who (first name of a demo person), view, board; without a view any page will do
   A scene:  say; act: what happens; shots: what the camera looks at before and after it; phone: what a
             narrow screen scrolls to instead
   A step:   say; ask: [with a mouse, on a touch screen] if it is your turn; null: there it is only shown
             drawing          what a picture (js/tour-drawings.js) shows instead of the app
             prepare / show   puts in place what the step needs, before / after the page has drawn it
             lit, focus       what is lit, where the keyboard goes
             win              the window the step happens in
             done, after      looks at what the app holds now, not at how you did it; what is lit then
             act              "Do it for me"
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
  const field = () => $('#board [data-quick-add="todo"] .quick-add-input');
  const comments = () => onBoard().reduce((n, t) => n + TaskManager.getComments(t.id).length, 0);

  /** The card the step is about: yours if it fits, else another one, else a new one. */
  function subject(fits = t => t.status !== 'done') {
    const usable = t => !!t && !t.parentTaskId && fits(t);
    const tasks = onBoard();
    const task = tasks.find(t => t.id === made && usable(t)) || tasks.find(usable)
      || QuickAdd.create(EXAMPLE, ProjectManager.getById(ProjectManager.getActive())).task;
    made = task.id;
    return task;
  }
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

  /* ═════════ THE OVERVIEW ═════════ */
  const FILM = [
    {
      id: 'board', title: 'Boards', say: 'Every task is a card. You see at a glance where it stands.',
      who: 'Deniz', view: 'board', board: 'Website Relaunch', shots: ['#board .column[data-status="todo"]', '#board'],
      phone: ['#board .column[data-status="todo"]', '#board .column[data-status="inprogress"]'],
      act: () => Sandbox.press(button(cardTitled('SEO audit & meta tags'), 'start'))
    },
    {
      id: 'day', title: 'Your day', say: 'Plan your day beside it. Nobody else can see this page.',
      who: 'Can', view: 'today', shots: ['#viewToday .focus3', '#viewToday .timeline'],
      act: () => Sandbox.press($('#viewToday [data-drop-focus="1"] .plan-check'))
    },
    {
      id: 'share', title: 'Shared boards', say: 'Share a board with anyone, by their @name or with a link.',
      who: 'Can', view: 'board', board: 'Weekend Hackathon', shots: ['#board', '#shareModal .modal'],
      act: () => Sandbox.press($('#shareBtn'))
    },
    {
      id: 'approve', title: 'Your company', say: 'In a company, finished work waits for approval.',
      who: 'Elif', view: 'board', board: 'Website Relaunch', shots: ['#board .column[data-status="inreview"]', '#board .column[data-status="done"]'],
      phone: ['#board .column[data-status="inreview"]', '#board .column[data-status="done"]'],
      act: () => Sandbox.press(button(cardTitled('Landing page hero redesign'), 'approve'))
    },
    {
      id: 'load', title: 'Workload', say: 'And you see early who has too much to do.',
      who: 'Deniz', view: 'dashboard', shots: ['#viewDashboard .kpi-grid', '#viewDashboard table:has(.load-cell)'],
      act: () => {
        $('#viewDashboard table:has(.load-cell)').scrollIntoView({ block: 'center', behavior: Sandbox.copy.calm ? 'auto' : 'smooth' });
        return Sandbox.pace(900);
      }
    }
  ];

  /* ═════════ THE CHAPTERS ═════════ */
  const GOALS = { who: 'Deniz', view: 'board', board: 'Personal Goals' };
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

  const CHAPTERS = [{
    id: 'board', title: 'Your board', line: 'Add a task, move it, open it, and undo what went wrong.', minutes: 2,
    steps: [
      {
        ...GOALS, say: 'Every task is a card. It goes from To Do to In Progress to Done.',
        lit: () => $('#board')
      },
      {
        ...GOALS, say: 'Type a task the way you would say it. A day and a !priority are understood.',
        ask: [`Your turn: type “${EXAMPLE}” and press Enter`, 'Your turn: tap the lit line, type a task and press Enter'],
        lit: () => $('#board [data-quick-add="todo"]')?.parentElement, focus: field,
        done: () => {
          const added = onBoard().find(t => !before.status.has(t.id));
          if (added) made = added.id;
          return !!added;
        },
        after: () => mine(),
        act: async () => {
          await Sandbox.type(field, EXAMPLE);
          await Sandbox.pace(500);
          field().form.requestSubmit();
        }
      },
      {
        ...GOALS, say: 'When you start on it, move it to In Progress.',
        ask: ['Your turn: drag the card to In Progress, or press Start on it', 'Your turn: tap the card, then ▶ Start'],
        prepare: () => subject(t => t.status === 'todo'), focus: mine, via: DETAILS,
        lit: () => $(`${DETAILS} [data-detail-action="start"]`) || mine(),
        done: () => onBoard().some(t => before.status.get(t.id) === 'todo' && t.status !== 'todo'),
        after: () => $(`${DETAILS} .modal`) || mine(),
        act: () => Sandbox.press(button(mine(), 'start'))
      },
      {
        ...GOALS, say: 'Open a card to see everything about it.',
        ask: ['Your turn: click the card', 'Your turn: tap the card'],
        prepare: () => subject(), lit: mine, focus: mine,
        done: () => ModalController.isDetailOpen(), after: () => $(`${DETAILS} .modal`),
        act: () => Sandbox.press(mine().querySelector('.task-card-title'))
      },
      {
        ...GOALS, say: 'Note how it is going. On a shared board the others read it too. Web addresses become links.',
        ask: ['Your turn: write a comment and press Post', 'Your turn: write a comment and tap Post'],
        win: DETAILS, prepare: () => ModalController.openDetailModal(subject().id),
        lit: () => $('#detailBody .activity-composer'), focus: () => $('#commentInput'),
        done: () => comments() > before.comments, after: () => $('#detailBody .activity-list'),
        act: async () => {
          await Sandbox.type(() => $('#commentInput'), 'The first draft is ready');
          await Sandbox.press($('#commentPost'));
        }
      },
      {
        ...GOALS, say: 'Edit has the rest: due date, reminder, and Repeat for work that comes back.',
        win: FORM, prepare: () => ModalController.openTaskModal(null, subject().id),
        lit: () => [$('#taskForm .form-row:has(#taskDue)'), $('#repeatGroup')]
      },
      {
        ...GOALS, say: 'Is it a big one? Split it. The card counts its pieces and shows where they are.',
        prepare: () => {
          const task = subject();
          if (TaskManager.getChildren(task.id).length) return;
          [['Check the prices', 'done'], ['Write the cover letter', 'todo']].forEach(([title, status]) =>
            TaskManager.create({ projectId: task.projectId, parentTaskId: task.id, title, status, priority: 'medium', assigneeIds: task.assigneeIds }));
        },
        show: pointAtMine, lit: mine
      },
      {
        ...GOALS, say: 'The ⋯ on a card has more: duplicate it, plan it for today, delete it.',
        prepare: () => subject(), show: () => button(mine(), 'menu').click(),
        win: '.context-menu', lit: () => $('.context-menu')
      },
      {
        ...GOALS, say: 'Deleted the wrong card? For a few seconds you can take it back.',
        ask: ['Your turn: press Undo, or Ctrl + Z', 'Your turn: tap Undo'],
        prepare: () => {
          const copy = TaskManager.duplicate(subject().id).task;
          TaskManager.deleteTask(copy.id);
          before.gone = copy.id;
        },
        win: '.toast.has-action:not(.removing)', lit: () => $('.toast.has-action:not(.removing)'), focus: () => $('.toast-action'),
        done: () => onBoard().some(t => t.id === before.gone), after: () => cardOf(TaskManager.getById(before.gone)),
        act: () => Sandbox.press($('.toast.has-action:not(.removing) .toast-action'))
      },
      {
        ...GOALS, say: 'The + beside a heading makes another board: private, shared, or for your company.',
        prepare: showSidebar, lit: () => $('[data-new-project="personal"]')?.parentElement
      }
    ]
  }, {
    id: 'day', title: 'Your day', line: 'Plan today, look at the week, and close the day.', minutes: 1,
    steps: [
      {
        ...DAY, say: 'Today is a page of your own. Nobody else can see it, not even your boss.',
        lit: () => $('#viewToday .planner-head')
      },
      {
        ...DAY, say: 'Bring work from any of your boards into your day. Its status stays the same in both places.',
        ask: ['Your turn: press + beside a task, or drag it onto an hour', 'Your turn: tap + beside a task'],
        prepare: () => {
          if (!planButton()) PersonalPlanner.removeTaskFromPlan(today().blocks.find(b => b.taskId).taskId, { silent: true });
          before.blocks = new Set(today().blocks.map(b => b.id));
          before.chosen = chosen();
        },
        lit: () => $('#viewToday .side-card'), focus: planButton,
        done: () => today().blocks.some(b => !before.blocks.has(b.id)) || chosen() > before.chosen,
        after: () => [...document.querySelectorAll('#viewToday .plan-block')].find(b => !before.blocks.has(b.dataset.blockId)) || $('#viewToday .focus3'),
        act: () => Sandbox.press(planButton())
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
        ask: ['Your turn: press 🌙 Close the day', 'Your turn: tap 🌙 Close the day'],
        prepare: workLeft, lit: closeDay, focus: closeDay,
        done: () => !!$(HANDOVER), after: () => $(`${HANDOVER} .confirm-dialog`),
        act: () => Sandbox.press(closeDay())
      },
      {
        ...DAY, say: 'Tell the others where the work stands. What you did not finish moves to tomorrow.',
        ask: ['Your turn: write a line, or none, and press Close the day', 'Your turn: write a line, or none, and tap Close the day'],
        prepare: () => { workLeft(); before.left = unfinished(); closeDay().click(); },
        win: HANDOVER, lit: () => $(`${HANDOVER} .confirm-dialog`), focus: () => $('#handoverList input'),
        done: () => unfinished() < before.left, after: () => [$('#viewToday .planner-head'), $('#viewToday .focus3')],
        act: async () => {
          await Sandbox.type(() => $('#handoverList input'), 'API done, two tests are missing');
          await Sandbox.press($('#handoverOk'));
        }
      }
    ]
  }, {
    id: 'share', title: 'Share and join', line: 'Invite people to a board, by name or with a link.', minutes: 1,
    steps: [
      {
        ...SHARED, say: 'You can share a board with anyone. Nobody needs a company for that.',
        ask: ['Your turn: press Share', 'Your turn: tap Share'],
        lit: () => $('#shareBtn'), focus: () => $('#shareBtn'),
        done: () => ShareDialog.isOpen(), after: () => $('#shareModal .modal'),
        act: () => Sandbox.press($('#shareBtn'))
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
        ask: ['Your turn: press Accept & join', 'Your turn: tap Accept & join'],
        prepare: () => {
          offTheBoard();
          DataStore.update('invites', DataStore.find('invites', i => i.code === LINK)[0].id, { revoked: false });
          Router.follow(`#invite=${LINK}`);
        },
        win: '#confirmOverlay.active', lit: () => $('#confirmOverlay.active .confirm-dialog'), focus: () => $('#confirmOk'),
        done: () => !!Sandbox.boardNamed(HACK), after: () => $('#board'),
        act: () => Sandbox.press($('#confirmOk'))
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
        ask: ['Your turn: point at the lit card and press ↳ Delegate', 'Your turn: tap the lit card, then ↳ Delegate a piece'],
        prepare: () => work(LAUNCH, 'inprogress'), focus: mine, via: DETAILS,
        lit: () => $(`${DETAILS} #detailDelegateBtn`) || mine(),
        done: () => !!$(FORM), after: () => $(`${FORM} .modal`),
        act: () => Sandbox.press(button(mine(), 'delegate'))
      },
      {
        ...PROJECT, who: 'Mert', say: 'Say what the piece is, who does it and by when. Owners can choose anyone, managers their team.',
        ask: ['Your turn: choose Can as the assignee, then press Delegate Task', 'Your turn: choose Can as the assignee, then tap Delegate Task'],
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
          await Sandbox.type(() => $('#assigneeInput'), 'Can');
          await Sandbox.pace(400);
          $('#assigneeInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await Sandbox.press($('#taskModalSave'));
        }
      },
      {
        ...PROJECT, who: 'Mert', say: 'Threads lead from the card to its pieces, and it counts how many are done.',
        prepare: () => work(LAUNCH, 'inprogress'), show: pointAtMine, lit: mine
      },
      {
        who: 'Can', view: 'assigned', say: 'Employees find their work under Assigned to me. When it is done, it goes to review.',
        ask: ['Your turn: press Send for review, and add a note if you like', 'Your turn: tap Send for review, and add a note if you like'],
        prepare: () => { work(PRICING, 'inprogress'); $('[data-assigned-filter="active"]').click(); }, via: DETAILS,
        lit: () => $(`${NOTE} .confirm-dialog`) || row('#viewAssigned'), focus: () => row('#viewAssigned')?.querySelector('[data-ws-action="submit"]'),
        done: () => status() === 'inreview', after: () => $('[data-assigned-filter="review"]'),
        act: async () => {
          await Sandbox.press(row('#viewAssigned').querySelector('[data-ws-action="submit"]'));
          await Sandbox.type(() => $('#promptInput'), 'The totals are right now');
          await Sandbox.press($('#promptOk'));
        }
      },
      {
        who: 'Mert', view: 'review', say: 'Their manager approves it, or asks for a revision and says what is missing.',
        ask: ['Your turn: press Approve or Request revision', 'Your turn: tap Approve or Request revision'],
        prepare: () => work(PRICING, 'inreview'), via: DETAILS,
        lit: () => $(`${NOTE} .confirm-dialog`) || row('#viewReview'), focus: () => row('#viewReview')?.querySelector('[data-ws-action="approve"]'),
        done: () => status() !== 'inreview', after: () => $('#viewReview .review-grid'),
        act: () => Sandbox.press(row('#viewReview').querySelector('[data-ws-action="approve"]'))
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
        ask: ['Your turn: press Ctrl + K, type “pricing” and press Enter', 'Your turn: tap ⚡, type “pricing” and tap the task'],
        via: PALETTE, lit: () => $(`${PALETTE} .palette`) || $('#paletteBtn'), focus: () => $('#paletteBtn'),
        done: () => ModalController.isDetailOpen(), after: () => $(`${DETAILS} .modal`),
        act: async () => {
          await Sandbox.press($('#paletteBtn'));
          await Sandbox.type(() => $('#paletteInput'), 'pricing');
          await Sandbox.pace(700);
          await Sandbox.press($('#paletteList .palette-item'));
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
        ask: ['Your turn: press Stacked', null],
        lit: () => (stacked()?.checkVisibility() ? stacked() : $('#board')), focus: stacked,
        done: () => BoardRenderer.getDensity() === 'compact', after: () => $('#board'),
        act: () => Sandbox.press(stacked())
      },
      {
        ...PROJECT, say: 'Light or dark? Vertex follows your device until you choose.',
        ask: ['Your turn: press the moon or the sun', 'Your turn: tap the moon or the sun'],
        prepare: () => { before.theme = Theme.resolved(); }, lit: () => $('#themeBtn'), focus: () => $('#themeBtn'),
        done: () => Theme.resolved() !== before.theme, after: () => $('#themeBtn'),
        act: () => Sandbox.press($('#themeBtn'))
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
        ask: ['Your turn: press Focus for 1 hour', 'Your turn: tap Focus for 1 hour'],
        prepare: () => { if (QuietHours.get().focusUntil) QuietHours.endFocus(); App.renderView(); },
        lit: () => $('#quietForm').parentElement, focus: () => $('[data-acc="focus-hour"]'),
        done: () => !!QuietHours.get().focusUntil, after: () => $('#quietForm').parentElement,
        act: () => Sandbox.press($('[data-acc="focus-hour"]'))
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
    const words = ({ id, title, say, ask, shots, phone, drawing, line, minutes, steps }) => ({ id, title, say, ask, shots, phone, drawing, line, minutes, steps: steps?.map(words) });
    return { EXAMPLE, FILM: FILM.map(words), CHAPTERS: CHAPTERS.map(words) };
  }

  /* ═════════ IN THE COPY ═════════ */
  const { copy } = Sandbox;
  let now = null;  // the scene or step on the screen
  let seed = null; // the demo company as it was at first
  let kept = null; // what you had done when the overview began to play again
  const look = Theme.get();
  copy.ready.then(() => { seed = copy.save(); });

  function put(step) {
    Sandbox.closeWindows();
    Sandbox.goTo(step);
    if (BoardRenderer.getDensity() === 'compact') BoardRenderer.setDensity('comfort');
    before = { status: new Map(onBoard().map(t => [t.id, t.status])), comments: comments() };
    step.prepare?.();
  }

  function begin(step) {
    Sandbox.newTurn();
    now = step;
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
    /** Puts scene i of the overview on the screen. */
    film(i) {
      Sandbox.light(null);
      begin(FILM[i]);
    },
    /** The overview plays on a fresh demo company; endFilm() gives back yours. */
    startFilm() { kept ??= copy.save(); copy.load(seed); },
    endFilm() { if (kept) copy.load(kept); kept = null; },
    step(chapter, i) {
      begin(CHAPTERS.find(c => c.id === chapter).steps[i]);
      Sandbox.light(now.lit);
    },
    /** Does what the scene or the step is about, so that you can watch. */
    async act() {
      try { await now.act?.(); } finally { Sandbox.dropHand(); }
    },
    /** done: the app holds what the step asked for. away: you are somewhere the step cannot be done. */
    look() {
      if (now.done?.()) {
        Sandbox.light(now.after);
        return { done: true, away: false };
      }
      const window = $('.modal-overlay.active');
      const elsewhere = window && !(now.win && window.matches(now.win)) && !(now.via && window.matches(now.via));
      return { done: false, away: !Sandbox.isAt(now) || !!elsewhere || (!!now.win && !$(now.win)) };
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
      now = null;
      Sandbox.light(null);
      Sandbox.quietly(Sandbox.closeWindows);
      Theme.set(look); // the next chapter looks like the tour again
    }
  });
  return { EXAMPLE, FILM, CHAPTERS };
})();
