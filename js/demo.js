/* ═══════════════════════════════════════════
   DEMO SEEDER — Starter board and a local demo company
   Vertex KANBAN System

   The demo company exists only in this browser's storage. Its
   people are fictional; every demo account uses the password
   "demo" and can also be switched to from the sidebar.
   ═══════════════════════════════════════════ */

const DemoSeeder = (() => {
  const DEMO_PASSWORD = 'demo';
  const PEOPLE = [
    { key: 'owner', name: 'Deniz Arslan', email: 'deniz@vertex.demo', role: 'owner', dept: 'Leadership', title: 'Founder & CEO' },
    { key: 'mert', name: 'Mert Yılmaz', email: 'mert@vertex.demo', role: 'manager', manager: 'owner', dept: 'Engineering', title: 'Engineering Lead' },
    { key: 'elif', name: 'Elif Demir', email: 'elif@vertex.demo', role: 'manager', manager: 'owner', dept: 'Design', title: 'Design Lead' },
    { key: 'can', name: 'Can Öztürk', email: 'can@vertex.demo', role: 'employee', manager: 'mert', dept: 'Engineering', title: 'Frontend Developer' },
    { key: 'zeynep', name: 'Zeynep Şahin', email: 'zeynep@vertex.demo', role: 'employee', manager: 'mert', dept: 'Engineering', title: 'Backend Developer' },
    { key: 'ece', name: 'Ece Koç', email: 'ece@vertex.demo', role: 'employee', manager: 'elif', dept: 'Design', title: 'Product Designer' }
  ];

  const iso = (daysAgo = 0, hours = 0) => new Date(Date.now() - daysAgo * 86400000 - hours * 3600000).toISOString();
  const day = offset => Utils.addDays(Utils.dayStr(), offset);

  function task(fields) {
    const record = {
      description: '', labels: [], requiresApproval: false, approvedBy: null, approvedAt: null,
      submittedAt: null, revisionCount: 0, reminder: '', priority: 'medium',
      createdAt: iso(6), updatedAt: iso(0, 2), ...fields
    };
    // Company tasks list who may see them (the cloud rules require it).
    if (record.scope === 'org') record.visibleTo = TaskManager.computeVisibleTo(record);
    return DataStore.insert('tasks', record);
  }

  function comment(taskId, userId, kind, text, hoursAgo) {
    DataStore.insert('comments', { taskId, userId, kind, text, createdAt: iso(0, hoursAgo) });
  }

  function notification(recipientId, actorId, type, text, t, detail = '', hoursAgo = 1) {
    DataStore.insert('notifications', {
      recipientId, actorId, actorName: OrgManager.userName(actorId), type, text, taskTitle: t.title, detail,
      taskId: t.id, projectId: t.projectId, orgId: t.orgId, read: false, createdAt: iso(0, hoursAgo)
    });
  }

  /** Builds the demo company once and returns its owner. */
  async function ensureDemoCompany() {
    const existing = DataStore.find('orgs', o => o.isDemo)[0];
    if (existing && DataStore.get('users', existing.ownerId)) return DataStore.get('users', existing.ownerId);

    const u = {};
    for (const p of PEOPLE) {
      const already = DataStore.find('users', x => x.email === p.email)[0];
      u[p.key] = already || DataStore.insert('users', {
        name: p.name, handle: AuthManager.uniqueHandle(p.name), email: p.email, ...(await AuthManager.createPasswordFields(DEMO_PASSWORD)),
        isDemo: true, lastOrgId: null, createdAt: iso(30)
      });
    }
    const org = DataStore.insert('orgs', { name: 'Vertex Demo Co.', ownerId: u.owner.id, isDemo: true, createdAt: iso(30) });
    PEOPLE.forEach(p => DataStore.insert('members', {
      orgId: org.id, userId: u[p.key].id, role: p.role, managerId: p.manager ? u[p.manager].id : null,
      department: p.dept, jobTitle: p.title, joinedAt: iso(30)
    }));
    Object.values(u).forEach(x => DataStore.update('users', x.id, { lastOrgId: org.id }));

    const web = DataStore.insert('projects', { scope: 'org', orgId: org.id, ownerId: u.owner.id, name: 'Website Relaunch', description: 'New marketing site for Q1', color: '#e17055', createdAt: iso(20) });
    const app = DataStore.insert('projects', { scope: 'org', orgId: org.id, ownerId: u.mert.id, name: 'Mobile App v2', description: 'Rebuild of the customer app', color: '#0984e3', createdAt: iso(18) });
    const base = p => ({ projectId: p.id, orgId: org.id, scope: 'org' });

    const hero = task({ ...base(web), title: 'Landing page hero redesign', description: 'New hero section with illustration, headline A/B variants and mobile layout.', status: 'inreview', priority: 'high', assigneeIds: [u.ece.id], createdBy: u.elif.id, assignedBy: u.elif.id, requiresApproval: true, submittedAt: iso(0, 3), dueDate: day(1) });
    const launch = task({ ...base(web), title: 'Conversion & analytics launch', description: 'Coordinate pricing rollout and event tracking across the team.', status: 'inprogress', priority: 'high', assigneeIds: [u.mert.id], createdBy: u.owner.id, assignedBy: u.owner.id, requiresApproval: true, dueDate: day(4) });
    const pricing = task({ ...base(web), parentTaskId: launch.id, parentTitle: launch.title, title: 'Implement pricing page', description: 'Monthly/annual toggle, three plans, FAQ accordion.', status: 'inprogress', priority: 'high', assigneeIds: [u.can.id], createdBy: u.mert.id, assignedBy: u.mert.id, requiresApproval: true, revisionCount: 1, dueDate: day(2) });
    const analytics = task({ ...base(web), parentTaskId: launch.id, parentTitle: launch.title, title: 'Set up analytics events', description: 'Track sign-up funnel and pricing interactions.', status: 'todo', assigneeIds: [u.zeynep.id], createdBy: u.mert.id, assignedBy: u.mert.id, dueDate: day(4) });
    const seo = task({ ...base(web), title: 'SEO audit & meta tags', description: 'Titles, descriptions, Open Graph images for every page.', status: 'todo', priority: 'medium', assigneeIds: [u.can.id], createdBy: u.owner.id, assignedBy: u.owner.id, requiresApproval: true, dueDate: day(-1) });
    task({ ...base(web), title: 'Brand color tokens', description: 'Define the palette as design tokens.', status: 'done', priority: 'medium', assigneeIds: [u.ece.id], createdBy: u.elif.id, assignedBy: u.elif.id, requiresApproval: true, approvedBy: u.elif.id, approvedAt: iso(3), completedAt: iso(3), dueDate: day(-3) });
    task({ ...base(web), title: 'Choose a CMS', description: 'Compare three headless CMS options and recommend one.', status: 'done', priority: 'high', assigneeIds: [u.mert.id], createdBy: u.owner.id, assignedBy: u.owner.id, requiresApproval: true, approvedBy: u.owner.id, approvedAt: iso(5), completedAt: iso(5), dueDate: day(-5) });

    const coreServices = task({ ...base(app), title: 'Mobile v2 core services', description: 'Deliver auth, push notifications and crash reporting for the v2 milestone.', status: 'inprogress', priority: 'critical', assigneeIds: [u.mert.id], createdBy: u.owner.id, assignedBy: u.owner.id, requiresApproval: true, dueDate: day(6) });
    const authApi = task({ ...base(app), parentTaskId: coreServices.id, parentTitle: coreServices.title, title: 'Auth API endpoints', description: 'Sign-up, login, refresh token, password reset.', status: 'inprogress', priority: 'critical', assigneeIds: [u.zeynep.id], createdBy: u.mert.id, assignedBy: u.mert.id, requiresApproval: true, dueDate: day(3) });
    const push = task({ ...base(app), parentTaskId: coreServices.id, parentTitle: coreServices.title, title: 'Push notification service', status: 'todo', priority: 'medium', assigneeIds: [u.zeynep.id], createdBy: u.mert.id, assignedBy: u.mert.id, requiresApproval: true, dueDate: day(6) });
    task({ ...base(app), title: 'Onboarding screens', description: 'Three-step onboarding with skip option.', status: 'inprogress', priority: 'high', assigneeIds: [u.ece.id, u.can.id], createdBy: u.owner.id, assignedBy: u.owner.id, requiresApproval: true, dueDate: day(5) });
    const crash = task({ ...base(app), parentTaskId: coreServices.id, parentTitle: coreServices.title, title: 'Crash reporting setup', status: 'done', priority: 'low', assigneeIds: [u.can.id], createdBy: u.mert.id, assignedBy: u.mert.id, completedAt: iso(2), dueDate: day(-2) });
    const roadmap = task({ ...base(app), title: 'Quarterly roadmap review', description: 'Prepare the Q1 roadmap for the leadership review.', status: 'inreview', priority: 'high', assigneeIds: [u.mert.id], createdBy: u.owner.id, assignedBy: u.owner.id, requiresApproval: true, submittedAt: iso(0, 1), dueDate: day(0) });

    comment(launch.id, u.mert.id, 'delegate', `${pricing.title} → ${u.can.name}`, 28);
    comment(launch.id, u.mert.id, 'delegate', `${analytics.title} → ${u.zeynep.name}`, 28);
    comment(coreServices.id, u.mert.id, 'delegate', `${authApi.title} → ${u.zeynep.name}`, 36);
    comment(coreServices.id, u.mert.id, 'delegate', `${push.title} → ${u.zeynep.name}`, 36);
    comment(coreServices.id, u.mert.id, 'delegate', `${crash.title} → ${u.can.name}`, 36);
    comment(hero.id, u.ece.id, 'submit', 'Hero is ready for desktop and mobile. Variant B uses the shorter headline.', 3);
    comment(pricing.id, u.can.id, 'submit', 'Pricing page done, toggle works.', 26);
    comment(pricing.id, u.mert.id, 'revision', 'The annual toggle does not update the totals in the comparison table.', 20);
    comment(pricing.id, u.can.id, 'comment', 'Found it, the table reads the old state. Fixing today.', 2);
    comment(roadmap.id, u.mert.id, 'submit', 'Draft is in the shared folder; the mobile milestones moved by two weeks.', 1);

    notification(u.owner.id, u.mert.id, 'submitted', 'sent for review', roadmap, 'Draft is in the shared folder; the mobile milestones moved by two weeks.', 1);
    notification(u.elif.id, u.ece.id, 'submitted', 'sent for review', hero, 'Hero is ready for desktop and mobile.', 3);
    notification(u.can.id, u.mert.id, 'revision', 'requested a revision on', pricing, 'The annual toggle does not update the totals in the comparison table.', 20);
    notification(u.can.id, u.owner.id, 'assigned', 'assigned you', seo, '', 30);
    notification(u.zeynep.id, u.mert.id, 'assigned', 'assigned you', push, '', 5);

    const personal = (owner, name, color, items) => {
      const p = DataStore.insert('projects', { scope: 'personal', orgId: null, ownerId: owner.id, name, description: 'Private board', color, createdAt: iso(10) });
      items.forEach(([title, status, offset, priority]) => task({
        projectId: p.id, orgId: null, scope: 'personal', title, status, priority: priority || 'medium',
        assigneeIds: [owner.id], createdBy: owner.id, assignedBy: owner.id, dueDate: day(offset)
      }));
      return p;
    };
    personal(u.owner, 'Personal Goals', '#22c55e', [['Read "Good Strategy Bad Strategy"', 'inprogress', 6], ['Plan team offsite', 'todo', 9, 'high'], ['Renew passport', 'todo', 14, 'low']]);
    personal(u.can, 'Learning', '#8b5cf6', [['Finish TypeScript generics course', 'inprogress', 5], ['Write a blog post about CSS :has()', 'todo', 10, 'low']]);

    const plan = (user, top, blocks, todos, notes) => DataStore.put('plans', {
      id: `${user.id}_${Utils.dayStr()}`, userId: user.id, date: Utils.dayStr(), top, notes,
      blocks: blocks.map(([hour, title, taskId, done]) => ({ id: Utils.uid(), hour, title, taskId: taskId || null, done: !!done })),
      todos: todos.map(([text, done]) => ({ id: Utils.uid(), text, done: !!done }))
    });
    plan(u.can, [{ text: pricing.title, taskId: pricing.id, done: false }, { text: 'Review Zeynep\'s PR', taskId: null, done: false }, null],
      [[9, 'Standup', null, true], [10, pricing.title, pricing.id], [14, seo.title, seo.id], [17, 'Gym']],
      [['Book dentist appointment'], ['Reply to recruiter', true]], 'Ask Mert about the API rate limits before starting the SEO pass.');
    plan(u.owner, [{ text: roadmap.title, taskId: roadmap.id, done: false }, { text: 'Investor update email', taskId: null, done: false }, null],
      [[10, 'Investor call'], [15, roadmap.title, roadmap.id]],
      [['Sign contractor agreement']], '');

    DataStore.insert('invites', {
      type: 'org', orgId: org.id, projectId: null, code: 'VX-DEMO-TEAM', targetUserId: null, role: 'employee', managerId: u.mert.id, createdBy: u.owner.id,
      createdAt: iso(1), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), revoked: false, uses: 0
    });

    // A shared board outside the company: Can invited Zeynep (editor) and Ece (viewer), and Mert is invited.
    const hack = DataStore.insert('projects', {
      scope: 'shared', orgId: null, ownerId: u.can.id, name: 'Weekend Hackathon', description: 'Side project with friends',
      color: '#ec4899', createdAt: iso(4),
      members: [{ userId: u.zeynep.id, role: 'editor', addedAt: iso(3) }, { userId: u.ece.id, role: 'viewer', addedAt: iso(2) }]
    });
    const sharedTask = (title, status, assignee, offset, priority = 'medium') => task({
      projectId: hack.id, orgId: null, scope: 'shared', title, status, priority,
      assigneeIds: [assignee.id], createdBy: u.can.id, assignedBy: u.can.id, dueDate: day(offset)
    });
    sharedTask('Pick the hackathon idea', 'done', u.can, -1, 'high');
    sharedTask('Set up the repo and CI', 'inprogress', u.zeynep, 2);
    sharedTask('Sketch the landing screen', 'todo', u.can, 4, 'low');
    DataStore.insert('invites', {
      type: 'project', projectId: hack.id, orgId: null, code: 'PJ-DEMO-HACK', targetUserId: null, role: 'editor',
      createdBy: u.can.id, createdAt: iso(1), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), revoked: false, uses: 0
    });
    DataStore.insert('invites', {
      type: 'project', projectId: hack.id, orgId: null, code: null, targetUserId: u.mert.id, status: 'pending', role: 'viewer',
      createdBy: u.can.id, createdAt: iso(0, 2), expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(), revoked: false, uses: 0
    });
    DataStore.insert('notifications', {
      recipientId: u.mert.id, actorId: u.can.id, actorName: u.can.name, type: 'invite', text: 'invited you to the board "Weekend Hackathon" as Viewer',
      taskTitle: '', detail: '', taskId: '', projectId: hack.id, orgId: '', link: '#/account', read: false, createdAt: iso(0, 2)
    });
    return u.owner;
  }

  /** Personal starter board for a fresh account (no toasts, no notifications). */
  function seedStarterBoard(userId) {
    const project = DataStore.insert('projects', {
      scope: 'personal', orgId: null, ownerId: userId, name: 'Vertex KANBAN Project',
      description: 'CMPE314 Software Engineering — Task Management System', color: '#1a8a7d', createdAt: new Date().toISOString()
    });
    const items = [
      ['Requirements Gathering', 'Collect and document system requirements from stakeholders', 'done', 'high', -10],
      ['Use Case Analysis', 'Create UML use case diagrams for the system', 'done', 'high', -7],
      ['System Architecture Design', 'Design the overall system architecture and tech stack', 'done', 'critical', -5],
      ['Database Design', 'Design the schema for users, organizations, projects and tasks', 'inprogress', 'high', 2],
      ['UI/UX Prototyping', 'Create wireframes, mockups, and premium UI designs for the Kanban interface', 'inprogress', 'medium', 3],
      ['Frontend Architecture & Kanban Development', 'Implement the Kanban board, responsive layout, dynamic filters, and drag-and-drop functionality', 'inprogress', 'critical', 5],
      ['Backend Integration', 'Connect the DataStore to a cloud backend (Firebase)', 'todo', 'high', 7],
      ['Setup Dev Environment', 'Configure Git and a local web server for the project', 'done', 'medium', -8],
      ['Unit Testing', 'Write unit tests for core task management modules', 'todo', 'medium', 10],
      ['Bug Fixing & QA', 'Fix bugs found during integration and user testing', 'todo', 'medium', 14],
      ['Project Documentation', 'Write final project report, user manual, and deployment guide', 'todo', 'low', 15]
    ];
    items.forEach(([title, description, status, priority, offset]) => task({
      projectId: project.id, orgId: null, scope: 'personal', title, description, status, priority,
      assigneeIds: [userId], createdBy: userId, assignedBy: userId, dueDate: day(offset), createdAt: new Date().toISOString()
    }));
    return project;
  }

  /** First company project for a new owner, with two onboarding tasks. */
  function seedCompanyStarter(orgId, ownerId) {
    const project = DataStore.insert('projects', {
      scope: 'org', orgId, ownerId, name: 'Company Roadmap', description: 'Your first company project', color: '#f59e0b', createdAt: new Date().toISOString()
    });
    [['Invite your first teammates', 'Open Team & hierarchy, generate an invite code and send it.', 'high', 1],
      ['Create a project for each team', 'Managers can then assign and approve work for their own people.', 'medium', 3]]
      .forEach(([title, description, priority, offset]) => task({
        projectId: project.id, orgId, scope: 'org', title, description, status: 'todo', priority,
        assigneeIds: [ownerId], createdBy: ownerId, assignedBy: ownerId, dueDate: day(offset), createdAt: new Date().toISOString()
      }));
    return project;
  }

  return { ensureDemoCompany, seedStarterBoard, seedCompanyStarter, DEMO_PASSWORD };
})();
