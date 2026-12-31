/* ═══════════════════════════════════════════
   TOUR STEPS — What the tour shows, and how it knows that you did it
   Vertex KANBAN System

   FILM      the overview: scenes on the real pages that play by themselves
   CHAPTERS  what you can try, step by step
   The page around the copy reads only the words of these lists. What a step does (prepare, show,
   act, done …) runs in the copy of the app alone (js/sandbox.js), on the demo company there.

   A place:  who (first name of a demo person), view, board
   A scene:  say; act: what happens; shots: what the camera looks at before and after it; phone: what a
             narrow screen scrolls to instead
   A step:   say; ask: [with a mouse, on a touch screen] if it is your turn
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
        ...GOALS, say: 'Note how it is going. On a shared board, the others can read it.',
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
        win: '#taskModal.active', prepare: () => ModalController.openTaskModal(null, subject().id),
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
        // Pointing at a card draws the threads to its pieces.
        show: () => mine()?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })),
        lit: mine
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
        prepare: () => { document.body.classList.remove('sidebar-collapsed'); if (innerWidth <= 768) $('#sidebar').classList.add('open'); },
        lit: () => $('[data-new-project="personal"]')?.parentElement
      }
    ]
  }];

  if (!Sandbox.inside) {
    const words = ({ id, title, say, ask, shots, phone, line, minutes, steps }) => ({ id, title, say, ask, shots, phone, line, minutes, steps: steps?.map(words) });
    return { EXAMPLE, FILM: FILM.map(words), CHAPTERS: CHAPTERS.map(words) };
  }

  /* ═════════ IN THE COPY ═════════ */
  const { copy } = Sandbox;
  let now = null;  // the scene or step on the screen
  let seed = null; // the demo company as it was at first
  let kept = null; // what you had done when the overview began to play again
  copy.ready.then(() => { seed = copy.save(); });

  function put(step) {
    Sandbox.closeWindows();
    Sandbox.goTo(step);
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
    }
  });
  return { EXAMPLE, FILM, CHAPTERS };
})();
