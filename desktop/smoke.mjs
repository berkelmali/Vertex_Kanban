// Smoke test for the built Windows app: starts it, drives both windows through the
// WebView2 DevTools protocol and checks the result with Windows itself.
//
//   npm run smoke                 builds the debug app under a test identity and runs it
//   npm run smoke -- --quiet      the same without the mouse and Win+D checks (a window still opens)
//   npm run smoke -- <path.exe>   any other build (close Vertex first: it shares the identity)
//
// It never touches your account or settings: the debug build gets its own identity (its own
// single-instance lock and settings), every run gets a fresh WebView2 profile, it signs in to
// the on-device demo company only, and it stops if it finds a cloud account signed in.
// It moves the mouse for a moment to drag a card, and presses Win+D twice (your windows hide and
// come back) to check the widget on the desktop: leave the mouse and keyboard alone while it runs.
// It opens one tab in your browser (a page on this computer) to check links; you can close it.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const TEST_IDENTITY = 'io.github.berkelmali.vertex.smoke';
const ARGS = process.argv.slice(2);
const QUIET = ARGS.includes('--quiet');
const GIVEN = ARGS.find(a => !a.startsWith('--'));
const OWN_BUILD = !GIVEN;
const EXE = resolve(GIVEN || join(HERE, 'src-tauri/target/debug/vertex-desktop.exe'));
const PORT = 9333;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (cond, label, detail = '') => {
  console.log(`  ${cond ? '✓' : '✗'} ${label}${cond || !detail ? '' : `\n      ${detail}`}`);
  if (!cond) failures++;
};

if (process.platform !== 'win32') { console.error('Windows only.'); process.exit(2); }

if (OWN_BUILD) {
  console.log(`Building the debug app as ${TEST_IDENTITY}…`);
  execFileSync(process.execPath, ['build-web.mjs'], { cwd: HERE, stdio: 'inherit' });
  execFileSync('cargo', ['build', '--manifest-path', 'src-tauri/Cargo.toml'], {
    cwd: HERE, stdio: 'inherit', env: { ...process.env, TAURI_CONFIG: JSON.stringify({ identifier: TEST_IDENTITY }) }
  });
}
if (!existsSync(EXE)) { console.error(`No app at ${EXE}.`); process.exit(2); }

const running = execFileSync('powershell', ['-NoProfile', '-Command',
  "Get-CimInstance Win32_Process -Filter \"Name='vertex-desktop.exe' or Name='Vertex.exe'\" | ForEach-Object { $_.ExecutablePath }"])
  .toString().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
if (running.some(p => resolve(p).toLowerCase() === EXE.toLowerCase())) {
  console.error('This build of Vertex is already running: close it (tray → Quit) and run again.');
  process.exit(2);
}
if (!OWN_BUILD && running.length) {
  console.error('Vertex is running: close it (tray → Quit). This build shares its identity, so it would only hand over to it.');
  process.exit(2);
}

/* ── DevTools protocol ── */
async function page(match, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const p = pages.find(x => x.type === 'page' && match(x.url));
      if (p) return p;
    } catch { /* not up yet */ }
    await sleep(300);
  }
  throw new Error('window did not appear');
}

async function connect(p) {
  const ws = new WebSocket(p.webSocketDebuggerUrl);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const evaluate = expression => new Promise((ok, fail) => {
    const i = ++id;
    waiting.set(i, m => {
      const r = m.result;
      if (r?.exceptionDetails) fail(new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      else ok(r?.result?.value);
    });
    ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  });
  return { evaluate, close: () => ws.close() };
}

async function until(fn, label, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(250);
  }
  throw new Error(`${label} (last: ${JSON.stringify(last)})`);
}

