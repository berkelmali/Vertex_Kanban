/* ═══════════════════════════════════════════
   AUTH MANAGER — Accounts, Vertex ID, Sessions, Active Organization
   Vertex KANBAN System

   Every account has a Vertex ID: a unique @username inside the
   Vertex system (e.g. @berk.elmali). People sign in with it or
   their email, and teammates use it to invite them to companies
   and boards. Internally records still reference the immutable
   user id, so a Vertex ID can be changed later without breaking
   anything.

   Sessions are kept per browser tab (sessionStorage) so two tabs
   can be signed in as two different people. The last session is
   mirrored to localStorage so a new tab opens where you left off.
   ═══════════════════════════════════════════ */

const AuthManager = (() => {
  const TAB_KEY = 'vertex_tab_session';
  const LAST_KEY = 'vertex_session';
  const RECENT_KEY = 'vertex_recent_accounts';
  const MIN_PASSWORD = 6;
  const HANDLE_RE = /^[a-z][a-z0-9._]{2,19}$/;
  const RESERVED = ['admin', 'administrator', 'vertex', 'support', 'system', 'root', 'owner', 'help', 'api', 'me', 'null', 'undefined'];
  let current = null;

  const fail = msg => ({ ok: false, msg });

  /* ── Password hashing ── */
  function legacyHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
      hash |= 0;
    }
    return hash.toString(36);
  }

  function canUseSubtle() {
    return !!(window.crypto && crypto.subtle && window.TextEncoder);
  }

  async function hashPassword(password, salt) {
    if (canUseSubtle()) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
      return { algo: 'sha256', hash: [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('') };
    }
    return { algo: 'legacy', hash: legacyHash(salt + password) };
  }

  async function verifyPassword(user, password) {
    if (user.hashAlgo === 'sha256') {
      if (!canUseSubtle()) return false;
      const { hash } = await hashPassword(password, user.salt || '');
      return hash === user.passwordHash;
    }
    return legacyHash((user.salt || '') + password) === user.passwordHash;
  }

  async function createPasswordFields(password) {
    const salt = Utils.uid().replace(/-/g, '').slice(0, 16);
    const { algo, hash } = await hashPassword(password, salt);
    return { salt, hashAlgo: algo, passwordHash: hash };
  }

  /** 0 (empty) … 4 (strong), with a label for the strength meter. */
  function passwordStrength(pw) {
    if (!pw) return { score: 0, label: '' };
    if (pw.length < MIN_PASSWORD) return { score: 1, label: 'Too short' };
    let s = 1;
    if (pw.length >= 10) s++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
    if (/\d/.test(pw)) s += 0.5;
    if (/[^A-Za-z0-9]/.test(pw)) s += 0.5;
    s = Math.min(4, Math.floor(s));
    return { score: s, label: ['', 'Weak', 'Fair', 'Good', 'Strong'][s] };
  }

  /* ── Vertex ID (@username) ── */
  function normalizeHandle(h) {
    return String(h || '').trim().toLowerCase().replace(/^@+/, '').replace(/\s+/g, '');
  }

  function findByHandle(h) {
    const v = normalizeHandle(h);
    return v ? DataStore.find('users', u => u.handle === v)[0] || null : null;
  }

  function isWellFormed(v) {
    return HANDLE_RE.test(v) && !/[._]$/.test(v) && !/[._]{2}/.test(v) && !RESERVED.includes(v);
  }

  /** A free Vertex ID based on `base`, adding 2, 3, … when needed. */
  function uniqueHandle(base, exceptUserId = null) {
    let b = Utils.slugify(base).replace(/[^a-z0-9.]/g, '');
    if (!/^[a-z]/.test(b)) b = 'user' + b;
    b = b.slice(0, 18).replace(/[._]+$/, '');
    if (b.length < 3) b = (b + 'user').slice(0, 8);
    const free = c => { const owner = findByHandle(c); return isWellFormed(c) && (!owner || owner.id === exceptUserId); };
    if (free(b)) return b;
    for (let n = 2; n < 10000; n++) {
      const c = `${b.slice(0, 20 - String(n).length)}${n}`;
      if (free(c)) return c;
    }
    return 'user' + Date.now().toString(36).slice(-8);
  }

  function suggestHandle(name) { return uniqueHandle(name || 'user'); }

  function validateHandle(h, exceptUserId = null) {
    const v = normalizeHandle(h);
    if (!v) return { ok: false, msg: 'Choose a Vertex ID' };
    if (!HANDLE_RE.test(v) || /[._]$/.test(v) || /[._]{2}/.test(v)) {
      return { ok: false, msg: '3–20 characters: letters, numbers, dot or underscore; must start with a letter' };
    }
    if (RESERVED.includes(v)) return { ok: false, msg: 'This Vertex ID is reserved', suggestion: uniqueHandle(v + '1', exceptUserId) };
    const owner = findByHandle(v);
    if (owner && owner.id !== exceptUserId) return { ok: false, taken: true, msg: `@${v} is already taken`, suggestion: uniqueHandle(v, exceptUserId) };
    return { ok: true, handle: v };
  }

  /** Gives older accounts (created before Vertex IDs existed) one automatically. */
  function ensureHandles() {
    DataStore.all('users').filter(u => !u.handle).forEach(u => {
      DataStore.update('users', u.id, { handle: uniqueHandle(u.name || (u.email || '').split('@')[0], u.id) });
    });
  }

  function findByLogin(identifier) {
    const v = String(identifier || '').trim().toLowerCase();
    if (!v) return null;
    if (v.includes('@') && !v.startsWith('@')) return DataStore.find('users', u => u.email === v)[0] || null;
    return findByHandle(v);
  }

  /* ── Recent accounts on this device ── */
  function readRecent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
  }

  function rememberAccount(userId) {
    localStorage.setItem(RECENT_KEY, JSON.stringify([userId, ...readRecent().filter(id => id !== userId)].slice(0, 5)));
  }

  function forgetAccount(userId) {
    localStorage.setItem(RECENT_KEY, JSON.stringify(readRecent().filter(id => id !== userId)));
  }

  function recentAccounts() {
    if (Backend.isCloud()) return [];
    return readRecent().map(id => DataStore.get('users', id)).filter(Boolean);
  }

  /* ── Session ── */
  function pickDefaultOrg(user) {
    const memberships = DataStore.find('members', m => m.userId === user.id);
    if (user.lastOrgId && memberships.some(m => m.orgId === user.lastOrgId)) return user.lastOrgId;
    return memberships[0] ? memberships[0].orgId : null;
  }

  function lastOrgKey(userId) { return `vertex_last_org:${userId}`; }

  /** Local mode mirrors the session for new tabs; cloud sessions belong to Firebase Auth. */
  function writeSession(session) {
    const raw = JSON.stringify(session);
    sessionStorage.setItem(TAB_KEY, raw);
    if (!Backend.isCloud()) localStorage.setItem(LAST_KEY, raw);
  }

  function setSession(user, activeOrgId) {
    const email = Backend.isCloud()
      ? (current && current.userId === user.id ? current.email : (CloudBackend.currentAuthUser()?.email || ''))
      : user.email;
    current = {
      userId: user.id,
      name: user.name,
      email,
      activeOrgId: activeOrgId || null,
      isDemo: !!user.isDemo
    };
    writeSession(current);
    if (Backend.isCloud()) {
      // Cloud profiles are readable by other users: the last company stays on this device.
      if (current.activeOrgId) localStorage.setItem(lastOrgKey(user.id), current.activeOrgId);
      else localStorage.removeItem(lastOrgKey(user.id));
    } else if ((user.lastOrgId || null) !== current.activeOrgId) {
      DataStore.update('users', user.id, { lastOrgId: current.activeOrgId });
    }
    return current;
  }

  function getCurrentUser() {
    if (current) return current;
    if (Backend.isCloud()) return null;
    const raw = sessionStorage.getItem(TAB_KEY) || localStorage.getItem(LAST_KEY);
    if (!raw) return null;
    try {
      const saved = JSON.parse(raw);
      const user = DataStore.get('users', saved.userId);
      if (!user) return null;
      let orgId = saved.activeOrgId !== undefined ? saved.activeOrgId : pickDefaultOrg(user);
      if (orgId && !DataStore.find('members', m => m.orgId === orgId && m.userId === user.id).length) orgId = pickDefaultOrg(user);
      current = { userId: user.id, name: user.name, email: user.email, activeOrgId: orgId || null, isDemo: !!user.isDemo };
      sessionStorage.setItem(TAB_KEY, JSON.stringify(current));
      return current;
    } catch {
      return null;
    }
  }

  /** Full account record of the signed-in user (name, Vertex ID, colour, …). */
  function getProfile() {
    const u = getCurrentUser();
    return u ? DataStore.get('users', u.userId) : null;
  }

  function getActiveOrgId() {
    const u = getCurrentUser();
    return u ? u.activeOrgId : null;
  }

  function setActiveOrg(orgId) {
    const u = getCurrentUser();
    if (!u) return;
    const user = DataStore.get('users', u.userId);
    if (user) setSession(user, orgId);
  }

  /* ── Cloud session (Firebase Auth) ── */
  let registering = null;

  /** Resolves when a sign-up that is still writing its profile has finished. */
  function whenRegistered() { return registering || Promise.resolve(); }

  /** Called once the signed-in user's data is loaded: restores the tab's company. */
  function setCloudUser(authUser) {
    const profile = DataStore.get('users', authUser.uid) || { id: authUser.uid, name: authUser.email };
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(TAB_KEY) || 'null'); } catch { saved = null; }
    let orgId = saved && saved.userId === authUser.uid ? saved.activeOrgId : (localStorage.getItem(lastOrgKey(authUser.uid)) || profile.lastOrgId || null);
    const isMember = id => DataStore.find('members', m => m.orgId === id && m.userId === authUser.uid).length > 0;
    if (orgId && !isMember(orgId)) orgId = pickDefaultOrg(profile);
    if (orgId === undefined) orgId = pickDefaultOrg(profile);
    current = { userId: authUser.uid, name: profile.name, email: authUser.email || '', activeOrgId: orgId || null, isDemo: false };
    sessionStorage.setItem(TAB_KEY, JSON.stringify(current));
    return current;
  }

  function clearCloudUser() {
    current = null;
    sessionStorage.removeItem(TAB_KEY);
  }

  /** Accounts that exist in Firebase Auth without a profile (interrupted sign-up) get one. */
  async function ensureCloudProfile(authUser) {
    if (DataStore.get('users', authUser.uid)) return;
    const base = (authUser.email || 'user').split('@')[0];
    let handle = uniqueHandle(base, authUser.uid);
    for (let n = 2; n < 50; n++) {
      try { await CloudBackend.claimHandle(handle, authUser.uid); break; } catch { handle = `${uniqueHandle(base).slice(0, 17)}${n}`; }
    }
    await CloudBackend.writeProfile({ id: authUser.uid, name: base, handle, avatarColor: null, createdAt: new Date().toISOString() });
  }

  /**
   * Live availability of a Vertex ID (the sign-up form). Local mode answers from this
   * browser; cloud mode asks Firestore, because before signing in nothing else is loaded.
   */
  async function checkHandle(h, exceptUserId = null) {
    const local = validateHandle(h, exceptUserId);
    if (!Backend.isCloud() || !local.ok) return local;
    try {
      const owner = await CloudBackend.handleOwner(local.handle);
      if (!owner || owner === exceptUserId) return local;
      for (let n = 2; n < 30; n++) {
        const candidate = `${local.handle.slice(0, 20 - String(n).length)}${n}`;
        if (!(await CloudBackend.handleOwner(candidate))) {
          return { ok: false, taken: true, msg: `@${local.handle} is already taken`, suggestion: candidate };
        }
      }
      return { ok: false, taken: true, msg: `@${local.handle} is already taken` };
    } catch {
      return local; // offline: the server decides when the account is created
    }
  }

  /* ── Account flows ── */
  function validateSignupFields({ name, email, password, mode, orgName }) {
    if (!name || !email || !password) return 'All fields are required';
    if (name.length > 60) return 'Name is too long';
    if (!/^\S+@\S+\.\S+$/.test(email)) return 'Enter a valid email address';
    if (password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`;
    if (mode === 'create' && !orgName.trim()) return 'Company name is required';
    return null;
  }

  /**
   * Creates the account and signs it in. Company creation or joining from an invite
   * happens afterwards in completeSignup(), once the account's data is connected.
   * mode: 'personal' | 'create' (new company, you are the owner) | 'join' (invite code)
   */
  async function register({ name, handle, email, password, mode = 'personal', orgName = '', inviteCode = '', keepSignedIn = true }) {
    name = (name || '').trim();
    email = (email || '').trim().toLowerCase();
    const problem = validateSignupFields({ name, email, password, mode, orgName });
    if (problem) return fail(problem);
    if (mode === 'join') {
      await DataStore.fetch('invites', String(inviteCode || '').trim().toUpperCase());
      if (!InviteManager.findByCode(inviteCode)) return fail('This invite code is invalid or has expired');
    }
    return Backend.isCloud()
      ? registerCloud({ name, handle, email, password, keepSignedIn })
      : registerLocal({ name, handle, email, password });
  }

  async function registerLocal({ name, handle, email, password }) {
    if (DataStore.find('users', u => u.email === email).length) return fail('This email is already registered');
    const idCheck = validateHandle(handle || suggestHandle(name));
    if (!idCheck.ok) return fail(idCheck.msg);
    const user = DataStore.insert('users', {
      name,
      handle: idCheck.handle,
      email,
      ...(await createPasswordFields(password)),
      avatarColor: null,
      lastOrgId: null,
      createdAt: new Date().toISOString()
    });
    setSession(user, null);
    rememberAccount(user.id);
    return { ok: true, user };
  }

  async function registerCloud({ name, handle, email, password, keepSignedIn }) {
    const idCheck = await checkHandle(handle || suggestHandle(name));
    if (!idCheck.ok) return fail(idCheck.suggestion ? `${idCheck.msg}. Try @${idCheck.suggestion}` : idCheck.msg);
    let release;
    registering = new Promise(resolve => { release = resolve; });
    try {
      const authUser = await CloudBackend.signUp(email, password, keepSignedIn);
      try {
        await CloudBackend.claimHandle(idCheck.handle, authUser.uid);
      } catch (e) {
        await CloudBackend.discardCurrentUser();
        return fail(e.code === 'taken' ? `@${idCheck.handle} was just taken. Pick another Vertex ID` : CloudBackend.messageFor(e));
      }
      const profile = { id: authUser.uid, name, handle: idCheck.handle, avatarColor: null, createdAt: new Date().toISOString() };
      await CloudBackend.writeProfile(profile);
      return { ok: true, user: { ...profile, email } };
    } catch (e) {
      return fail(CloudBackend.messageFor(e));
    } finally {
      registering = null;
      release();
    }
  }

  /** After sign-up: create the company or accept the invite, then pick the active company. */
  async function completeSignup({ mode, orgName = '', inviteCode = '' }) {
    const user = getCurrentUser();
    if (!user) return { orgId: null, joined: null };
    let orgId = null;
    let joined = null;
    if (mode === 'create') orgId = OrgManager.createOrg(orgName.trim(), user.userId).id;
    if (mode === 'join') {
      joined = await InviteManager.acceptCode(inviteCode, user.userId);
      if (joined.ok && joined.org) orgId = joined.org.id;
    }
    if (orgId) setActiveOrg(orgId);
    return { orgId, joined };
  }

  async function login(identifier, password, keepSignedIn = true) {
    if (!identifier || !password) return fail('All fields are required');
    if (Backend.isCloud()) {
      const id = identifier.trim();
      if (!id.includes('@') || id.startsWith('@')) return fail('Sign in with your email address. Your Vertex ID is what teammates use to invite you.');
      try {
        await CloudBackend.signIn(id.toLowerCase(), password, keepSignedIn);
        return { ok: true };
      } catch (e) {
        return fail(CloudBackend.messageFor(e));
      }
    }
    const user = findByLogin(identifier);
    if (!user) return fail('No account found with this email or Vertex ID');
    if (!(await verifyPassword(user, password))) return fail('Incorrect password');

    // Upgrade v1 hashes transparently on the first successful login.
    if (user.hashAlgo !== 'sha256' && canUseSubtle()) {
      DataStore.update('users', user.id, await createPasswordFields(password));
    }
    setSession(user, pickDefaultOrg(user));
    if (!user.isDemo) rememberAccount(user.id);
    return { ok: true, user };
  }

  async function logout() {
    current = null;
    sessionStorage.removeItem(TAB_KEY);
    if (Backend.isCloud()) {
      await CloudBackend.signOut();
      return;
    }
    localStorage.removeItem(LAST_KEY);
  }

  /** Name, Vertex ID, email (local mode) and avatar colour of the signed-in user. */
  async function updateProfile({ name, handle, email, avatarColor }) {
    const user = getProfile();
    if (!user) return fail('Not signed in');
    const patch = {};
    if (name !== undefined) {
      if (!name.trim()) return fail('Name cannot be empty');
      patch.name = name.trim().slice(0, 60);
    }
    if (handle !== undefined && normalizeHandle(handle) !== user.handle) {
      const check = Backend.isCloud() ? await checkHandle(handle, user.id) : validateHandle(handle, user.id);
      if (!check.ok) return fail(check.msg);
      if (Backend.isCloud()) {
        try { await CloudBackend.claimHandle(check.handle, user.id, user.handle); } catch (e) {
          return fail(e.code === 'taken' ? `@${check.handle} is already taken` : CloudBackend.messageFor(e));
        }
      }
      patch.handle = check.handle;
    }
    if (email !== undefined) {
      const e = email.trim().toLowerCase();
      const currentEmail = Backend.isCloud() ? (getCurrentUser()?.email || '') : user.email;
      if (Backend.isCloud()) {
        if (e && e !== currentEmail) return fail('Your sign-in email cannot be changed here yet');
      } else {
        if (!/^\S+@\S+\.\S+$/.test(e)) return fail('Enter a valid email address');
        if (e !== user.email && DataStore.find('users', u => u.email === e && u.id !== user.id).length) return fail('This email is already used by another account');
        patch.email = e;
      }
    }
    if (avatarColor !== undefined) patch.avatarColor = Utils.AVATAR_COLORS.includes(avatarColor) ? avatarColor : null;
    const saved = DataStore.update('users', user.id, patch);
    current = { ...getCurrentUser(), name: saved.name, email: Backend.isCloud() ? getCurrentUser().email : saved.email };
    writeSession(current);
    return { ok: true, user: saved };
  }

  async function changePassword(currentPassword, nextPassword) {
    const user = getProfile();
    if (!user) return fail('Not signed in');
    if (!nextPassword || nextPassword.length < MIN_PASSWORD) return fail(`New password must be at least ${MIN_PASSWORD} characters`);
    if (Backend.isCloud()) {
      try {
        await CloudBackend.changePassword(currentPassword || '', nextPassword);
        return { ok: true };
      } catch (e) {
        return fail(['auth/invalid-credential', 'auth/wrong-password'].includes(e.code) ? 'Your current password is incorrect' : CloudBackend.messageFor(e));
      }
    }
    if (!(await verifyPassword(user, currentPassword || ''))) return fail('Your current password is incorrect');
    DataStore.update('users', user.id, await createPasswordFields(nextPassword));
    return { ok: true };
  }

  /** Local demo only: enter or jump between the seeded demo people without a password. */
  function switchDemoUser(userId) {
    if (Backend.isCloud()) return fail('The demo runs in local mode');
    const me = getCurrentUser();
    const target = DataStore.get('users', userId);
    if (!target || !target.isDemo || (me && !me.isDemo)) return fail('Switching is only available inside the demo company');
    setSession(target, pickDefaultOrg(target));
    return { ok: true, user: target };
  }

  function getInitials(name) { return Utils.initials(name); }

  return {
    MIN_PASSWORD, register, completeSignup, login, logout, getCurrentUser, getProfile, getActiveOrgId, setActiveOrg,
    switchDemoUser, getInitials, createPasswordFields, passwordStrength,
    normalizeHandle, validateHandle, checkHandle, suggestHandle, uniqueHandle, findByHandle, ensureHandles,
    recentAccounts, forgetAccount, updateProfile, changePassword,
    whenRegistered, setCloudUser, clearCloudUser, ensureCloudProfile
  };
})();
