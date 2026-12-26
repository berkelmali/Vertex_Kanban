/* ═══════════════════════════════════════════
   DATA STORE — Adapter-based persistence layer
   Vertex KANBAN System

   Business modules (AuthManager, OrgManager, TaskManager,
   PersonalPlanner, …) never touch localStorage directly. They
   read from DataStore's in-memory cache (synchronous) and write
   through it; the active adapter persists the change and reports
   changes made elsewhere (another tab today, another device once
   a cloud adapter is plugged in).

   Adapter contract
   ────────────────
     name                       'local' | 'firebase' | …
     load(collection) → doc[]   initial snapshot of a collection
     write(collection, allDocs, upserts, deletedIds, patches)
                                persist a change (local adapters may
                                rewrite the whole collection, remote
                                adapters use upserts / patches by id /
                                deletedIds)
     watch(callback(collection))
                                call back whenever a collection was
                                changed by someone else
     saved(collection, id)      optional: whether the last write arrived
                                (true / false, or a promise of it)
     boardLoaded(projectId)     optional: whether a board's tasks and
                                comments have arrived from the server
     fetchDoc(collection, id)   optional: read one document on demand
     remote(op, args)           optional: server-side operations

   CloudAdapter (cloud.js) fills its collections from Firestore live
   queries and calls the watch callback from the same listeners, so
   the UI layer stays the same in local and cloud mode.
   ═══════════════════════════════════════════ */

const LocalAdapter = (() => {
  const PREFIX = 'vx2:';

  function load(collection) {
    try {
      const data = JSON.parse(localStorage.getItem(PREFIX + collection) || '[]');
      return Array.isArray(data) ? data : [];
    } catch (e) {
      console.warn(`[DataStore] Could not parse ${collection}`, e);
      return [];
    }
  }

  function write(collection, allDocs) {
    localStorage.setItem(PREFIX + collection, JSON.stringify(allDocs));
  }

  function watch(callback) {
    // The storage event fires in every *other* tab of this origin, which
    // lets one tab act as the boss and another as an employee, live.
    window.addEventListener('storage', e => {
      if (e.key && e.key.startsWith(PREFIX)) callback(e.key.slice(PREFIX.length));
    });
  }

  return { name: 'local', load, write, watch };
})();