/* ── Win32: window layers and a real mouse drag ── */
const WIN32 = `
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Threading; using System.Runtime.InteropServices;
public static class VertexWin {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, IntPtr e);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  public struct POINT { public int X, Y; }
  public struct RECT { public int L, T, R, B; }

  // The widget's place among the windows: on top, its z-order next to the app window's, its owner,
  // and whether it is what you see (and click) at its centre.
  public static string Layer(uint pid) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    int i = 0, widget = -1, main = -1; bool top = false; IntPtr w = IntPtr.Zero;
    EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; var s = new StringBuilder(256); GetWindowText(h, s, 256);
      if (s.Length == 0) return true; uint p; GetWindowThreadProcessId(h, out p); var t = s.ToString();
      if (p == pid && t.StartsWith("Vertex ")) { widget = i; w = h; top = (GetWindowLong(h, -20) & 8) != 0; }
      if (p == pid && t == "Vertex") main = i;
      i++; return true; }, IntPtr.Zero);
    var owner = new StringBuilder(64); bool shown = false;
    if (w != IntPtr.Zero) {
      var o = GetWindow(w, 4); if (o != IntPtr.Zero) GetClassName(o, owner, 64);
      RECT r; GetWindowRect(w, out r);
      for (var k = WindowFromPoint(new POINT { X = (r.L + r.R) / 2, Y = (r.T + r.B) / 2 }); k != IntPtr.Zero; k = GetParent(k)) if (k == w) { shown = true; break; }
    }
    return "{\\"topmost\\":" + (top ? "true" : "false") + ",\\"widget\\":" + widget + ",\\"main\\":" + main
      + ",\\"owner\\":\\"" + owner + "\\",\\"shown\\":" + (shown ? "true" : "false") + "}";
  }

  // Win+D: Show desktop, or back to the windows.
  public static string ShowDesktop() {
    keybd_event(0x5B, 0, 0, IntPtr.Zero); keybd_event(0x44, 0, 0, IntPtr.Zero);
    keybd_event(0x44, 0, 2, IntPtr.Zero); keybd_event(0x5B, 0, 2, IntPtr.Zero);
    Thread.Sleep(1200);
    return "ok";
  }

  static IntPtr MainWindow(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; uint p; GetWindowThreadProcessId(h, out p);
      var s = new StringBuilder(64); GetWindowText(h, s, 64);
      if (p == pid && s.ToString() == "Vertex") { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }

  // Drags with the real mouse from one point of the app window's page to another (CSS pixels).
  public static string Drag(uint pid, double x1, double y1, double x2, double y2, double scale) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    var h = MainWindow(pid);
    if (h == IntPtr.Zero) return "no app window";
    SetWindowPos(h, new IntPtr(-1), 0, 0, 0, 0, 0x13); SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x13);
    var o = new POINT(); ClientToScreen(h, ref o);
    POINT back; GetCursorPos(out back);
    int ax = o.X + (int)(x1 * scale), ay = o.Y + (int)(y1 * scale), bx = o.X + (int)(x2 * scale), by = o.Y + (int)(y2 * scale);
    SetCursorPos(ax, ay); Thread.Sleep(150);
    mouse_event(0x0002, 0, 0, 0, IntPtr.Zero); Thread.Sleep(120);
    for (int i = 1; i <= 30; i++) { SetCursorPos(ax + (bx - ax) * i / 30, ay + (by - ay) * i / 30); mouse_event(0x0001, 0, 0, 0, IntPtr.Zero); Thread.Sleep(25); }
    Thread.Sleep(300);
    POINT at; GetCursorPos(out at);
    bool steady = Math.Abs(at.X - bx) <= 2 && Math.Abs(at.Y - by) <= 2;
    mouse_event(0x0004, 0, 0, 0, IntPtr.Zero); Thread.Sleep(200);
    SetCursorPos(back.X, back.Y);
    return steady ? "ok" : "the mouse was moved during the drag: run again without touching it";
  }
}
'@`;
const win32 = call => execFileSync('powershell', ['-NoProfile', '-Command', `& {${WIN32}\n${call}}`]).toString().trim();
const layer = pid => JSON.parse(win32(`[VertexWin]::Layer(${pid})`));
const drag = (pid, a, b, scale) => win32(`[VertexWin]::Drag(${pid}, ${a.x}, ${a.y}, ${b.x}, ${b.y}, ${scale})`);
let desktopShown = false;
const showDesktop = () => { desktopShown = !desktopShown; win32('[VertexWin]::ShowDesktop()'); };
const LAYER_OK = {
  top: z => z.topmost && !z.owner,
  normal: z => !z.topmost && !z.owner,
  desktop: z => !z.topmost && z.widget > z.main && z.owner === 'Progman'
};

