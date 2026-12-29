/* ═══════════════════════════════════════════
   CLOUD BACKEND — Firebase Auth + Firestore adapter
   Vertex KANBAN System

   Loads the Firebase SDK from Google's CDN on demand (no build
   step), signs people in with email + password, and keeps the
   DataStore cache in sync with Firestore through live queries:

     users                     my profile and those of the people I share something with
     members, orgs             my memberships → my companies → their members
     projects                  boards I own, boards shared with me, company boards
     projects/{id}/tasks       per board (company boards: only tasks I may see)
     projects/{id}/comments    per board, same visibility as tasks
     plans, notifications      mine only
     invites                   sent to me or created by me (+ links fetched by code)

   Writes go straight to Firestore; the SDK applies them locally at
   once and rolls them back if the security rules reject them.
   ═══════════════════════════════════════════ */

const CloudBackend = (() => {
  const SDK_VERSION = '13.4.0';
  const SDK_BASE = `https://www.gstatic.com/firebasejs/${SDK_VERSION}`;
  const SUB_COLLECTIONS = ['tasks', 'comments'];
  const PROFILE_FIELDS = ['id', 'name', 'handle', 'avatarColor', 'avatarPhoto', 'lastOrgId', 'createdAt'];

  let A = null; // firebase/auth module
  let F = null; // firebase/firestore module
  let auth = null;
  let db = null;

  /* ── Startup ── */
  /** One SDK module from Google's CDN (the tests pass a stand-in loader). */
  const loadSdk = name => import(`${SDK_BASE}/${name}.js`);

  async function start({ config, emulator, appCheck }, load = loadSdk) {
    const [appMod, authMod, fsMod] = await Promise.all(['firebase-app', 'firebase-auth', 'firebase-firestore'].map(load));
    A = authMod;
    F = fsMod;
    const app = appMod.initializeApp(config);
    // App Check goes first, so Auth and Firestore send its token with every request.
    if (appCheck && !emulator) await startAppCheck(app, appCheck, load);
    auth = A.initializeAuth(app, { persistence: [A.browserLocalPersistence, A.browserSessionPersistence] });
    db = F.initializeFirestore(app, { ignoreUndefinedProperties: true });
    if (emulator) {
      A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      F.connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
  }

  /*
   * Firebase App Check: the API key is public by design (every visitor's browser gets it), so
   * on its own anyone could call the project with it. With App Check on, Google's invisible
   * reCAPTCHA vouches that a request comes from Vertex itself; once App Check is enforced in
   * the Firebase Console, requests without that token are refused.
   */
  const APP_CHECK_PROVIDERS = { 'recaptcha-v3': 'ReCaptchaV3Provider', 'recaptcha-enterprise': 'ReCaptchaEnterpriseProvider' };

  async function startAppCheck(app, { provider = 'recaptcha-v3', siteKey } = {}, load) {
    const Provider = APP_CHECK_PROVIDERS[provider];
    if (!siteKey || !Provider) return false;
    try {
      const mod = await load('firebase-app-check');
      mod.initializeAppCheck(app, { provider: new mod[Provider](siteKey), isTokenAutoRefreshEnabled: true });
      return true;
    } catch (e) {
      // Until App Check is enforced, the app works without it; once it is, Firebase refuses the requests.
      console.warn('[cloud] App Check could not start; requests go without its token', e);
      return false;
    }
  }

  /* ── Auth ── */
  const AUTH_MESSAGES = {
    'auth/email-already-in-use': 'This email is already registered',
    'auth/invalid-email': 'Enter a valid email address',
    'auth/weak-password': 'Password must be at least 8 characters',
    'auth/missing-email': 'Enter your account email',
    'auth/invalid-credential': 'Incorrect email or password',
    'auth/wrong-password': 'Incorrect email or password',
    'auth/user-not-found': 'No account found with this email',
    'auth/too-many-requests': 'Too many attempts. Wait a moment and try again',
    'auth/network-request-failed': 'Cannot reach the server. Check your connection',
    'auth/operation-not-allowed': 'Email/password sign-in is not enabled in this Firebase project',
    'auth/requires-recent-login': 'Please sign in again and retry',
    'permission-denied': 'The server did not allow this change'
  };

  function messageFor(error) {
    const code = error && (error.code || error.message);
    return AUTH_MESSAGES[code] || (error && error.message) || 'Something went wrong';
  }

  function onAuth(callback) { return A.onAuthStateChanged(auth, callback); }
  function currentAuthUser() { return auth ? auth.currentUser : null; }

  async function persistence(keepSignedIn) {
    await A.setPersistence(auth, keepSignedIn ? A.browserLocalPersistence : A.browserSessionPersistence);
  }

  async function signUp(email, password, keepSignedIn) {
    await persistence(keepSignedIn);
    return (await A.createUserWithEmailAndPassword(auth, email, password)).user;
  }

  async function signIn(email, password, keepSignedIn) {
    await persistence(keepSignedIn);
    return (await A.signInWithEmailAndPassword(auth, email, password)).user;
  }

  async function signOut() { await A.signOut(auth); }

  /** Removes a half-created account (sign-up failed after the auth user existed). */
  async function discardCurrentUser() {
    try { if (auth.currentUser) await A.deleteUser(auth.currentUser); } catch { /* best effort */ }
  }

  async function changePassword(currentPassword, nextPassword) {
    const user = auth.currentUser;
    await A.reauthenticateWithCredential(user, A.EmailAuthProvider.credential(user.email, currentPassword));
    await A.updatePassword(user, nextPassword);
  }

  /* ── Vertex IDs ── */
  async function handleOwner(handle) {
    const snap = await F.getDoc(F.doc(db, 'handles', handle));
    return snap.exists() ? snap.data().uid : null;
  }

  /** Reserves `handle` for uid (and frees `previous`) atomically; throws 'taken'. */
  async function claimHandle(handle, uid, previous = null) {
    await F.runTransaction(db, async tx => {
      const ref = F.doc(db, 'handles', handle);
      const snap = await tx.get(ref);
      if (snap.exists() && snap.data().uid !== uid) throw Object.assign(new Error('taken'), { code: 'taken' });
      if (!snap.exists()) tx.set(ref, { uid, createdAt: new Date().toISOString() });
      if (previous && previous !== handle) tx.delete(F.doc(db, 'handles', previous));
    });
  }

  async function writeProfile(profile) {
    const data = {};
    PROFILE_FIELDS.forEach(k => { if (profile[k] !== undefined) data[k] = profile[k]; });
    await F.setDoc(F.doc(db, 'users', profile.id), data, { merge: true });
  }

  async function readProfile(uid) {
    const snap = await F.getDoc(F.doc(db, 'users', uid));
    return snap.exists() ? { ...snap.data(), id: snap.id } : null;
  }

  /* ═════════ FIRESTORE ADAPTER (DataStore contract) ═════════ */
  const LOCAL = 'local-writes';   // optimistic copies until a live query returns them
  const LOCAL_TTL = 15000;
  const sources = {};             // collection → Map(sourceKey → Map(id → doc))
  const pendingIds = new Map();   // sourceKey → Set(ids not yet confirmed by the server)
  const signatures = new Map();   // sourceKey → last snapshot signature
  const synced = new Set();       // sourceKeys the server (not just the empty local cache) has answered
  const listeners = new Map();    // sourceKey → { unsubscribe, collection, failed? }
  const attempts = new Map();     // sourceKey → failed attempts (retried with backoff)
  const localTimers = new Map();
  let watcher = null;
  let errorHandler = null;
  let me = null;
  let reconcileQueued = false;
  let peopleQueued = false;
  const writes = new Map(); // "collection/id" → promise of true / false, until the server answers

  function notify(collection) { if (watcher) watcher(collection); }

  function setSource(collection, key, docs) {
    (sources[collection] = sources[collection] || new Map()).set(key, docs);
    notify(collection);
    if (collection === 'members' || collection === 'projects') queueReconcile();
    else if (['tasks', 'comments', 'invites'].includes(collection)) queuePeople();
  }

  function dropSource(collection, key) {
    pendingIds.delete(key);
    signatures.delete(key);
    synced.delete(key);
    if (sources[collection] && sources[collection].delete(key)) notify(collection);
  }

  /** Live query results win over optimistic copies of the same document. */
  function load(collection) {
    const merged = new Map();
    const all = sources[collection] || new Map();
    const local = all.get(LOCAL);
    if (local) local.forEach((d, id) => merged.set(id, d));
    all.forEach((docs, key) => { if (key !== LOCAL) docs.forEach((d, id) => merged.set(id, d)); });
    return [...merged.values()];
  }

  /** Same as load, but only documents the server has confirmed (safe to build queries on). */
  function loadConfirmed(collection) {
    const merged = new Map();
    (sources[collection] || new Map()).forEach((docs, key) => {
      if (key === LOCAL) return;
      const pending = pendingIds.get(key) || new Set();
      docs.forEach((d, id) => { if (!pending.has(id)) merged.set(id, d); });
    });
    return [...merged.values()];
  }

  /* ── What other people's clients wrote ──
     Someone on your board, or anyone who sends you a notification or an invitation, writes documents
     the pages here read, and firestore.rules do not check the type of every field. A field of the
     wrong type is emptied before the app sees it, so it can never stop a page or carry markup.
       text      a string when it is there
       always    a string even when it is missing
       ids       a list of strings
       number    a number when it is there */
  const SHAPES = {
    users: { always: ['name'], text: ['handle', 'avatarColor', 'avatarPhoto', 'lastOrgId', 'createdAt'] },
    orgs: { always: ['name'], text: ['ownerId', 'createdAt'] },
    members: { text: ['orgId', 'userId', 'role', 'managerId', 'department', 'jobTitle', 'joinedAt'] },
    invites: {
      always: ['createdAt'], number: ['expiresAtMs', 'uses'],
      text: ['type', 'code', 'orgId', 'projectId', 'targetUserId', 'role', 'managerId', 'targetName', 'inviterName', 'ownerId', 'createdBy', 'expiresAt', 'status']
    },
    projects: { always: ['name', 'createdAt'], text: ['description', 'color', 'scope', 'orgId', 'ownerId', 'deletedAt'], ids: ['memberIds', 'editorIds'] },
    tasks: {
      always: ['title', 'createdAt'], number: ['revisionCount', 'repeatDay'], ids: ['assigneeIds', 'visibleTo', 'labels'],
      text: ['description', 'status', 'priority', 'scope', 'projectId', 'orgId', 'parentTaskId', 'parentTitle', 'createdBy', 'assignedBy', 'approvedBy', 'approvedAt',
        'submittedAt', 'submittedBy', 'completedAt', 'updatedAt', 'dueDate', 'reminder', 'repeat', 'repeatOf']
    },
    comments: { always: ['createdAt'], text: ['taskId', 'projectId', 'userId', 'kind', 'text'], ids: ['visibleTo'] },
    notifications: { always: ['createdAt'], text: ['actorId', 'actorName', 'type', 'text', 'taskTitle', 'detail', 'taskId', 'projectId', 'orgId', 'link'] }
  };
  const isText = v => typeof v === 'string';

  function sound(collection, doc) {
    const { always = [], text = [], number = [], ids = [] } = SHAPES[collection] || {};
    const there = k => doc[k] !== undefined && doc[k] !== null;
    always.forEach(k => { if (!isText(doc[k])) doc[k] = ''; });
    text.forEach(k => { if (there(k) && !isText(doc[k])) doc[k] = ''; });
    number.forEach(k => { if (there(k) && !Number.isFinite(doc[k])) doc[k] = 0; });
    ids.forEach(k => { if (there(k)) doc[k] = Array.isArray(doc[k]) ? doc[k].filter(isText) : []; });
    if (collection === 'projects' && there('members')) {
      doc.members = Array.isArray(doc.members) ? doc.members.filter(m => m && isText(m.userId) && isText(m.role)) : [];
    }
    return doc;
  }

  function rememberLocal(collection, doc) {
    const all = (sources[collection] = sources[collection] || new Map());
    if (!all.has(LOCAL)) all.set(LOCAL, new Map());
    all.get(LOCAL).set(doc.id, doc);
    const timerKey = `${collection}/${doc.id}`;
    clearTimeout(localTimers.get(timerKey));
    localTimers.set(timerKey, setTimeout(() => {
      localTimers.delete(timerKey);
      if (all.get(LOCAL) && all.get(LOCAL).delete(doc.id)) notify(collection);
    }, LOCAL_TTL));
  }

  function forgetLocal(collection, id) {
    const local = sources[collection] && sources[collection].get(LOCAL);
    if (local) local.delete(id);
  }

  function watch(callback) { watcher = callback; }
  function onError(callback) { errorHandler = callback; }

  function report(error, what) {
    console.warn(`[cloud] ${what} failed`, error);
    if (errorHandler) errorHandler(messageFor(error), error);
  }

  /** Subscribes once per key; resolves after the first snapshot (or an error). */
  function listen(key, collection, target) {
    if (listeners.has(key)) return Promise.resolve();
    return new Promise(resolve => {
      let first = true;
      const done = () => { if (first) { first = false; resolve(); } };
      const unsubscribe = F.onSnapshot(target, { includeMetadataChanges: true }, snap => {
        const docs = new Map();
        const pending = new Set();
        const add = d => {
          docs.set(d.id, sound(collection, { ...d.data(), id: d.id }));
          if (d.metadata.hasPendingWrites) pending.add(d.id);
        };
        if (snap.docs) snap.docs.forEach(add);
        else if (snap.exists()) add(snap);
        attempts.delete(key);
        if (!snap.metadata.fromCache) synced.add(key);
        const sig = JSON.stringify([...docs.values()]) + '|' + [...pending].join(',');
        const pendingChanged = (pendingIds.get(key) || new Set()).size !== pending.size;
        pendingIds.set(key, pending);
        if (signatures.get(key) !== sig) {
          signatures.set(key, sig);
          setSource(collection, key, docs);
        } else if (pendingChanged && (collection === 'members' || collection === 'projects')) {
          queueReconcile();
        }
        done();
      }, error => {
        console.warn(`[cloud] listener ${key} stopped`, error.code || error);
        const n = (attempts.get(key) || 0) + 1;
        attempts.set(key, n);
        synced.delete(key);
        listeners.set(key, { unsubscribe: () => {}, collection, failed: true });
        setSource(collection, key, new Map());
        done();
        // Access often arrives a moment later (e.g. right after joining); retry a few times.
        if (n < 4) {
          setTimeout(() => {
            const l = listeners.get(key);
            if (l && l.failed) { listeners.delete(key); queueReconcile(); }
          }, 700 * n);
        }
      });
      listeners.set(key, { unsubscribe, collection });
    });
  }

  function unlisten(key) {
    const l = listeners.get(key);
    if (!l) return;
    l.unsubscribe();
    listeners.delete(key);
    dropSource(l.collection, key);
  }

  const q = (name, ...constraints) => F.query(F.collection(db, name), ...constraints);
  const where = (field, op, value) => F.where(field, op, value);

  async function connect(uid) {
    me = uid;
    await Promise.all([
      listen(`user:${uid}`, 'users', F.doc(db, 'users', uid)),
      listen('my-memberships', 'members', q('members', where('userId', '==', uid))),
      listen('own-projects', 'projects', q('projects', where('ownerId', '==', uid))),
      listen('shared-projects', 'projects', q('projects', where('memberIds', 'array-contains', uid))),
      listen('plans', 'plans', q('plans', where('userId', '==', uid))),
      listen('my-prefs', 'prefs', F.doc(db, 'prefs', uid)),
      listen('notifications', 'notifications', q('notifications', where('recipientId', '==', uid))),
      listen('invites-to-me', 'invites', q('invites', where('targetUserId', '==', uid))),
      listen('invites-by-me', 'invites', q('invites', where('createdBy', '==', uid)))
    ]);
    await reconcile();
    await reconcile(); // boards found through companies need a second pass for their tasks
  }

  function queueReconcile() {
    if (reconcileQueued || !me) return;
    reconcileQueued = true;
    setTimeout(() => { reconcileQueued = false; reconcile(); }, 0);
  }

  /* ── The people behind the ids ──
     Nobody can list the profiles of everyone who uses Vertex. Each one is asked for by its id, once
     that id shows up in something I can see: a colleague, a board, a task, a note or an invitation. */
  const MAX_PEOPLE = 1000; // other people's clients write some of these ids
  const isUserId = id => typeof id === 'string' && /^[\w-]{1,128}$/.test(id);

  function peopleIds() {
    const ids = [me];
    load('members').forEach(m => ids.push(m.userId));
    load('projects').forEach(p => ids.push(p.ownerId, ...(p.memberIds || [])));
    load('invites').forEach(i => ids.push(i.createdBy, i.targetUserId));
    load('tasks').forEach(t => ids.push(...(t.assigneeIds || []), t.createdBy, t.assignedBy, t.approvedBy));
    load('comments').forEach(c => ids.push(c.userId));
    return [...new Set(ids.filter(isUserId))].slice(0, MAX_PEOPLE);
  }

  function followPeople() {
    return Promise.all(peopleIds().map(id => listen(`user:${id}`, 'users', F.doc(db, 'users', id))));
  }

  function queuePeople() {
    if (peopleQueued || !me) return;
    peopleQueued = true;
    setTimeout(() => { peopleQueued = false; if (me) followPeople(); }, 0);
  }

  /** Follows my companies and boards: subscribes to what I can now see, drops what I lost. */
  async function reconcile() {
    if (!me) return;
    const waits = [];
    const orgIds = new Set(loadConfirmed('members').filter(m => m.userId === me).map(m => m.orgId));
    orgIds.forEach(orgId => {
      waits.push(listen(`org:${orgId}`, 'orgs', F.doc(db, 'orgs', orgId)));
      waits.push(listen(`org-members:${orgId}`, 'members', q('members', where('orgId', '==', orgId))));
      waits.push(listen(`org-projects:${orgId}`, 'projects', q('projects', where('orgId', '==', orgId))));
    });
    const stillMember = new Set(load('members').filter(m => m.userId === me).map(m => m.orgId));
    [...listeners.keys()].forEach(key => {
      const m = key.match(/^(org|org-members|org-projects):(.+)$/);
      if (m && !stillMember.has(m[2])) unlisten(key);
    });

    const boards = loadConfirmed('projects');
    boards.forEach(p => {
      SUB_COLLECTIONS.forEach(sub => {
        const ref = F.collection(db, 'projects', p.id, sub);
        const target = p.scope === 'org' ? F.query(ref, where('visibleTo', 'array-contains', me)) : ref;
        waits.push(listen(`${sub}:${p.id}`, sub, target));
      });
    });
    const visible = new Set(load('projects').map(p => p.id));
    [...listeners.keys()].forEach(key => {
      const m = key.match(/^(tasks|comments):(.+)$/);
      if (m && !visible.has(m[2])) unlisten(key);
    });
    await Promise.all(waits);
    if (me) await followPeople();
  }

  /** Stops all live queries after sign-out. Invites fetched by code survive (they are public by code). */
  function disconnect() {
    const wasConnected = me !== null || listeners.size > 0;
    me = null;
    attempts.clear();
    if (!wasConnected) return;
    [...listeners.keys()].forEach(unlisten);
    localTimers.forEach(t => clearTimeout(t));
    localTimers.clear();
    Object.keys(sources).forEach(c => {
      [...sources[c].keys()].forEach(key => { if (!(c === 'invites' && key.startsWith('fetched:'))) sources[c].delete(key); });
      notify(c);
    });
  }

  function refFor(collection, doc) {
    if (SUB_COLLECTIONS.includes(collection)) {
      return doc && doc.projectId ? F.doc(db, 'projects', doc.projectId, collection, doc.id) : null;
    }
    return F.doc(db, collection, doc.id);
  }

  function cleanForWrite(collection, data) {
    if (collection !== 'users') return data;
    const out = {};
    PROFILE_FIELDS.forEach(k => { if (data[k] !== undefined) out[k] = data[k]; });
    return out;
  }

  /** DataStore contract: inserts are full documents, updates are patches, deletes by id. */
  function write(collection, _all, upserts, deletedIds, patches) {
    upserts.forEach(doc => {
      const ref = refFor(collection, doc);
      if (!ref) return;
      rememberLocal(collection, doc);
      const patch = patches && patches.get(doc.id);
      const op = patch
        ? F.setDoc(ref, cleanForWrite(collection, patch), { merge: true })
        : F.setDoc(ref, cleanForWrite(collection, doc));
      awaitAnswer(collection, doc.id, op.then(() => true, e => {
        // Another of your devices stored the same reminder a moment earlier: nothing is lost.
        if (collection === 'notifications' && doc.id.startsWith('rem_')) console.warn('[cloud] reminder already stored', e.code || e);
        else report(e, `saving ${collection}`);
        if (!patch && collection === 'comments') { forgetLocal(collection, doc.id); notify(collection); }
        return false;
      }));
    });
    deletedIds.forEach(id => {
      const known = load(collection).find(d => d.id === id);
      forgetLocal(collection, id);
      const ref = refFor(collection, known || { id });
      if (ref) awaitAnswer(collection, id, F.deleteDoc(ref).then(() => true, e => {
        // Another of your devices deleted the same old notification a moment earlier: nothing is lost.
        if (collection === 'notifications') console.warn('[cloud] notification already deleted', e.code || e);
        else report(e, `deleting ${collection}`);
        return false;
      }));
    });
  }

  /** Remembers a write until the server has answered it. */
  function awaitAnswer(collection, id, answer) {
    const key = `${collection}/${id}`;
    writes.set(key, answer);
    answer.then(() => { if (writes.get(key) === answer) writes.delete(key); });
  }
  function saved(collection, id) { return writes.get(`${collection}/${id}`) || true; }

  function boardLoaded(projectId) {
    if (synced.has(`tasks:${projectId}`) && synced.has(`comments:${projectId}`)) return true;
    // No queries for it: fine only when the server says I have no such board any more.
    return synced.has('own-projects') && synced.has('shared-projects') && !load('projects').some(p => p.id === projectId);
  }

  /** Reads one document on demand (e.g. an invite by its code, before signing in). */
  async function fetchDoc(collection, id) {
    try {
      const snap = await F.getDoc(F.doc(db, collection, id));
      if (!snap.exists()) return null;
      const doc = sound(collection, { ...snap.data(), id: snap.id });
      setSource(collection, `fetched:${id}`, new Map([[id, doc]]));
      return doc;
    } catch (e) {
      console.warn(`[cloud] reading ${collection}/${id} failed`, e.code || e);
      return null;
    }
  }

  /** Operations that need server-side array transforms rather than whole documents. */
  async function remote(op, args) {
    if (op === 'joinProject') {
      const { projectId, member, inviteId } = args;
      const patch = {
        scope: 'shared',
        members: F.arrayUnion(member),
        memberIds: F.arrayUnion(member.userId),
        joinInviteId: inviteId
      };
      if (member.role === 'editor') patch.editorIds = F.arrayUnion(member.userId);
      await F.updateDoc(F.doc(db, 'projects', projectId), patch);
      return true;
    }
    throw new Error(`Unknown remote operation ${op}`);
  }

  const adapter = { name: 'cloud', load, write, saved, boardLoaded, watch, fetchDoc, remote, connect, disconnect, onError };

  /** Firebase sends the reset e-mail; the link opens Firebase's own reset page. */
  async function sendPasswordReset(email) {
    await A.sendPasswordResetEmail(auth, email);
  }

  return {
    SDK_VERSION, start, adapter, onAuth, currentAuthUser, signUp, signIn, signOut, discardCurrentUser,
    changePassword, sendPasswordReset, handleOwner, claimHandle, writeProfile, readProfile, messageFor
  };
})();