const DataStore = (() => {
  const COLLECTIONS = ['users', 'orgs', 'members', 'invites', 'projects', 'tasks', 'comments', 'plans', 'notifications', 'prefs'];
  const cache = {};
  const listeners = new Set();
  let adapter = null;
  let pending = { local: new Set(), external: new Set() };
  let flushScheduled = false;
  const unsaved = new Set(); // "collection/id" of documents the adapter could not write

  function init(selectedAdapter) {
    adapter = selectedAdapter || LocalAdapter;
    COLLECTIONS.forEach(reload);
    if (adapter.name === 'local') LegacyMigration.run();
    adapter.watch(collection => {
      if (!COLLECTIONS.includes(collection)) return;
      reload(collection);
      emit(collection, 'external');
    });
  }

  function reload(collection) {
    cache[collection] = new Map(adapter.load(collection).filter(d => d && d.id).map(d => [d.id, d]));
  }

  function assertCollection(collection) {
    if (!cache[collection]) throw new Error(`[DataStore] Unknown collection "${collection}"`);
  }

  function all(collection) {
    assertCollection(collection);
    return [...cache[collection].values()];
  }

  function find(collection, predicate) {
    return all(collection).filter(predicate);
  }

  function get(collection, id) {
    assertCollection(collection);
    return cache[collection].get(id) || null;
  }

  function insert(collection, doc) {
    assertCollection(collection);
    const record = { ...doc, id: doc.id || Utils.uid() };
    cache[collection].set(record.id, record);
    persist(collection, [record], []);
    return record;
  }

  function update(collection, id, patch) {
    assertCollection(collection);
    const current = cache[collection].get(id);
    if (!current) return null;
    const record = { ...current, ...patch, id };
    cache[collection].set(id, record);
    const { id: _ignored, ...changes } = patch;
    persist(collection, [record], [], new Map([[id, changes]]));
    return record;
  }

  /** Insert or replace a document with a known id. */
  function put(collection, doc) {
    return get(collection, doc.id) ? update(collection, doc.id, doc) : insert(collection, doc);
  }

  function remove(collection, id) {
    assertCollection(collection);
    if (!cache[collection].delete(id)) return;
    persist(collection, [], [id]);
  }

  function removeWhere(collection, predicate) {
    const ids = find(collection, predicate).map(d => d.id);
    if (!ids.length) return 0;
    ids.forEach(id => cache[collection].delete(id));
    persist(collection, [], ids);
    return ids.length;
  }

  function persist(collection, upserts, deletedIds, patches = null) {
    try {
      adapter.write(collection, all(collection), upserts, deletedIds, patches);
      upserts.forEach(d => unsaved.delete(`${collection}/${d.id}`));
    } catch (e) {
      console.error('[DataStore] write failed', e);
      upserts.forEach(d => unsaved.add(`${collection}/${d.id}`));
      if (typeof NotificationManager !== 'undefined') {
        NotificationManager.showToast('info', 'Could not save changes: browser storage is full or unavailable.');
      }
    }
    emit(collection, 'local');
  }

  /** Did the last write (or delete) of this document reach the store? true or false; in the cloud, a promise of it until the server answers. */
  function saved(collection, id) {
    if (unsaved.has(`${collection}/${id}`)) return false;
    return adapter.saved ? adapter.saved(collection, id) : true;
  }

  /** Whether this board's tasks and comments have arrived (in the cloud they come after sign-in), so "not here" means "does not exist". */
  function boardLoaded(projectId) { return adapter.boardLoaded ? adapter.boardLoaded(projectId) : true; }

  /** Forgets a document that could not be saved. Nothing is written. */
  function discard(collection, id) {
    unsaved.delete(`${collection}/${id}`);
    if (cache[collection].delete(id)) emit(collection, 'local');
  }

  /** Redraws what depends on a collection when only its presentation changed (nothing is written). */
  function touch(collection) { emit(collection, 'local'); }

  /* Changes are batched per microtask so one user action (e.g. create task
     + notifications) triggers a single re-render. */
  function emit(collection, source) {
    pending[source].add(collection);
    if (flushScheduled) return;
    flushScheduled = true;
    queueMicrotask(flush);
  }

  function flush() {
    flushScheduled = false;
    const batch = pending;
    pending = { local: new Set(), external: new Set() };
    ['local', 'external'].forEach(source => {
      if (!batch[source].size) return;
      listeners.forEach(fn => {
        try { fn(batch[source], source); } catch (e) { console.error('[DataStore] listener failed', e); }
      });
    });
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  /** Reads one document the live queries do not cover (e.g. an invite by code). */
  async function fetch(collection, id) {
    if (!id) return null;
    if (get(collection, id)) return get(collection, id);
    if (!adapter.fetchDoc) return null;
    await adapter.fetchDoc(collection, id);
    reload(collection);
    return get(collection, id);
  }

  /** Resolves true once a document shows up in the cache (or false after `ms`). */
  function waitFor(collection, id, ms = 8000) {
    if (get(collection, id)) return Promise.resolve(true);
    return new Promise(resolve => {
      const stop = subscribe(() => { if (get(collection, id)) { stop(); clearTimeout(timer); resolve(true); } });
      const timer = setTimeout(() => { stop(); resolve(!!get(collection, id)); }, ms);
    });
  }

  function supports(op) { return !!(adapter && adapter.remote && adapter.name !== 'local' && op); }
  function remote(op, args) { return adapter.remote(op, args); }

  return {
    init, all, find, get, insert, update, put, remove, removeWhere, saved, boardLoaded, discard, touch, subscribe, fetch, waitFor, supports, remote,
    get adapterName() { return adapter ? adapter.name : 'none'; }
  };
})();

/* ── One-time migration of v1 (single-user, name-based) data ──
   v1 keys are left untouched so nothing is lost. */
const LegacyMigration = (() => {
  const FLAG = 'vertex_v2_migrated';

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
  }

  function run() {
    if (localStorage.getItem(FLAG)) return;
    const users = read('vertex_users');
    const projects = read('vertex_projects');
    const tasks = read('vertex_tasks');

    users.forEach(u => {
      if (!u.id || DataStore.get('users', u.id)) return;
      DataStore.insert('users', {
        id: u.id,
        name: u.name,
        email: (u.email || '').toLowerCase(),
        passwordHash: u.password,
        salt: '',
        hashAlgo: 'legacy',
        lastOrgId: null,
        createdAt: u.createdAt || new Date().toISOString()
      });
    });

    const ownerByProject = {};
    projects.forEach(p => {
      if (!p.id || DataStore.get('projects', p.id)) return;
      ownerByProject[p.id] = p.ownerId;
      DataStore.insert('projects', {
        id: p.id,
        scope: 'personal',
        orgId: null,
        ownerId: p.ownerId,
        name: p.name,
        description: p.description || '',
        color: p.color || '#1a8a7d',
        createdAt: p.createdAt || new Date().toISOString()
      });
    });

    const validStatus = ['todo', 'inprogress', 'done'];
    tasks.forEach(t => {
      if (!t.id || DataStore.get('tasks', t.id)) return;
      const ownerId = ownerByProject[t.projectId];
      if (!ownerId) return;
      const owner = users.find(u => u.id === ownerId);
      const names = Array.isArray(t.assignees) ? t.assignees : (t.assignee ? [t.assignee] : []);
      DataStore.insert('tasks', {
        id: t.id,
        projectId: t.projectId,
        orgId: null,
        scope: 'personal',
        title: t.title || 'Untitled task',
        description: t.description || '',
        status: validStatus.includes(t.status) ? t.status : 'todo',
        priority: t.priority || 'medium',
        assigneeIds: [ownerId],
        // Free-text names from v1 that are not the owner are kept as labels.
        labels: names.filter(n => !owner || n !== owner.name),
        createdBy: ownerId,
        assignedBy: ownerId,
        requiresApproval: false,
        approvedBy: null,
        approvedAt: null,
        dueDate: t.dueDate || '',
        reminder: t.reminder || '',
        createdAt: t.createdAt || new Date().toISOString(),
        updatedAt: t.updatedAt || new Date().toISOString()
      });
    });

    localStorage.setItem(FLAG, new Date().toISOString());
  }

  return { run };
})();