/* ── Run ── */
const PROFILE = mkdtempSync(join(tmpdir(), 'vertex-smoke-'));
const ENV = { ...process.env, WEBVIEW2_USER_DATA_FOLDER: PROFILE };
const app = spawn(EXE, [], { env: { ...ENV, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
const stop = () => { try { execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } };

try {
  console.log(`Vertex desktop smoke test (${OWN_BUILD ? TEST_IDENTITY : EXE})`);
  // The first start after a build is slow (Windows scans the new exe).
  const main = await connect(await page(u => /^http:\/\/tauri\.localhost\/(#.*)?$/.test(u), 90000));
  check(await until(() => main.evaluate('!!window.__TAURI__ && !!document.getElementById("widgetBtn")'), 'bridge'), 'app window has the desktop bridge');
  check(readdirSync(PROFILE).length > 0, 'runs in a fresh WebView2 profile of its own');

  // Start-up is done when either the sign-in form or the board is showing, with no boot overlay.
  const ready = `!document.getElementById('bootOverlay').classList.contains('active')
    && (document.getElementById('authView').classList.contains('active') || document.getElementById('appView').classList.contains('active'))`;
  await until(() => main.evaluate(ready), 'the app did not finish starting', 20000);
  if (await main.evaluate('Backend.active !== "local" && !!AuthManager.getCurrentUser()')) {
    throw new Error('a cloud account is signed in: stopping without touching it');
  }
  if (!(await main.evaluate('!!AuthManager.getCurrentUser()'))) {
    await main.evaluate('document.getElementById("demoBtn").click()');
    await until(() => main.evaluate(`Backend.active === "local" && !!AuthManager.getCurrentUser() && ${ready}`), 'demo did not open', 20000);
  }
  check(await main.evaluate('Backend.active === "local" && !!AuthManager.getCurrentUser()'), 'signed in to the demo company on this device');

  // Drag a card to another column with the real mouse (Tauri's file-drop handler used to swallow the drop).
  const pick = !QUIET && await main.evaluate(`(async () => {
    for (const p of ProjectManager.getVisible()) {
      Router.go('board', p.id);
      await new Promise(r => setTimeout(r, 400));
      for (const card of document.querySelectorAll('.task-card[draggable="true"]')) {
        const task = TaskManager.getById(card.dataset.taskId);
        const target = [...document.querySelectorAll('.column')]
          .find(c => c.dataset.status !== task.status && PermissionGuard.canMoveTask(task, c.dataset.status));
        if (!target) continue;
        card.scrollIntoView({ block: 'center' });
        await new Promise(r => setTimeout(r, 200));
        const a = card.getBoundingClientRect(), b = target.getBoundingClientRect();
        return { id: task.id, from: task.status, to: target.dataset.status, scale: devicePixelRatio,
          a: { x: a.left + a.width / 2, y: a.top + 24 }, b: { x: b.left + b.width / 2, y: b.top + Math.min(b.height / 2, 200) } };
      }
    }
    return null;
  })()`);
  if (pick) {
    const status = `TaskManager.getById(${JSON.stringify(pick.id)}).status`;
    const dragged = drag(app.pid, pick.a, pick.b, pick.scale);
    const moved = await until(async () => (await main.evaluate(status)) === pick.to, 'card not moved', 3000).then(() => true, () => false);
    check(moved, `dragging a card from "${pick.from}" to "${pick.to}" moves it`, dragged === 'ok' ? `it is in "${await main.evaluate(status)}"` : dragged);
    if ((await main.evaluate(status)) !== pick.from) await main.evaluate(`TaskManager.moveTask(${JSON.stringify(pick.id)}, ${JSON.stringify(pick.from)}).ok`);
  } else if (!QUIET) {
    check(false, 'a demo board has a card that can be dragged');
  }

  // A link in a comment opens in your own browser: the page it asks for is served here.
  let visits = 0;
  const site = createServer((req, res) => {
    if (req.url === '/vertex-link') visits++;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }).end('<title>Vertex link check</title><p>Vertex opened this link in your browser. You can close this tab.');
  });
  await new Promise(done => site.listen(0, '127.0.0.1', done));
  const windows = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).filter(p => p.type === 'page').length;
  const windowsBefore = await windows();
  const linked = await main.evaluate(`(() => {
    const task = TaskManager.getAll().find(t => PermissionGuard.canComment(t));
    TaskManager.addComment(task.id, 'See http://127.0.0.1:${site.address().port}/vertex-link.');
    ModalController.openDetailModal(task.id);
    const link = [...document.querySelectorAll('#detailBody a.text-link')].pop();
    if (link) link.click();
    return !!link;
  })()`);
  const visited = await until(() => visits > 0, 'no visit', 20000).then(() => true, () => false);
  check(linked && visited, 'a link in a comment opens in your browser', linked ? 'the browser did not ask for the page' : 'the comment has no link');
  check(visits <= 1 && (await windows()) === windowsBefore, 'once, and not in a window of the app');
  await main.evaluate('ModalController.closeDetailModal()');
  site.closeAllConnections();
  site.close();

  // A time block today, so the widget has something to tick (the demo company starts without one).
  await main.evaluate(`(() => {
    const today = Utils.dayStr();
    if (PersonalPlanner.getPlan(today).blocks.length) return;
    const task = TaskManager.getAll().find(t => t.status !== 'done');
    if (task) PersonalPlanner.addTaskToDay(task.id, today, 9, { silent: true });
  })()`);

  if (!(await main.evaluate('document.getElementById("widgetBtn").getAttribute("aria-pressed") === "true"'))) {
    await main.evaluate('document.getElementById("widgetBtn").click()');
  }
  const widget = await connect(await page(u => u.endsWith('/desktop/widget.html')));
  // Ready once its script has shown the feed (the tabs are in the HTML before the script runs).
  const name = await main.evaluate('AuthManager.getCurrentUser().name');
  const heading = () => widget.evaluate('document.querySelector(".w-heading").innerText');
  const shown = await until(async () => (await heading()).includes(name), 'widget did not show the day', 15000).then(() => true, () => false);
  check(shown, `widget shows ${name}'s day`, await heading());

  // Tick a block in the widget: the plan in the app window follows, then the widget confirms.
  const box = await until(() => widget.evaluate('(() => { const b = document.querySelector("input[data-block]"); return b && { id: b.dataset.block, date: b.dataset.date, done: b.checked }; })()'), 'no block', 5000).catch(() => null);
  check(!!box, 'the widget lists today\'s time block');
  if (box) {
    const doneInApp = `PersonalPlanner.getPlan(${JSON.stringify(box.date)}).blocks.find(b => b.id === ${JSON.stringify(box.id)}).done`;
    const flip = `document.querySelector('input[data-block="${box.id}"]').click()`;
    await widget.evaluate(flip);
    check(await until(async () => (await main.evaluate(`!!${doneInApp}`)) === !box.done, 'plan did not change').catch(() => false), 'ticking in the widget updates the day plan');
    await widget.evaluate(flip);
    check(await until(async () => (await main.evaluate(`!!${doneInApp}`)) === box.done, 'tick not undone').catch(() => false), 'unticking puts it back');
  }

  // Quick add: widget → Rust → app → the reply back in the widget; then a refusal by Rust.
  const title = `Smoke ${Date.now()}`;
  const add = text => widget.evaluate(`(() => { const t = document.getElementById('wText'); t.value = ${JSON.stringify(text)}; t.form.requestSubmit(); })()`);
  const note = () => widget.evaluate('document.getElementById("wNote").textContent');
  await add(`${title} !high`);
  const added = await until(async () => (await note()).startsWith('Added to'), 'no reply', 9000).then(() => true, () => false);
  check(added && await widget.evaluate('document.getElementById("wText").value === ""'), 'quick add in the widget is confirmed', await note());
  const made = await main.evaluate(`(() => { const t = TaskManager.getAll().filter(t => t.title === ${JSON.stringify(title)});
    return t.length === 1 && t[0].priority === 'high' && t[0].dueDate === Utils.dayStr() && ProjectManager.getPersonal().some(p => p.id === t[0].projectId); })()`);
  check(made, 'the task is once on your own board, due today');
  check(await until(() => widget.evaluate(`document.getElementById('wBody').innerText.includes(${JSON.stringify(title)})`), 'not listed').catch(() => false), 'and the widget lists it');
  const refused = await widget.evaluate(`window.__TAURI__.core.invoke('widget_action', { action: { kind: 'quick-add', requestId: 'x', day: Utils_day(), text: 'a'.repeat(241) } }).then(() => false, () => true)`.replace('Utils_day()', JSON.stringify(await main.evaluate('Utils.dayStr()'))));
  check(refused, 'Rust refuses a task text over the limit');

  // The widget follows the theme chosen in the app.
  for (const theme of ['dark', 'light']) {
    await main.evaluate(`Theme.set('${theme}')`);
    check(await until(() => widget.evaluate(`document.documentElement.dataset.theme === '${theme}'`), 'theme', 4000).catch(() => false), `the widget follows the app to the ${theme} theme`);
  }

  // W in the app window hides the widget and shows it again.
  const isOpen = () => main.evaluate('localStorage.getItem("vertex_widget_open") === "1"');
  const pressW = () => main.evaluate('document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true }))');
  await pressW();
  const hidden = await until(async () => !(await isOpen()), 'hide', 4000).catch(() => false);
  await pressW();
  check(hidden && await until(isOpen, 'show', 4000).catch(() => false), 'W hides the widget and shows it again');

  // Pin modes, read back from Windows.
  const startMode = await widget.evaluate('localStorage.getItem("vertex_widget_mode") || "top"');
  const clickMode = () => widget.evaluate('(document.getElementById("wMode").click(), localStorage.getItem("vertex_widget_mode"))');
  const settled = async mode => until(() => LAYER_OK[mode](layer(app.pid)), `${mode} layer`, 4000).then(() => true, () => false);
  for (let i = 0; i < 6; i++) {
    const mode = await clickMode();
    check(await settled(mode), `pin mode "${mode}" is applied by Windows`, JSON.stringify(layer(app.pid)));
  }
  // Rapid clicks: the last one wins.
  let last;
  for (let i = 0; i < 5; i++) last = await clickMode();
  check(await settled(last), `five quick clicks end in "${last}"`, JSON.stringify(layer(app.pid)));

  // On the desktop, the widget stays when Win+D shows the desktop, and goes back behind the windows after.
  if (!QUIET) {
    while ((await widget.evaluate('localStorage.getItem("vertex_widget_mode")')) !== 'desktop') await clickMode();
    await settled('desktop');
    showDesktop();
    const onDesktop = layer(app.pid);
    check(onDesktop.shown, 'on the desktop, the widget stays visible on Win+D', JSON.stringify(onDesktop));
    showDesktop();
    const back = await until(() => { const z = layer(app.pid); return LAYER_OK.desktop(z) && z; }, 'behind', 4000).catch(() => layer(app.pid));
    check(LAYER_OK.desktop(back), 'and goes back behind the windows when they return', JSON.stringify(back));
  }
  while ((await widget.evaluate('localStorage.getItem("vertex_widget_mode")')) !== startMode) await clickMode();
  await settled(startMode);

  // Opening Vertex again hands over to the running app and exits.
  const second = spawn(EXE, [], { env: ENV, stdio: 'ignore' });
  const exited = await Promise.race([new Promise(r => second.on('exit', code => r(code === 0))), sleep(8000).then(() => false)]);
  if (!exited) try { execFileSync('taskkill', ['/PID', String(second.pid), '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
  check(exited, 'a second launch exits and leaves one Vertex running');
  check(app.exitCode === null, 'the first Vertex is still running');

  widget.close();
  main.close();
} catch (e) {
  check(false, 'smoke test ran to the end', e.message);
} finally {
  if (desktopShown) showDesktop(); // never leave your windows hidden
  stop();
  await sleep(1500); // WebView2 lets go of the profile
  try { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* left in %TEMP% */ }
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
