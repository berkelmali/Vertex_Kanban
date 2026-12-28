/* ═══════════════════════════════════════════
   APP CONTROLLER — Bootstrapping, Auth screens, Sidebar,
   View routing, Live refresh
   Vertex KANBAN System
   ═══════════════════════════════════════════ */

const App = (() => {
  const $ = id => document.getElementById(id);
  const esc = Utils.esc;
  const VIEW_TITLES = {
    today: 'My Day', week: 'My Week', assigned: 'Assigned to me', review: 'Needs review',
    team: 'Team & hierarchy', dashboard: 'Team workload', account: 'My account'
  };
  let currentView = 'board';
  let pendingRender = false;

  /* ═════════ BOOT ═════════ */
  const PENDING_INVITE_KEY = 'vertex_pending_invite';
  const SIDEBAR_KEY = 'vertex_pref_sidebar';

  const DEMO_AFTER_RELOAD = 'vertex_open_demo';
  let authFlowActive = false;   // a login/sign-up handler will show the app itself
  let connected = null;         // cloud: resolves once the signed-in user's data is loaded
  let resolveConnected = null;

  async function init() {
    Utils.watchAvatars(document.body);
    captureInviteFromUrl();
    // An invite link opened while the app is already running (before the router sees the hash).
    window.addEventListener('hashchange', () => {
      if (!captureInviteFromUrl()) return;
      if (AuthManager.getCurrentUser() && $('appView').classList.contains('active')) handlePendingInvite();
      else { renderInviteBanner(); applyInviteLink(); }
    });
    ModalController.init();
    bindAuth();
    bindShell();
    Palette.init();
    Tour.init();
    SignInScene.init($('authScene'));
    Router.init(renderView);

    let mode = Backend.preferredMode();
    if (mode === 'cloud') {
      showBoot('Connecting to Vertex cloud…');
      try {
        await CloudBackend.start(Backend.firebaseSettings());
      } catch (e) {
        console.error('[cloud] Firebase could not start', e);
        mode = 'local';
        Backend.setActive('local', 'Could not reach Firebase, so this tab runs in local mode.');
      }
    }
    if (mode === 'cloud') Backend.setActive('cloud');
    DataStore.init(mode === 'cloud' ? CloudBackend.adapter : LocalAdapter);
    DataStore.subscribe(onStoreChange);
    applyModeUi();

    if (mode === 'cloud') {
      CloudBackend.adapter.onError(msg => NotificationManager.showToast('info', `Not saved: ${msg}`));
      resetConnected();
      const pending = sessionStorage.getItem(PENDING_INVITE_KEY);
      if (pending) await InviteManager.lookupCode(pending);
      CloudBackend.onAuth(handleAuthState);
      return;
    }

    AuthManager.ensureHandles();
    if (sessionStorage.getItem(DEMO_AFTER_RELOAD)) {
      sessionStorage.removeItem(DEMO_AFTER_RELOAD);
      await enterDemo();
      return;
    }
    const user = AuthManager.getCurrentUser();
    if (user) showAppView();
    else showAuthView();
    if (Backend.fallbackReason) NotificationManager.showToast('info', Backend.fallbackReason);
  }

  function showBoot(text) {
    $('bootText').textContent = text;
    $('bootOverlay').classList.add('active');
  }
  function hideBoot() { $('bootOverlay').classList.remove('active'); }

  function resetConnected() {
    connected = new Promise(resolve => { resolveConnected = resolve; });
  }

  /** Cloud mode: Firebase reports who is signed in (on load, after login, sign-up and sign-out). */
  async function handleAuthState(authUser) {
    if (!authUser) {
      AuthManager.clearCloudUser();
      CloudBackend.adapter.disconnect();
      resetConnected();
      hideBoot();
      if (!authFlowActive) showAuthView();
      return;
    }
    if (!authFlowActive) showBoot('Loading your workspace…');
    await AuthManager.whenRegistered();
    if (CloudBackend.currentAuthUser()?.uid !== authUser.uid) return; // sign-up was rolled back
    await CloudBackend.adapter.connect(authUser.uid);
    await AuthManager.ensureCloudProfile(authUser);
    await DataStore.waitFor('users', authUser.uid, 4000);
    AuthManager.setCloudUser(authUser);
    hideBoot();
    resolveConnected();
    if (!authFlowActive) showAppView();
  }

  async function handleForgotPassword() {
    const out = $('loginError');
    out.classList.remove('ok');
    const r = await AuthManager.requestPasswordReset($('loginEmail').value);
    out.textContent = r.msg;
    out.classList.toggle('ok', r.ok);
  }

  /** Labels and controls that differ between local and cloud mode. */
  function applyModeUi() {
    const cloud = Backend.isCloud();
    document.body.dataset.backend = cloud ? 'cloud' : 'local';
    $('loginEmailLabel').textContent = cloud ? 'Email' : 'Email or Vertex ID';
    $('loginEmail').placeholder = cloud ? 'you@example.com' : 'you@example.com or @your.id';
    document.querySelectorAll('.keep-signed-in').forEach(el => { el.hidden = !cloud; });
    $('forgotPassword').hidden = !cloud;
    $('demoBtn').textContent = cloud ? '✨ Try the demo company (on this device)' : '✨ Explore the demo company';
    $('authFootnote').textContent = cloud
      ? 'Your account and boards are stored in the cloud. The demo runs separately in this browser only.'
      : 'The demo creates sample people on this device only. Switch between the owner, managers and employees from the sidebar.';
    const pill = $('modePill');
    pill.hidden = false;
    if (cloud) {
      pill.textContent = Backend.usesEmulator() ? '☁ Cloud · emulator' : '☁ Cloud';
      pill.className = 'mode-pill cloud';
      pill.title = 'Your data syncs through Firebase, across devices.';
    } else {
      pill.textContent = Backend.cloudAvailable() ? '💻 Local demo' : '💻 Local mode';
      pill.className = 'mode-pill local';
      pill.title = 'Data is stored only in this browser. Invites and shared boards work between accounts in this browser, not across devices.';
    }
    $('backToCloud').hidden = cloud || !Backend.cloudAvailable();
  }

  /* ═════════ INVITE LINKS ═════════ */
  /** #invite=CODE (or the older ?invite=CODE) is kept for this tab (it survives sign-in)
      and removed from the address bar. Returns whether a code was found. */
  function captureInviteFromUrl() {
    const params = new URLSearchParams(location.search);
    const fromHash = (location.hash.match(/^#invite=([^&]+)/) || [])[1];
    const code = fromHash ? decodeURIComponent(fromHash) : params.get('invite');
    if (!code) return false;
    sessionStorage.setItem(PENDING_INVITE_KEY, InviteManager.normalizeCode(code));
    params.delete('invite');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + (fromHash ? '' : location.hash));
    return true;
  }

  function pendingInvite() {
    const code = sessionStorage.getItem(PENDING_INVITE_KEY);
    return code ? { code, invite: InviteManager.findByCode(code) } : null;
  }

  function clearPendingInvite() { sessionStorage.removeItem(PENDING_INVITE_KEY); }

  /** After accepting an invite: switch workspace and open what the person was invited to. */
  function goToInviteTarget(result) {
    if (!result || !result.ok) return;
    if (result.kind === 'project' && result.project) {
      NotificationManager.showToast('member', result.already ? `You already have access to "${result.project.name}"` : `You joined the board "${result.project.name}"`);
      Router.go('board', result.project.id);
      return;
    }
    if (result.org) {
      AuthManager.setActiveOrg(result.org.id);
      NotificationManager.showToast('member', result.already ? `You are already in ${result.org.name}` : `Welcome to ${result.org.name}!`);
      if (result.projectId && ProjectManager.getById(result.projectId)) Router.go('board', result.projectId);
      else Router.go('assigned');
    }
  }

  /** Signed-in user opened an invite link: ask before joining. */
  async function handlePendingInvite() {
    const code = sessionStorage.getItem(PENDING_INVITE_KEY);
    if (!code) return;
    clearPendingInvite();
    const user = AuthManager.getCurrentUser();
    const invite = await InviteManager.lookupCode(code);
    if (!invite) {
      NotificationManager.showToast('info', `The invite ${code} is invalid, revoked or expired.`);
      return;
    }
    if (InviteManager.alreadyIn(invite, user.userId)) {
      goToInviteTarget(await InviteManager.acceptCode(code));
      return;
    }
    const d = InviteManager.describe(invite);
    ModalController.showConfirm(`Join the ${d.kind} "${d.name}"?`, `${d.text}. You are signed in as ${user.name}.`, async () => {
      const r = await InviteManager.acceptCode(code);
      if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
      goToInviteTarget(r);
    }, 'Accept & join', 'primary');
  }

  /* ═════════ AUTH ═════════ */
  let handleEdited = false;

  function bindAuth() {
    $('loginTab').addEventListener('click', () => switchAuthTab('login'));
    $('registerTab').addEventListener('click', () => switchAuthTab('register'));
    $('loginForm').addEventListener('submit', handleLogin);
    $('registerForm').addEventListener('submit', handleRegister);
    $('demoBtn').addEventListener('click', enterDemo);
    $('backToCloud').addEventListener('click', () => { Backend.useCloudInThisTab(); location.reload(); });
    document.querySelectorAll('input[name="accountType"]').forEach(r => r.addEventListener('change', syncAccountType));
    $('regInviteCode').addEventListener('input', e => {
      const el = e.target;
      const upper = el.value.toUpperCase();
      if (upper !== el.value) { const at = el.selectionStart; el.value = upper; el.setSelectionRange(at, at); }
      syncAccountType();
    });
    $('forgotPassword').addEventListener('click', handleForgotPassword);

    // Vertex ID: suggested from the name until the person edits it.
    $('regName').addEventListener('input', () => {
      if (handleEdited) return;
      const name = $('regName').value.trim();
      $('regHandle').value = name ? AuthManager.suggestHandle(name) : '';
      showRegHandleStatus();
    });
    $('regHandle').addEventListener('input', () => {
      handleEdited = !!$('regHandle').value;
      $('regHandle').value = $('regHandle').value.toLowerCase().replace(/[^a-z0-9._@]/g, '').replace(/^@+/, '');
      showRegHandleStatus();
    });
    $('regHandleStatus').addEventListener('click', e => {
      const use = e.target.closest('[data-use-handle]');
      if (use) { $('regHandle').value = use.dataset.useHandle; handleEdited = true; showRegHandleStatus(); }
    });
    $('regPassword').addEventListener('input', () => { renderStrength($('regPassword').value, $('regPwMeter'), $('regPwHint')); showConfirmStatus(); });
    $('regPassword2').addEventListener('input', showConfirmStatus);

    document.querySelectorAll('[data-toggle-pw]').forEach(btn => btn.addEventListener('click', () => {
      const input = $(btn.dataset.togglePw);
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    }));

    $('recentAccounts').addEventListener('click', e => {
      const forget = e.target.closest('[data-forget]');
      if (forget) { e.stopPropagation(); AuthManager.forgetAccount(forget.dataset.forget); renderRecentAccounts(); return; }
      const pick = e.target.closest('[data-pick-account]');
      if (pick) {
        switchAuthTab('login');
        $('loginEmail').value = '@' + pick.dataset.pickAccount;
        $('loginPassword').focus();
      }
    });
  }

  let handleCheckSeq = 0;
  const checkHandleSoon = Utils.debounce(async (v, seq) => {
    const check = await AuthManager.checkHandle(v);
    if (seq === handleCheckSeq) paintHandleStatus(check);
  }, 300);

  function paintHandleStatus(check) {
    const status = $('regHandleStatus');
    status.innerHTML = check.ok ? `✓ @${esc(check.handle)} is available`
      : `${esc(check.msg)}${check.suggestion ? ` — <button type="button" class="link-btn" data-use-handle="${esc(check.suggestion)}">use @${esc(check.suggestion)}</button>` : ''}`;
    status.className = `field-status ${check.ok ? 'ok' : 'bad'}`;
  }

  function showRegHandleStatus() {
    const status = $('regHandleStatus');
    const v = $('regHandle').value;
    const seq = ++handleCheckSeq;
    if (!v) { status.textContent = 'This is your unique name in Vertex; people use it to invite you.'; status.className = 'field-status'; return; }
    const local = AuthManager.validateHandle(v);
    if (!Backend.isCloud() || !local.ok) { paintHandleStatus(local); return; }
    status.textContent = 'Checking…';
    status.className = 'field-status';
    checkHandleSoon(v, seq);
  }

  /** Fills a strength meter (shared by sign-up and the account page). */
  function renderStrength(pw, meter, hint) {
    if (!meter) return;
    const s = AuthManager.passwordStrength(pw);
    meter.dataset.score = String(s.score);
    if (hint) hint.textContent = s.label ? `${s.label}${s.score < 3 ? ' · use 10+ characters with upper/lower case, numbers or symbols' : ''}` : `At least ${AuthManager.MIN_PASSWORD} characters.`;
  }

  function showConfirmStatus() {
    const a = $('regPassword').value;
    const b = $('regPassword2').value;
    const status = $('regConfirmStatus');
    if (!b) { status.textContent = ''; status.className = 'field-status'; return; }
    status.textContent = a === b ? '✓ Passwords match' : 'Passwords do not match';
    status.className = `field-status ${a === b ? 'ok' : 'bad'}`;
  }

  function renderRecentAccounts() {
    const wrap = $('recentAccounts');
    const accounts = AuthManager.recentAccounts();
    wrap.hidden = !accounts.length;
    wrap.innerHTML = accounts.length ? `
      <div class="recent-title">Recently used on this device</div>
      <div class="recent-list">${accounts.map(u => `
        <button type="button" class="recent-account" data-pick-account="${esc(u.handle)}" title="Sign in as ${esc(u.name)}">
          ${Utils.avatar(u.id, u.name)}
          <span class="recent-text"><strong>${esc(u.name)}</strong><small>@${esc(u.handle)}</small></span>
          <span class="recent-forget" data-forget="${esc(u.id)}" title="Remove from this list">×</span>
        </button>`).join('')}</div>` : '';
  }

  function renderInviteBanner() {
    const banner = $('authInviteBanner');
    const pending = pendingInvite();
    if (!pending) { banner.hidden = true; return; }
    banner.hidden = false;
    if (!pending.invite) {
      banner.className = 'auth-invite-banner bad';
      banner.innerHTML = `The invite <code>${esc(pending.code)}</code> is invalid, revoked or expired.`;
      return;
    }
    const d = InviteManager.describe(pending.invite);
    banner.className = 'auth-invite-banner';
    banner.innerHTML = `📨 <strong>${esc(d.inviter)}</strong> invited you to the ${d.kind} <strong>${esc(d.name)}</strong> as ${esc(d.role)}.<br><small>Create an account below, or sign in if you already have one.</small>`;
  }

  /** Pre-fills sign-up from a pending invite link. */
  function applyInviteLink() {
    const pending = pendingInvite();
    if (!pending || !pending.invite) return;
    switchAuthTab('register');
    document.querySelectorAll('input[name="accountType"]').forEach(r => { r.checked = r.value === 'join'; });
    $('regInviteCode').value = pending.code;
  }

  function switchAuthTab(tab) {
    $('loginTab').classList.toggle('active', tab === 'login');
    $('registerTab').classList.toggle('active', tab === 'register');
    $('loginForm').classList.toggle('hidden', tab !== 'login');
    $('registerForm').classList.toggle('hidden', tab !== 'register');
    $('loginError').textContent = '';
    $('regError').textContent = '';
  }

  function accountType() {
    return document.querySelector('input[name="accountType"]:checked')?.value || 'personal';
  }

  const codeLookups = new Set();

  /** The future manager's name, when it is known before signing in. */
  function reportsToName(invite) {
    const known = OrgManager.getUser(invite.managerId);
    if (known) return known.name;
    return invite.managerId === invite.createdBy ? invite.inviterName : '';
  }

  function syncAccountType() {
    const type = accountType();
    $('regOrgGroup').classList.toggle('hidden', type !== 'create');
    $('regCodeGroup').classList.toggle('hidden', type !== 'join');
    $('regOrgName').required = type === 'create';
    $('regInviteCode').required = type === 'join';
    const hint = $('regInviteHint');
    const code = $('regInviteCode').value;
    const invite = type === 'join' ? InviteManager.findByCode(code) : null;
    if (!invite) {
      const complete = /^(VX|PJ)-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code.trim().toUpperCase());
      if (type === 'join' && complete && DataStore.adapterName !== 'local' && !codeLookups.has(code)) {
        codeLookups.add(code);
        hint.textContent = 'Checking the code…';
        InviteManager.lookupCode(code).then(() => { if ($('regInviteCode').value === code) syncAccountType(); });
        return;
      }
      hint.textContent = type === 'join' && code.length >= 12 ? 'No active invite with this code.' : 'Company codes start with VX-, board codes with PJ-.';
      return;
    }
    const d = InviteManager.describe(invite);
    hint.textContent = (invite.type || 'org') === 'org'
      ? `You'll join ${d.name} as ${d.role}${reportsToName(invite) ? `, reporting to ${reportsToName(invite)}` : ''}.`
      : `You'll join the board "${d.name}" as ${d.role}.`;
  }

  async function withBusy(form, fn) {
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  }

  function handleLogin(e) {
    e.preventDefault();
    withBusy(e.target, async () => {
      authFlowActive = true;
      try {
        const result = await AuthManager.login($('loginEmail').value, $('loginPassword').value, $('loginKeep').checked);
        if (!result.ok) { $('loginError').textContent = result.msg; return; }
        if (Backend.isCloud()) await connected;
        showAppView();
      } finally {
        authFlowActive = false;
      }
    });
  }

  function handleRegister(e) {
    e.preventDefault();
    withBusy(e.target, async () => {
      if ($('regPassword').value !== $('regPassword2').value) { $('regError').textContent = 'Passwords do not match'; return; }
      const mode = accountType();
      authFlowActive = true;
      let result;
      try {
        result = await AuthManager.register({
          name: $('regName').value,
          handle: $('regHandle').value,
          email: $('regEmail').value,
          password: $('regPassword').value,
          mode,
          orgName: $('regOrgName').value,
          inviteCode: $('regInviteCode').value,
          keepSignedIn: $('regKeep').checked
        });
        if (!result.ok) { $('regError').textContent = result.msg; return; }
        if (Backend.isCloud()) await connected;
        Object.assign(result, await AuthManager.completeSignup({ mode, orgName: $('regOrgName').value, inviteCode: $('regInviteCode').value }));
      } finally {
        authFlowActive = false;
      }
      if (mode === 'join') clearPendingInvite();
      if (mode === 'join' && result.joined && !result.joined.ok) NotificationManager.showToast('info', result.joined.msg);
      // The sample board helps solo sign-ups; people joining a team start from what they were invited to.
      const starter = mode === 'personal' ? DemoSeeder.seedStarterBoard(result.user.id) : null;
      if (mode === 'create' && result.orgId) {
        const project = DemoSeeder.seedCompanyStarter(result.orgId, result.user.id);
        ProjectManager.setActive(project.id);
        Router.replace('team');
      } else if (mode === 'join' && result.joined?.ok) {
        const j = result.joined;
        if (j.kind === 'project') Router.replace('board', j.project.id);
        else if (j.projectId) Router.replace('board', j.projectId);
        else Router.replace('assigned');
      } else if (starter) {
        ProjectManager.setActive(starter.id);
        Router.replace('board', starter.id);
      } else {
        Router.replace('today');
      }
      handleEdited = false;
      showAppView();
      NotificationManager.showToast('member', `Welcome, ${result.user.name}! Your Vertex ID is @${result.user.handle}. Share it so people can invite you.`);
    });
  }

  async function enterDemo() {
    if (Backend.isCloud()) {
      Backend.useLocalInThisTab();
      sessionStorage.setItem(DEMO_AFTER_RELOAD, '1');
      location.reload();
      return;
    }
    const btn = $('demoBtn');
    btn.disabled = true;
    try {
      const owner = await DemoSeeder.ensureDemoCompany();
      const r = AuthManager.switchDemoUser(owner.id);
      if (!r.ok) { $('loginError').textContent = r.msg; return; }
      Router.replace('dashboard');
      showAppView();
      NotificationManager.showToast('info', 'Demo company loaded. Switch between people from the bottom of the sidebar, or open a second tab as someone else.');
    } finally {
      btn.disabled = false;
    }
  }

  async function handleLogout() {
    NotificationManager.stopReminderChecker();
    ModalController.closeDetailModal();
    ShareDialog.close();
    $('notifPanel').classList.remove('open');
    TaskManager.finishDeletes();
    await AuthManager.logout();
    if (!Backend.isCloud()) showAuthView(); // cloud: the sign-in listener shows the form
  }

  /* ═════════ VIEWS ═════════ */
  function showAuthView() {
    Tour.close({ restore: false });
    document.title = 'Vertex KANBAN System';
    // Signed out: the next person does not start on this one's page. A link opened before signing in stays.
    if ($('appView').classList.contains('active')) history.replaceState(null, '', location.pathname + location.search);
    $('authView').classList.add('active');
    $('appView').classList.remove('active');
    $('loginForm').reset();
    $('registerForm').reset();
    handleEdited = false;
    applyInviteLink();
    syncAccountType();
    showRegHandleStatus();
    renderStrength('', $('regPwMeter'), $('regPwHint'));
    showConfirmStatus();
    renderRecentAccounts();
    renderInviteBanner();
  }

  function showAppView() {
    Tour.close({ restore: false });
    $('authView').classList.remove('active');
    $('appView').classList.add('active');
    NotificationManager.primeSeen();
    NotificationManager.updateBadge();
    NotificationManager.startReminderChecker();
    renderView();
    handlePendingInvite();
  }

  function defaultView() {
    const active = ProjectManager.getActive();
    if (active) return { view: 'board', param: active };
    const first = ProjectManager.getVisible()[0];
    return first ? { view: 'board', param: first.id } : { view: 'today', param: null };
  }

  function renderView() {
    const user = AuthManager.getCurrentUser();
    if (!user || !$('appView').classList.contains('active')) return;
    let { view, param } = Router.parse();
    if (!view) ({ view, param } = defaultView());
    const orgId = AuthManager.getActiveOrgId();

    if ((view === 'team' || view === 'dashboard' || view === 'review') && orgId && !PermissionGuard.canSeeManagement(orgId)) {
      view = view === 'review' ? 'assigned' : 'today';
      param = null;
      Router.replace(view);
    }

    if (view === 'board') {
      let project = ProjectManager.getById(param || ProjectManager.getActive());
      // Opening a project of another company you belong to switches the workspace.
      if (project && project.scope === 'org' && project.orgId !== orgId && OrgManager.getMember(project.orgId, user.userId)) {
        AuthManager.setActiveOrg(project.orgId);
      }
      if (!project || !PermissionGuard.canViewProject(project)) project = ProjectManager.getVisible()[0] || null;
      if ((project?.id || null) !== ProjectManager.getActive()) BoardRenderer.resetFilters();
      ProjectManager.setActive(project ? project.id : null);
      if (project && param !== project.id) Router.replace('board', project.id);
      BoardRenderer.populateAssigneeFilter(project);
    }

    currentView = view;
    document.body.dataset.view = view;
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.dataset.view === view));
    $('sidebar').classList.remove('open');
    renderSidebar();
    renderTopbar();
    renderCurrent(param);
  }

  function renderCurrent(param) {
    switch (currentView) {
      case 'board': BoardRenderer.render(); break;
      case 'today': PersonalPlanner.renderToday(param); break;
      case 'week': PersonalPlanner.renderWeek(param); break;
      case 'assigned': WorkspaceViews.renderAssigned(); break;
      case 'review': WorkspaceViews.renderReview(); break;
      case 'dashboard': WorkspaceViews.renderDashboard(param); break;
      case 'team': TeamView.render(); break;
      case 'account': AccountView.render(); break;
    }
  }

  function renderTopbar() {
    const title = $('topbarTitle');
    const sub = $('topbarSub');
    if (currentView === 'board') {
      const project = ProjectManager.getById(ProjectManager.getActive());
      title.textContent = project ? project.name : 'Select a Board';
      if (!project) sub.innerHTML = '';
      else if (project.scope === 'org') {
        const role = PermissionGuard.roleIn(project.orgId);
        sub.innerHTML = `<span class="scope-badge org">Company · ${esc(OrgManager.getOrg(project.orgId)?.name || '')}</span>${role === 'employee' ? '<span class="muted">You see your own tasks</span>' : role === 'manager' ? '<span class="muted">You see your team\'s tasks</span>' : ''}`;
      } else if (project.scope === 'shared') {
        const role = ProjectManager.roleOf(project);
        sub.innerHTML = `<span class="scope-badge shared">Shared · ${ProjectManager.membersOf(project).length} people</span><span class="muted">${role === 'owner' ? 'You own this board' : `You are ${esc((ProjectManager.MEMBER_ROLES[role] || '').toLowerCase())}`}</span>`;
      } else sub.innerHTML = '<span class="scope-badge personal">Personal · 🔒 Private</span>';
      renderShareButton(project);
    } else {
      title.textContent = VIEW_TITLES[currentView] || '';
      const org = OrgManager.getOrg(AuthManager.getActiveOrgId());
      const profile = AuthManager.getProfile();
      sub.innerHTML = ['today', 'week'].includes(currentView)
        ? '<span class="scope-badge personal">🔒 Only you</span>'
        : currentView === 'account' ? (profile?.handle ? `<span class="scope-badge personal">@${esc(profile.handle)}</span>` : '')
          : org ? `<span class="scope-badge org">${esc(org.name)}</span>` : '';
    }
  }

  /** Share button with the faces of the people who can see the board. */
  function renderShareButton(project) {
    const btn = $('shareBtn');
    if (!project) { btn.hidden = true; return; }
    btn.hidden = false;
    const people = project.scope === 'org' ? [] : ProjectManager.membersOf(project).map(m => m.userId);
    const faces = people.length > 1 ? `<span class="assignee-stack">${people.slice(0, 3).map(id => Utils.avatar(id, OrgManager.userName(id))).join('')}</span>` : '';
    const label = project.scope === 'org' ? 'Invite' : 'Share';
    btn.innerHTML = `${faces}<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>${label}`;
  }

  /* ═════════ LIVE REFRESH ═════════ */
  /**
   * True while the user is typing in the current view or task detail, so a live
   * re-render does not wipe their text. Selects and buttons are not "typing":
   * their change is already applied, and the screen should show its effect now.
   */
  function isEditing() {
    const a = document.activeElement;
    if (!a || !a.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea')) return false;
    return !!a.closest('.view.active, #taskDetailModal');
  }

  function onStoreChange(collections, source) {
    const user = AuthManager.getCurrentUser();
    if (!user || !$('appView').classList.contains('active')) return;

    // Local mode: the account was deleted in another tab. (Cloud sign-out is reported by Firebase.)
    if (!Backend.isCloud() && !DataStore.get('users', user.userId)) { handleLogout(); return; }
    if (user.activeOrgId && !OrgManager.getMember(user.activeOrgId, user.userId)) {
      const name = OrgManager.getOrg(user.activeOrgId)?.name || 'the company';
      const next = OrgManager.membershipsOf(user.userId)[0];
      AuthManager.setActiveOrg(next ? next.org.id : null);
      NotificationManager.showToast('member', `You no longer have access to ${name}.`);
      Router.go('today');
      return;
    }

    NotificationManager.onStoreChange(collections, source);
    if (collections.size === 1 && collections.has('notifications')) { renderSidebar(); return; }
    // Lost access to the board on screen (removed, left, deleted): move on.
    if (currentView === 'board' && Router.parse().param && !ProjectManager.getActive()) {
      NotificationManager.showToast('member', 'You no longer have access to that board.');
      Router.go('today');
      return;
    }
    ShareDialog.refresh();
    if (isEditing()) { pendingRender = true; return; }
    refresh();
  }

  function refresh() {
    pendingRender = false;
    renderSidebar();
    renderTopbar();
    const view = document.querySelector('.view.active');
    withFocusPreserved(view, () => renderCurrent());
    ModalController.refreshDetail();
  }

  /** Re-renders without losing the caret or scroll position of the element being used. */
  function withFocusPreserved(container, fn) {
    const active = document.activeElement;
    const key = container && active && container.contains(active) ? active.dataset.focusKey : null;
    let selection = null;
    try { if (key && typeof active.selectionStart === 'number') selection = [active.selectionStart, active.selectionEnd]; } catch { /* not a text field */ }
    const scrollTop = container ? container.scrollTop : 0;
    fn();
    if (container) container.scrollTop = scrollTop;
    if (key) {
      const el = container.querySelector(`[data-focus-key="${key}"]`);
      if (el) {
        el.focus({ preventScroll: true });
        if (selection && el.setSelectionRange) { try { el.setSelectionRange(selection[0], selection[1]); } catch { /* ignore */ } }
      }
    }
  }

  /* ═════════ SHELL (sidebar, topbar, menus) ═════════ */
  function bindShell() {
    $('logoutBtn').addEventListener('click', handleLogout);
    $('searchInput').addEventListener('input', e => BoardRenderer.setSearch(e.target.value));
    $('filterPriority').addEventListener('change', e => BoardRenderer.setPriorityFilter(e.target.value));
    $('filterAssignee').addEventListener('change', e => BoardRenderer.setAssigneeFilter(e.target.value));
    $('filterDue').addEventListener('change', e => BoardRenderer.setDueFilter(e.target.value));
    $('filterSort').addEventListener('change', e => BoardRenderer.setSort(e.target.value));
    $('filterClear').addEventListener('click', () => BoardRenderer.clearFilters());
    $('filterBtn').addEventListener('click', () => showFilters($('filterPop').hidden));
    document.addEventListener('click', e => { if (!e.target.closest('#filterWrap')) showFilters(false); });
    $('filterWrap').addEventListener('keydown', e => {
      if (e.key !== 'Escape' || $('filterPop').hidden) return;
      e.stopPropagation();
      showFilters(false);
      $('filterBtn').focus();
    });
    $('themeBtn').addEventListener('click', () => { Theme.toggle(); if (currentView === 'account') renderView(); });
    document.querySelectorAll('[data-density]').forEach(btn => btn.addEventListener('click', () => BoardRenderer.setDensity(btn.dataset.density)));

    $('notifBtn').addEventListener('click', toggleNotifPanel);
    $('notifCloseBtn').addEventListener('click', () => $('notifPanel').classList.remove('open'));
    $('clearNotifs').addEventListener('click', () => NotificationManager.clearAll());
    $('menuToggle').addEventListener('click', toggleSidebar);
    $('guideToggle').addEventListener('click', () => $('sidebarGuide').classList.toggle('open'));
    $('orgSwitcher').addEventListener('click', e => { e.stopPropagation(); showOrgMenu(); });
    $('shareBtn').addEventListener('click', () => { const pid = ProjectManager.getActive(); if (pid) ShareDialog.open(pid); });
    $('accountLink').addEventListener('click', () => Router.go('account'));
    $('demoSwitch').addEventListener('change', e => {
      const r = AuthManager.switchDemoUser(e.target.value);
      if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
      ModalController.closeDetailModal();
      showAppView();
      NotificationManager.showToast('info', `You are now ${r.user.name}`);
    });

    $('sidebarNav').addEventListener('click', e => {
      const add = e.target.closest('[data-new-project]');
      if (add) { ModalController.openProjectModal(add.dataset.newProject); return; }
      const orgBtn = e.target.closest('[data-org-action]');
      if (orgBtn) { orgAction(orgBtn.dataset.orgAction); return; }
      const share = e.target.closest('[data-share-project]');
      if (share) { e.preventDefault(); e.stopPropagation(); ShareDialog.open(share.dataset.shareProject); return; }
      const nav = e.target.closest('[data-nav]');
      if (nav) { e.preventDefault(); Router.go(nav.dataset.nav, nav.dataset.param || null); }
    });
    $('sidebarNav').addEventListener('contextmenu', e => {
      const item = e.target.closest('[data-project-id]');
      if (!item) return;
      e.preventDefault();
      confirmDeleteProject(item.dataset.projectId);
    });

    document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !isEditing()) refresh(); }, 0));
    document.body.classList.toggle('sidebar-collapsed', localStorage.getItem(SIDEBAR_KEY) === 'collapsed');
  }

  function showFilters(open) {
    $('filterPop').hidden = !open;
    $('filterBtn').setAttribute('aria-expanded', String(open));
  }

  /** Phones slide the sidebar over the page; wider windows fold it away and remember that. */
  function toggleSidebar() {
    if (window.innerWidth <= 768) { $('sidebar').classList.toggle('open'); return; }
    const collapsed = document.body.classList.toggle('sidebar-collapsed');
    localStorage.setItem(SIDEBAR_KEY, collapsed ? 'collapsed' : 'open');
  }

  function navItem(view, icon, label, { param = null, count = 0, countCls = '' } = {}) {
    const route = Router.parse();
    const active = route.view === view && (view !== 'board' || route.param === param);
    return `<a class="nav-item${active ? ' active' : ''}" href="${Router.href(view, param)}" data-nav="${view}"${param ? ` data-param="${esc(param)}"` : ''}>
      <span class="nav-icon">${icon}</span><span class="nav-label">${esc(label)}</span>${count ? `<span class="nav-count ${countCls}">${count}</span>` : ''}</a>`;
  }

  function projectItem(p) {
    const route = Router.parse();
    const active = route.view === 'board' && route.param === p.id;
    const count = TaskManager.getByProject(p.id).filter(t => t.status !== 'done').length;
    return `<a class="project-item${active ? ' active' : ''}" href="${Router.href('board', p.id)}" data-nav="board" data-param="${esc(p.id)}" data-project-id="${esc(p.id)}" title="${PermissionGuard.canDeleteProject(p) ? 'Right-click to delete' : ''}">
      <span class="project-dot" style="background:${Utils.safeColor(p.color)}"></span><span class="project-item-name">${esc(p.name)}</span><span class="project-item-count">${count}</span></a>`;
  }

  function renderSidebar() {
    const user = AuthManager.getCurrentUser();
    if (!user) return;
    const orgId = user.activeOrgId;
    const org = OrgManager.getOrg(orgId);
    const role = PermissionGuard.roleIn(orgId);
    const lead = PermissionGuard.isLead(orgId);

    // Workspace switcher
    $('orgSwitcherName').textContent = org ? org.name : 'Personal workspace';
    $('orgSwitcherRole').textContent = org ? OrgManager.ROLE_LABELS[role] : 'No company';
    $('orgSwitcherIcon').textContent = org ? Utils.initials(org.name) : '🔒';

    const personal = ProjectManager.getPersonal(user.userId);
    const shared = ProjectManager.getShared(user.userId);
    const invitations = InviteManager.pendingFor(user.userId).length;
    const orgProjects = org ? ProjectManager.getOrgProjects(orgId) : [];
    const assignedOpen = org ? TaskManager.getAssignedTo(user.userId, orgId).filter(t => t.status !== 'done').length : 0;
    const toReview = org ? TaskManager.getAwaitingMyReview(orgId).length : 0;
    const today = PersonalPlanner.getPlan(Utils.dayStr());
    const todayOpen = today.blocks.filter(b => !b.done).length;

    $('sidebarNav').innerHTML = `
      ${invitations ? `<a class="invite-banner" href="${Router.href('account')}" data-nav="account">📨 ${invitations} invitation${invitations === 1 ? '' : 's'} waiting <span>Review →</span></a>` : ''}
      <div class="sidebar-section">
        <div class="sidebar-section-title">My space <span class="private-tag">🔒 Private</span></div>
        ${navItem('today', '☀', 'Today', { count: todayOpen })}
        ${navItem('week', '🗓', 'This week')}
        <div class="nav-subtitle"><span>Personal boards</span><button class="mini-add" data-new-project="personal" title="New personal board">+</button></div>
        ${personal.map(projectItem).join('') || '<div class="nav-empty">No personal boards yet</div>'}
      </div>
      <div class="sidebar-section">
        <div class="sidebar-section-title">Shared boards</div>
        <div class="nav-subtitle"><span>With people you invited</span><button class="mini-add" data-new-project="shared" title="New shared board">+</button></div>
        ${shared.map(projectItem).join('') || '<div class="nav-empty">Invite anyone by Vertex ID or link, no company needed.</div>'}
      </div>
      <div class="sidebar-section">
        <div class="sidebar-section-title">Company</div>
        ${org ? `
          ${navItem('assigned', '📌', 'Assigned to me', { count: assignedOpen })}
          ${lead ? navItem('review', '✅', 'Needs review', { count: toReview, countCls: toReview ? 'alert' : '' }) : ''}
          <div class="nav-subtitle"><span>Projects</span>${PermissionGuard.canCreateProject('org', orgId) ? '<button class="mini-add" data-new-project="org" title="New company project">+</button>' : ''}</div>
          ${orgProjects.map(projectItem).join('') || '<div class="nav-empty">No company projects yet</div>'}`
        : `<div class="nav-empty">Work with a team: assign tasks, approve work, see workload.</div>
          <div class="sidebar-cta"><button class="btn btn-primary btn-sm" data-org-action="create">Create company</button><button class="btn btn-ghost btn-sm" data-org-action="join">Join with code</button></div>`}
      </div>
      ${lead ? `
      <div class="sidebar-section">
        <div class="sidebar-section-title">Management</div>
        ${navItem('team', '👥', 'Team & hierarchy')}
        ${navItem('dashboard', '📊', 'Workload')}
      </div>` : ''}`;

    // Footer
    const profile = AuthManager.getProfile();
    $('userName').textContent = user.name;
    document.title = user.name ? `Vertex KANBAN System - ${user.name}` : 'Vertex KANBAN System';
    $('userEmail').textContent = profile?.handle ? '@' + profile.handle : user.email;
    $('accountLink').classList.toggle('active', currentView === 'account');
    $('userAvatar').textContent = Utils.initials(user.name);
    $('userAvatar').style.background = Utils.colorFor(user.userId);
    Utils.paintAvatar($('userAvatar'), Utils.photoOf(user.userId));
    $('userRole').textContent = org ? OrgManager.ROLE_LABELS[role] : 'Personal';
    $('userRole').className = `role-badge role-${org ? role : 'personal'}`;

    const demoWrap = $('demoSwitchWrap');
    if (user.isDemo) {
      const demoOrg = DataStore.find('orgs', o => o.isDemo)[0];
      const people = demoOrg ? OrgManager.getMembers(demoOrg.id) : [];
      $('demoSwitch').innerHTML = people.map(m => `<option value="${esc(m.userId)}" ${m.userId === user.userId ? 'selected' : ''}>${esc(OrgManager.userName(m.userId))} · ${esc(OrgManager.ROLE_LABELS[m.role])}</option>`).join('');
      demoWrap.hidden = false;
    } else {
      demoWrap.hidden = true;
    }
  }

  /* ── Workspace menu ── */
  function showOrgMenu() {
    closeMenus();
    const user = AuthManager.getCurrentUser();
    const memberships = OrgManager.membershipsOf(user.userId);
    const active = user.activeOrgId;
    const menu = document.createElement('div');
    menu.className = 'popover-menu';
    menu.innerHTML = `
      <div class="menu-label">Workspaces</div>
      <button data-switch-org="">🔒 Personal only ${!active ? '<span class="check">✓</span>' : ''}</button>
      ${memberships.map(({ org, member }) => `<button data-switch-org="${esc(org.id)}"><span class="org-mini" style="background:${Utils.colorFor(org.id)}">${esc(Utils.initials(org.name))}</span>${esc(org.name)} <small>${esc(OrgManager.ROLE_LABELS[member.role])}</small>${org.id === active ? '<span class="check">✓</span>' : ''}</button>`).join('')}
      <div class="menu-sep"></div>
      <button data-org-action="create">＋ Create a company</button>
      <button data-org-action="join">🔑 Join with invite code</button>
      ${active && PermissionGuard.roleIn(active) !== 'owner' ? '<button class="danger" data-org-action="leave">Leave this company</button>' : ''}`;
    const rect = $('orgSwitcher').getBoundingClientRect();
    menu.style.top = `${rect.bottom + 6}px`;
    menu.style.left = `${rect.left}px`;
    menu.style.width = `${Math.max(rect.width, 240)}px`;
    document.body.appendChild(menu);
    menu.addEventListener('click', e => {
      const sw = e.target.closest('[data-switch-org]');
      const act = e.target.closest('[data-org-action]');
      if (sw) { switchOrg(sw.dataset.switchOrg || null); closeMenus(); }
      if (act) { closeMenus(); orgAction(act.dataset.orgAction); }
    });
    setTimeout(() => document.addEventListener('click', closeMenus, { once: true }), 0);
  }

  function closeMenus() { document.querySelectorAll('.popover-menu, .context-menu').forEach(m => m.remove()); }

  function switchOrg(orgId) {
    AuthManager.setActiveOrg(orgId);
    const { view } = Router.parse();
    if (view === 'board') {
      const project = ProjectManager.getById(ProjectManager.getActive());
      if (project && project.scope === 'org' && project.orgId !== orgId) {
        const next = ProjectManager.getOrgProjects(orgId)[0] || ProjectManager.getPersonal()[0];
        Router.go(next ? 'board' : 'today', next ? next.id : null);
        return;
      }
    }
    if (!orgId && ['assigned', 'review', 'team', 'dashboard'].includes(view)) { Router.go('today'); return; }
    renderView();
  }

  async function orgAction(action, targetOrgId = null) {
    const user = AuthManager.getCurrentUser();
    if (action === 'create') {
      const name = await ModalController.prompt({ title: 'Create a company', message: 'You become its owner. Invite people from Team & hierarchy afterwards.', placeholder: 'Company name', okLabel: 'Create', required: true, multiline: false });
      if (name === null) return;
      const org = OrgManager.createOrg(name, user.userId);
      DemoSeeder.seedCompanyStarter(org.id, user.userId);
      AuthManager.setActiveOrg(org.id);
      NotificationManager.showToast('member', `${org.name} created. You are the owner.`);
      Router.go('team');
    }
    if (action === 'join') {
      const code = await ModalController.prompt({ title: 'Join with an invite code', message: 'Company codes start with VX-, board codes with PJ-. You can also paste the whole invite link.', placeholder: 'VX-XXXX-XXXX or PJ-XXXX-XXXX', okLabel: 'Join', required: true, multiline: false });
      if (code === null) return;
      const r = await InviteManager.acceptCode(code);
      if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
      goToInviteTarget(r);
    }
    if (action === 'leave') {
      const orgId = targetOrgId || user.activeOrgId;
      const org = OrgManager.getOrg(orgId);
      ModalController.showConfirm('Leave company', `Leave ${org?.name}? Your open tasks there go back to your manager. Your personal boards and plans stay with you.`, () => {
        const r = OrgManager.leaveOrg(orgId);
        if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
        if (orgId === AuthManager.getActiveOrgId()) {
          const next = OrgManager.membershipsOf(user.userId)[0];
          AuthManager.setActiveOrg(next ? next.org.id : null);
          Router.go('today');
        } else renderView();
      }, 'Leave');
    }
  }

  function confirmDeleteProject(projectId) {
    const project = ProjectManager.getById(projectId);
    if (!PermissionGuard.canDeleteProject(project)) {
      NotificationManager.showToast('info', 'Only the owner, or the manager who created it, can delete this project.');
      return;
    }
    ModalController.showConfirm('Delete Project', `Delete "${project.name}"? All of its tasks will be removed.`, () => {
      const r = ProjectManager.deleteProject(projectId);
      if (!r.ok) { NotificationManager.showToast('info', r.msg); return; }
      if (Router.parse().param === projectId) Router.go('today');
    });
  }

  /* ── Card context menu (rendered on body so cards never clip it) ── */
  function showCardMenu(e, taskId) {
    e.stopPropagation();
    closeMenus();
    const task = TaskManager.getById(taskId);
    if (!task) return;
    const planned = PersonalPlanner.isPlanned(taskId);
    const canPlan = task.status !== 'done' && (task.scope === 'personal' || PermissionGuard.isAssignee(task)) && !planned;
    const canDel = PermissionGuard.canDelegate(task);
    const menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.innerHTML = `
      <button data-menu="view">👁️ View details</button>
      ${PermissionGuard.canEditTask(task) ? '<button data-menu="edit">✏️ Edit</button>' : ''}
      ${canDel ? `<button data-menu="delegate">↳ ${task.scope === 'org' ? 'Delegate a piece' : 'Split sub-task'}</button>` : ''}
      ${PermissionGuard.canCreateTaskIn(ProjectManager.getById(task.projectId)) ? '<button data-menu="duplicate">⧉ Duplicate</button>' : ''}
      ${canPlan ? '<button data-menu="plan">☀ Add to today</button>' : ''}
      ${planned ? '<button data-menu="unplan">☀ Remove from my plan</button>' : ''}
      ${PermissionGuard.canDeleteTask(task) ? '<button class="danger" data-menu="delete">🗑️ Delete</button>' : ''}`;
    document.body.appendChild(menu);
    const rect = (e.target.closest('button') || e.target).getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.top = `${Math.min(rect.bottom + 4, window.innerHeight - menu.offsetHeight - 8)}px`;
    menu.style.left = `${Math.max(8, rect.right - width)}px`;
    menu.addEventListener('click', ev => {
      const btn = ev.target.closest('[data-menu]');
      if (!btn) return;
      closeMenus();
      if (btn.dataset.menu === 'view') ModalController.openDetailModal(taskId);
      if (btn.dataset.menu === 'edit') ModalController.openTaskModal(null, taskId);
      if (btn.dataset.menu === 'delegate') ModalController.openTaskModal('todo', null, { parentTaskId: taskId });
      if (btn.dataset.menu === 'duplicate') { const r = TaskManager.duplicate(taskId); if (!r.ok) NotificationManager.showToast('info', r.msg); }
      if (btn.dataset.menu === 'plan') { const r = PersonalPlanner.addTaskToDay(taskId); if (!r.ok) NotificationManager.showToast('info', r.msg); }
      if (btn.dataset.menu === 'unplan') { const r = PersonalPlanner.removeTaskFromPlan(taskId); if (!r.ok) NotificationManager.showToast('info', r.msg); }
      if (btn.dataset.menu === 'delete') {
        ModalController.showConfirm('Delete Task', ModalController.deleteQuestion(task), () => {
          const r = TaskManager.deleteTask(taskId);
          if (!r.ok) NotificationManager.showToast('info', r.msg);
        });
      }
    });
    setTimeout(() => document.addEventListener('click', closeMenus, { once: true }), 0);
  }

  /** Opens a task from anywhere (notification, toast): switches workspace and board as needed. */
  function openTask(taskId) {
    const task = TaskManager.getById(taskId);
    if (!task || !PermissionGuard.canViewTask(task)) {
      NotificationManager.showToast('info', 'This task is no longer available.');
      return;
    }
    Tour.close({ restore: false }); // the desktop widget opens tasks too, and on this board the address stays the same
    if (task.scope === 'org' && task.orgId !== AuthManager.getActiveOrgId()) AuthManager.setActiveOrg(task.orgId);
    Router.go('board', task.projectId);
    ModalController.openDetailModal(taskId);
  }

  function toggleNotifPanel() {
    const panel = $('notifPanel');
    panel.classList.toggle('open');
    if (panel.classList.contains('open')) {
      NotificationManager.renderPanel();
      NotificationManager.markAllRead();
    }
  }

  return { init, renderView, renderSidebar, toggleSidebar, showCardMenu, openTask, orgAction, withFocusPreserved, goToInviteTarget, renderStrength };
})();

/* ── Bootstrap ── */
document.addEventListener('DOMContentLoaded', App.init);
