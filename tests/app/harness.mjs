/*
 * Loads the real app scripts (same order as index.html) into an isolated
 * V8 context with just enough browser API (storage, location, timers,
 * crypto) to run the business logic in local mode. No dependencies.
 */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPTS = readFileSync(ROOT + 'index.html', 'utf8').match(/js\/[a-z-]+\.js/g);
const SOURCES = SCRIPTS.map(f => [f, readFileSync(ROOT + f, 'utf8')]);

function memoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    clear: () => m.clear(),
    key: i => [...m.keys()][i] ?? null,
    get length() { return m.size; }
  };
}

function element() {
  return {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, addEventListener() {}, appendChild() {}, remove() {}, select() {}, querySelector: () => null, querySelectorAll: () => []
  };
}

/**
 * A fresh browser-like world with all app modules loaded and DataStore on local storage.
 * extra: more scripts (paths from the project root) loaded after the app, e.g. the desktop build's.
 * The world's run(code) evaluates code inside it (to reach globals those scripts define).
 */
export function newWorld({ extra = [] } = {}) {
  const listeners = [];
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    crypto: globalThis.crypto, TextEncoder, URLSearchParams, URL,
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
    location: { href: 'http://localhost:8765/', origin: 'http://localhost:8765', search: '', hash: '', pathname: '/' },
    history: { replaceState() {} },
    navigator: { clipboard: null },
    isSecureContext: true,
    addEventListener: (type, fn) => listeners.push([type, fn]),
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: element, addEventListener() {}, body: { appendChild() {}, dataset: {} }, activeElement: null, execCommand: () => false
    }
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  for (const [file, code] of SOURCES) vm.runInContext(code, context, { filename: file });
  vm.runInContext('DataStore.init(LocalAdapter)', context);
  for (const file of extra) vm.runInContext(readFileSync(ROOT + file, 'utf8'), context, { filename: file });
  const world = vm.runInContext(`({
    Utils, DataStore, LocalAdapter, Backend, AuthManager, OrgManager, InviteManager, PermissionGuard,
    ProjectManager, TaskManager, NotificationManager, PersonalPlanner, DemoSeeder, Router
  })`, context);
  world.run = code => vm.runInContext(code, context);
  return world;
}

/* ── Tiny test runner ── */
const results = [];
let currentGroup = '';

export function group(name) { currentGroup = name; console.log(`\n${name}`); }

export async function test(name, fn) {
  try {
    await fn();
    results.push({ group: currentGroup, name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.push({ group: currentGroup, name, ok: false, error: e });
    console.log(`  ✗ ${name}\n      ${String(e && e.message || e).split('\n')[0]}`);
  }
}

export function ok(cond, msg = 'expected condition to hold') { if (!cond) throw new Error(msg); }

/** Compares values from the app's realm by their JSON form. */
export function eq(actual, expected, msg = 'values differ') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${msg}: got ${a}, expected ${b}`);
}

export function summary() {
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
  if (failed.length) failed.forEach(f => console.log(`  ✗ [${f.group}] ${f.name}`));
  return failed.length;
}

/* ── App helpers ── */
export const PASSWORD = 'pass1234';

/** Registers (and signs in) a person; mode personal | create | join. */
export async function signUp(w, name, email, { mode = 'personal', orgName = '', inviteCode = '', handle = '' } = {}) {
  const r = await w.AuthManager.register({ name, email, password: PASSWORD, mode, orgName, inviteCode, handle });
  if (!r.ok) throw new Error(`sign-up of ${email} failed: ${r.msg}`);
  const done = await w.AuthManager.completeSignup({ mode, orgName, inviteCode });
  return { user: r.user, ...done };
}

/** Switches the signed-in person (local mode). */
export async function as(w, email) {
  await w.AuthManager.logout();
  const r = await w.AuthManager.login(email, PASSWORD);
  if (!r.ok) throw new Error(`login as ${email} failed: ${r.msg}`);
  return w.AuthManager.getCurrentUser();
}

export const id = (w, handle) => w.AuthManager.findByHandle(handle).id;

/* ── A minimal DOM element, for code that builds nodes itself (e.g. avatar photos) ──
   Writing markup into it (innerHTML, insertAdjacentHTML, on* attributes) throws, so a
   test fails if user data is ever turned into HTML on this path. */
export class FakeElement {
  constructor(tag = 'div', { dataset = {}, classes = [] } = {}) {
    this.tagName = tag.toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.parentNode = null;
    this.dataset = { ...dataset };
    this.attributes = {};
    this.listeners = {};
    this.text = '';
    const set = new Set(classes);
    this.classList = {
      add: c => set.add(c), remove: c => set.delete(c), contains: c => set.has(c),
      toggle: (c, force) => { const on = force === undefined ? !set.has(c) : !!force; if (on) set.add(c); else set.delete(c); return on; }
    };
    Object.defineProperty(this, 'className', {
      get: () => [...set].join(' '),
      set: v => { set.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => set.add(c)); }
    });
  }
  set innerHTML(_) { throw new Error('innerHTML was used'); }
  get innerHTML() { throw new Error('innerHTML was read'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML was used'); }
  set src(v) { this.attributes.src = String(v); }
  get src() { return this.attributes.src ?? ''; }
  setAttribute(k, v) { if (/^on/i.test(k)) throw new Error(`${k} attribute was set`); this.attributes[k] = String(v); }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
  set textContent(v) { this.children.forEach(c => { c.parentNode = null; }); this.children = []; this.text = String(v); }
  get textContent() { return this.text; }
  appendChild(child) { child.remove(); child.parentNode = this; this.children.push(child); return child; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); this.parentNode = null; }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
  dispatch(type) { (this.listeners[type] || []).forEach(fn => fn({ type, target: this })); }
  descendants() { return this.children.flatMap(c => [c, ...c.descendants()]); }
  matches(selector) {
    if (selector === '[data-avatar-of]') return this.dataset.avatarOf !== undefined;
    const m = selector.match(/^([a-z]+)?(?:\.([\w-]+))?$/);
    if (!m) throw new Error(`FakeElement does not support the selector ${selector}`);
    return (!m[1] || this.tagName === m[1].toUpperCase()) && (!m[2] || this.classList.contains(m[2]));
  }
  querySelector(selector) { return this.descendants().find(e => e.matches(selector)) || null; }
  querySelectorAll(selector) { return this.descendants().filter(e => e.matches(selector)); }
}

/** Makes document.createElement in world w return FakeElements; returns the list of created ones. */
export function fakeDom(w) {
  const created = [];
  w.run('document').createElement = tag => { const e = new FakeElement(tag); created.push(e); return e; };
  return created;
}
