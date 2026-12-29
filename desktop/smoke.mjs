// Smoke test for the built Windows app: starts it, drives its windows through the
// WebView2 DevTools protocol and checks the result with Windows itself.
//
//   npm run smoke                 builds the debug app under a test identity and runs it
//   npm run smoke -- --quiet      the same without the mouse and Win+D checks (windows and menus still come to the front)
//   npm run smoke -- <path.exe>   any other build (close Vertex first: it shares the identity)
//
// It never touches your account or settings: the debug build gets its own identity (its own
// single-instance lock and settings), every run gets a fresh WebView2 profile, it signs in to
// the on-device demo company only, and it stops if it finds a cloud account signed in.
// It moves the mouse for a moment to drag a card, and presses Win+D twice (your windows hide and
// come back) to check the widget on the desktop: leave the mouse and keyboard alone while it runs.
// That goes for --quiet too: a key or click of yours can land in a menu it has open.
// It opens one tab in your browser (a page on this computer) to check links; you can close it.

import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
// One identity per checkout: with a shared one, a test running in another checkout would be handed this one's app.
const TEST_IDENTITY = `io.github.berkelmali.vertex.smoke-${createHash('sha256').update(HERE.toLowerCase()).digest('hex').slice(0, 8)}`;
const ARGS = process.argv.slice(2);
const QUIET = ARGS.includes('--quiet');
const GIVEN = ARGS.find(a => !a.startsWith('--'));
const OWN_BUILD = !GIVEN;
const EXE = resolve(GIVEN || join(HERE, 'src-tauri/target/debug/vertex-desktop.exe'));
// Any free port, for the same reason.
const PORT = await new Promise((done, fail) => {
  const probe = createServer().on('error', fail).listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});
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
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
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
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint kind);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern void SwitchToThisWindow(IntPtr h, bool alt);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetMenuItemCount(IntPtr m);
  [DllImport("user32.dll")] static extern uint GetMenuState(IntPtr m, uint item, uint f);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetMenuString(IntPtr m, uint item, StringBuilder s, int n, uint f);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  public struct POINT { public int X, Y; }
  public struct RECT { public int L, T, R, B; }

  // The place among the windows of the widget with this in its title: on top, its z-order next to the app window's, its owner,
  // and whether it is what you see (and click) at the point nearest its centre that no widget of another Vertex covers: an
  // installed Vertex may have its own on the desktop, in the same corner. cover: what is there instead, when it is not.
  public static string Layer(uint pid, string name) {
    SetThreadDpiAwarenessContext(new IntPtr(-4));
    int i = 0, widget = -1, main = -1; bool top = false; IntPtr w = IntPtr.Zero;
    EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; var s = new StringBuilder(256); GetWindowText(h, s, 256);
      if (s.Length == 0) return true; uint p; GetWindowThreadProcessId(h, out p); var t = s.ToString();
      if (p == pid && t.StartsWith("Vertex ") && t.Contains(name)) { widget = i; w = h; top = (GetWindowLong(h, -20) & 8) != 0; }
      if (p == pid && t == "Vertex") main = i;
      i++; return true; }, IntPtr.Zero);
    var owner = new StringBuilder(64); bool shown = false; string cover = "";
    if (w != IntPtr.Zero) {
      var o = GetWindow(w, 4); if (o != IntPtr.Zero) GetClassName(o, owner, 64);
      RECT r; GetWindowRect(w, out r);
      cover = "only widgets of another Vertex"; double nearest = double.MaxValue;
      for (int c = 1; c < 10; c++) for (int d = 1; d < 10; d++) {
        double far = (c - 5) * (c - 5) + (d - 5) * (d - 5);
        if (far >= nearest) continue;
        var k = GetAncestor(WindowFromPoint(new POINT { X = r.L + (r.R - r.L) * c / 10, Y = r.T + (r.B - r.T) * d / 10 }), 2);
        uint p; GetWindowThreadProcessId(k, out p); var s = new StringBuilder(256); GetWindowText(k, s, 256);
        string from = ""; try { from = System.Diagnostics.Process.GetProcessById((int)p).ProcessName; } catch { }
        if (p != pid && from.ToLower().StartsWith("vertex") && s.ToString().StartsWith("Vertex ")) continue;
        nearest = far; shown = k == w; cover = shown ? "" : from;
      }
    }
    return "{\\"topmost\\":" + (top ? "true" : "false") + ",\\"widget\\":" + widget + ",\\"main\\":" + main
      + ",\\"owner\\":\\"" + owner + "\\",\\"shown\\":" + (shown ? "true" : "false") + ",\\"cover\\":\\"" + cover + "\\"}";
  }

  // The menus open in the app, the innermost first.
  static System.Collections.Generic.List<IntPtr> Menus(uint pid) {
    var found = new System.Collections.Generic.List<IntPtr>();
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p != pid || !IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64); if (c.ToString() == "#32768") found.Add(h); return true; }, IntPtr.Zero);
    return found;
  }

  // The item that is highlighted in a menu; empty when none is.
  static string Highlighted(IntPtr menu) {
    var m = SendMessage(menu, 0x01E1, IntPtr.Zero, IntPtr.Zero);
    for (uint i = 0; i < GetMenuItemCount(m); i++) {
      var state = GetMenuState(m, i, 0x400);
      if (state == 0xFFFFFFFF || (state & 0x80) == 0) continue;
      var s = new StringBuilder(256); GetMenuString(m, i, s, 256, 0x400); return s.ToString();
    }
    return "";
  }

  static IntPtr Widget(uint pid, string name) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p != pid || !IsWindowVisible(h)) return true;
      var s = new StringBuilder(256); GetWindowText(h, s, 256); if (s.ToString().StartsWith("Vertex ") && s.ToString().Contains(name)) found = h; return true; }, IntPtr.Zero);
    return found;
  }

  // As a right-click leaves things: no other menu open, and the widget in front. Windows closes the menu of an app that is
  // not in front, or leaves it open for good, and then the next choice would land in that one.
  public static void Front(uint pid, string name) {
    var widget = Widget(pid, name); if (widget == IntPtr.Zero) return;
    for (int i = 0; i < 40 && Menus(pid).Count > 0; i++) { PostMessage(widget, 0x0100, new IntPtr(0x1B), IntPtr.Zero); PostMessage(widget, 0x0101, new IntPtr(0x1B), IntPtr.Zero); Thread.Sleep(100); }
    SwitchToThisWindow(widget, true);
    for (int i = 0; i < 20 && GetForegroundWindow() != widget; i++) Thread.Sleep(50);
  }

  // Chooses "Colour>Purple" in the menu that opens for the widget with name in its title, with keys sent to that window only.
  // It reads which item is highlighted: a mouse that happens to be over the menu moves that too. "ok", or what went wrong.
  public static string Menu(uint pid, string name, string path) {
    var owner = Widget(pid, name);
    if (owner == IntPtr.Zero) return "no widget named " + name;
    Action<int> press = k => { PostMessage(owner, 0x0100, new IntPtr(k), IntPtr.Zero); PostMessage(owner, 0x0101, new IntPtr(k), IntPtr.Zero); };
    for (int i = 0; i < 150 && Menus(pid).Count == 0; i++) Thread.Sleep(100);
    if (Menus(pid).Count == 0) return "no menu opened";
    var labels = path.Split('>');
    for (int depth = 0; depth < labels.Length; depth++) {
      for (int i = 0; i < 100 && Menus(pid).Count == depth; i++) Thread.Sleep(50);
      bool there = false;
      for (int i = 0; i < 40 && !there; i++) {
        var open = Menus(pid);
        if (open.Count == 0) return "the menu closed before " + labels[depth];
        var now = Highlighted(open[0]);
        if (open.Count > depth && now == labels[depth]) { there = true; break; }
        press(0x28);
        for (int j = 0; j < 40; j++) { Thread.Sleep(25); open = Menus(pid); if (open.Count == 0 || Highlighted(open[0]) != now) break; }
      }
      if (!there) return "no " + labels[depth] + " in the menu";
      press(depth == labels.Length - 1 ? 0x0D : 0x27);
    }
    return "ok";
  }

  // Quit Vertex, the last item of the tray menu: a right-click as Windows reports it to the tray icon's window, then Up and Enter.
  public static string Quit(uint pid) {
    IntPtr tray = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p != pid) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64); if (c.ToString() == "tray_icon_app") { tray = h; return false; } return true; }, IntPtr.Zero);
    if (tray == IntPtr.Zero) return "no tray icon";
    PostMessage(tray, 6002, IntPtr.Zero, new IntPtr(0x0205));
    Thread.Sleep(700);
    foreach (var k in new[] { 0x26, 0x0D }) { PostMessage(tray, 0x0100, new IntPtr(k), IntPtr.Zero); PostMessage(tray, 0x0101, new IntPtr(k), IntPtr.Zero); Thread.Sleep(150); }
    return "ok";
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
// Compiled once: PowerShell takes seconds to compile it, and it is asked dozens of times.
const TOOLS = mkdtempSync(join(tmpdir(), 'vertex-smoke-tools-'));
const DLL = join(TOOLS, 'win.dll');
execFileSync('powershell', ['-NoProfile', '-Command', `& {${WIN32} -OutputAssembly '${DLL}'}`]);
const win32Args = call => ['-NoProfile', '-Command', `Add-Type -Path '${DLL}'; ${call}`];
const win32 = call => execFileSync('powershell', win32Args(call)).toString().trim();
/** Starts watching for a widget's menu, opens it once the watcher is ready, and chooses an item by name: "ok", or what went wrong. */
const chooseOnce = (pid, name, path, open) => new Promise((done, fail) => {
  const watcher = spawn('powershell', win32Args(`[VertexWin]::Front(${pid}, '${name}'); [Console]::Out.WriteLine('ready'); [VertexWin]::Menu(${pid}, '${name}', '${path}')`), { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  watcher.stdout.on('data', d => { if (!out) open(); out += d; });
  watcher.on('exit', () => done(out.trim().split(/\r?\n/)[1] || 'no answer'));
  watcher.on('error', fail);
});
/** Another window that comes forward closes the menu, as it would for you: then it is opened again, and the output says so. */
async function choose(...args) {
  for (let tries = 1; ; tries++) {
    const said = await chooseOnce(...args);
    if (tries === 3 || !/^(no menu opened|the menu closed)/.test(said)) return said;
    console.log(`      menu of "${args[1]}": ${said}, trying again`);
  }
}
const DAY = 'Today', NEXT = 'Up next'; // in the titles of the two widgets used here
const layer = (pid, name = DAY) => JSON.parse(win32(`[VertexWin]::Layer(${pid}, '${name}')`));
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
// The test identity starts every run without widget settings. Another build keeps yours: they are put back at the end.
const forget = () => {
  if (OWN_BUILD) for (const home of [process.env.APPDATA, process.env.LOCALAPPDATA]) rmSync(join(home, TEST_IDENTITY), { recursive: true, force: true });
};
forget();
const ENV = { ...process.env, WEBVIEW2_USER_DATA_FOLDER: PROFILE };
const launch = () => spawn(EXE, [], { env: { ...ENV, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
let app = launch();
/** The WebView2 processes of this run's profile. They outlive the app by some seconds and keep the profile busy: a start before they end fails. */
const webviews = () => execFileSync('powershell', ['-NoProfile', '-Command',
  `Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -like '*${basename(PROFILE)}*' } | ForEach-Object { $_.ProcessId }`]).toString().split(/\s+/).filter(Boolean);
/** Quits as you would, from the tray menu, and waits until the profile is free. */
async function quit() {
  const said = win32(`[VertexWin]::Quit(${app.pid})`);
  const ended = await until(() => app.exitCode !== null, 'quit', 15000).then(() => true, () => false);
  check(ended && app.exitCode === 0, '"Quit Vertex" in the tray menu ends the app', `${said}, exit code ${app.exitCode}`);
  await until(() => !webviews().length, 'WebView2 did not let go of the profile within 90 seconds', 90000);
}
/** Ends everything, whatever state it is in. */
async function stop() {
  try { execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
  for (let i = 0; i < 10; i++) {
    const left = webviews();
    if (!left.length) return;
    left.forEach(pid => { try { execFileSync('taskkill', ['/PID', pid, '/F'], { stdio: 'ignore' }); } catch { /* gone */ } });
    await sleep(500);
  }
}

try {
  console.log(`Vertex desktop smoke test (${OWN_BUILD ? TEST_IDENTITY : EXE})`);
  // The first start after a build is slow (Windows scans the new exe).
  const isMain = u => /^http:\/\/tauri\.localhost\/(#.*)?$/.test(u);
  const isWidget = u => u.endsWith('/desktop/widget.html');
  let main = await connect(await page(isMain, 90000));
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

  // A time block and a Top 3 item today, so the widget has something to tick (the demo company starts without).
  await main.evaluate(`(() => {
    const today = Utils.dayStr();
    const plan = PersonalPlanner.getPlan(today);
    if (!plan.top.some(Boolean)) DataStore.put('plans', { ...plan, top: [null, { text: 'Smoke: "Top" & 3', taskId: null, done: false }, null] });
    if (PersonalPlanner.getPlan(today).blocks.length) return;
    const task = TaskManager.getAll().find(t => t.status !== 'done');
    if (task) PersonalPlanner.addTaskToDay(task.id, today, 9, { silent: true });
  })()`);

  if (!(await main.evaluate('document.getElementById("widgetBtn").getAttribute("aria-pressed") === "true"'))) {
    await main.evaluate('document.getElementById("widgetBtn").click()');
  }
  // The window is there before its page is: wait until the page's script has run and drawn. All widgets have the same address.
  const widgetPages = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).filter(p => p.type === 'page' && isWidget(p.url));
  const openWidget = (kind = 'day') => until(async () => {
    for (const p of await widgetPages()) {
      const w = await connect(p);
      const is = await w.evaluate(`!!document.documentElement.dataset.view && window.__TAURI__.core.invoke('widget_settings').then(s => s.kind)`).catch(() => null);
      if (is === kind) return w;
      w.close();
    }
    return null;
  }, `the ${kind} widget did not start`, 20000);
  let widget = await openWidget();
  const settings = () => widget.evaluate(`window.__TAURI__.core.invoke('widget_settings')`);
  const configure = change => widget.evaluate(`window.__TAURI__.core.invoke('widget_configure', { change: ${JSON.stringify(change)} })`);
  const before = await settings();
  await configure({ size: 'large', board: '', show: { focus: true, schedule: true, due: true } });
  // Ready once its script has shown the feed.
  const shown = await until(() => widget.evaluate('document.getElementById("wTitle").textContent.startsWith("Today · ") && !!document.querySelector("#wBody .w-item")'), 'widget did not show the day', 15000).then(() => true, () => false);
  check(shown, 'the widget shows today', await widget.evaluate('document.getElementById("widget").innerText'));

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

  // The same for the Top 3; its title travels along and has to match.
  const star = await widget.evaluate('(() => { const b = document.querySelector("input[data-focus]"); if (!b) return null; b.click(); return { slot: Number(b.dataset.focus), date: b.dataset.date, done: b.checked }; })()');
  const starInApp = star && `!!PersonalPlanner.getPlan(${JSON.stringify(star.date)}).top[${star.slot}].done`;
  check(star && await until(async () => (await main.evaluate(starInApp)) === star.done, 'Top 3 not ticked').catch(() => false), 'ticking a Top 3 item in the widget updates the day plan');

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
  check(await until(() => widget.evaluate(`document.getElementById('wBody').textContent.includes(${JSON.stringify(title)})`), 'not listed').catch(() => false), 'and the widget lists it');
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

  // The sizes a Day widget offers, and the layout that goes with each; the widget stays on its screen.
  for (const [size, w, h, look] of [['medium', 356, 170, 'medium'], ['large', 356, 372, 'large']]) {
    await configure({ size });
    const now = () => widget.evaluate('({ w: innerWidth, h: innerHeight, look: document.documentElement.dataset.layout, inside: screenX >= screen.availLeft && screenX + outerWidth <= screen.availLeft + screen.availWidth + 1 })');
    const fits = await until(async () => { const n = await now(); return Math.abs(n.w - w) <= 1 && Math.abs(n.h - h) <= 1 && n.look === look && n.inside; }, 'size', 4000).then(() => true, () => false);
    check(fits, `size "${size}" gives ${w}×${h} and its own layout`, JSON.stringify(await now()));
  }

  // The native menu, used with keys sent to the widget's own window.
  await configure({ colour: 'teal' });
  const openMenu = w => () => w.evaluate(`void window.__TAURI__.core.invoke('widget_menu', { x: 20, y: 20 })`);
  const chosen = await choose(app.pid, DAY, 'Colour>Purple', openMenu(widget));
  check(chosen === 'ok', 'the widget has a native menu', chosen);
  check(await until(async () => (await settings()).colour === 'purple' && await widget.evaluate('document.documentElement.dataset.colour === "purple"'), 'colour', 4000).catch(() => false), 'a choice in it changes the widget', JSON.stringify(await settings()));
  const refusedSetting = await widget.evaluate(`window.__TAURI__.core.invoke('widget_configure', { change: { size: 'small' } }).then(() => false, () => true)`);
  check(refusedSetting, 'Rust refuses a setting it does not offer');

  // A second widget from the same menu. Not on another build, whose widgets are yours.
  const lookOf = w => w.evaluate('[document.documentElement.dataset.view, document.documentElement.dataset.colour, innerWidth, innerHeight].join()');
  /** To the pixel: a screen at 125% cannot show every size exactly. */
  const looks = async (w, view, colour, width, height) => {
    const [v, c, x, y] = (await lookOf(w)).split(',');
    return v === view && c === colour && Math.abs(x - width) <= 1 && Math.abs(y - height) <= 1;
  };
  const placeOf = w => w.evaluate('({ x: screenX, y: screenY, w: outerWidth, h: outerHeight })');
  const apart = (a, b) => a.x + a.w <= b.x + 1 || b.x + b.w <= a.x + 1 || a.y + a.h <= b.y + 1 || b.y + b.h <= a.y + 1;
  const addSecond = async () => {
    const said = await choose(app.pid, DAY, 'Add widget>Up next', openMenu(widget));
    if (said !== 'ok') { console.log(`      menu: ${said}`); return null; }
    return openWidget('next').catch(() => null);
  };
  const setSecond = change => second.evaluate(`window.__TAURI__.core.invoke('widget_configure', { change: ${JSON.stringify(change)} })`);
  let second = OWN_BUILD ? await addSecond() : null;
  if (OWN_BUILD) {
    check(!!second, '"Add widget" in the menu adds a second widget');
    check(await until(() => looks(second, 'next', 'purple', 170, 170), 'look', 5000).catch(() => false), 'it shows what is up next, small and in the colour of the first', await lookOf(second));
    check(await until(() => second.evaluate('!!document.querySelector("#wBody .w-next")'), 'feed', 5000).catch(() => false), 'and gets the same feed', await second.evaluate('document.getElementById("widget").innerText'));
    const [one, two] = [await placeOf(widget), await placeOf(second)];
    check(apart(one, two), 'it does not cover the first one', JSON.stringify([one, two]));
    await setSecond({ colour: 'blue' });
    await until(async () => (await lookOf(second)).includes('blue'), 'blue', 4000).catch(() => {});
    check((await lookOf(second)).includes('blue') && (await lookOf(widget)).includes('purple'), 'a colour chosen for one leaves the other alone', `${await lookOf(widget)} / ${await lookOf(second)}`);
    const seen = () => [DAY, NEXT].map(name => layer(app.pid, name).widget >= 0).join();
    await pressW();
    const gone = await until(() => seen() === 'false,false', 'hide both', 5000).catch(() => false);
    await pressW();
    check(gone && await until(() => seen() === 'true,true', 'show both', 5000).catch(() => false), 'W hides both and shows both again', seen());
  }

  // Positions (P), read back from Windows.
  const MODES = ['top', 'desktop', 'normal'];
  const after = (mode, n = 1) => MODES[(MODES.indexOf(mode) + n) % 3];
  const pressP = () => widget.evaluate('document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "p", bubbles: true }))');
  const settled = async (mode, name = DAY) => until(() => LAYER_OK[mode](layer(app.pid, name)), `${mode} layer`, 4000).then(() => true, () => false);
  const isMode = mode => until(async () => (await settings()).mode === mode, mode, 4000).then(() => true, () => false);
  for (let i = 0; i < 6; i++) {
    const mode = after((await settings()).mode);
    await pressP();
    check(await isMode(mode) && await settled(mode), `position "${mode}" is applied by Windows`, JSON.stringify(layer(app.pid)));
  }
  // Rapid presses: the last one wins.
  const last = after((await settings()).mode, 5);
  for (let i = 0; i < 5; i++) await pressP();
  check(await isMode(last) && await settled(last), `five quick presses end in "${last}"`, JSON.stringify(layer(app.pid)));

  if (second) {
    await setSecond({ mode: 'top' });
    await configure({ mode: 'desktop' });
    check(await settled('top', NEXT) && await settled('desktop'), 'one widget is on top while the other is on the desktop', JSON.stringify([layer(app.pid), layer(app.pid, NEXT)]));
    await setSecond({ mode: 'desktop' });
    check(await settled('desktop', NEXT) && await settled('desktop'), 'then both are on the desktop', JSON.stringify([layer(app.pid), layer(app.pid, NEXT)]));
  }

  // On the desktop, a widget stays when Win+D shows the desktop, and goes back behind the windows after.
  if (!QUIET) {
    await configure({ mode: 'desktop' });
    await settled('desktop');
    showDesktop();
    const layers = () => (second ? [DAY, NEXT] : [DAY]).map(name => layer(app.pid, name));
    const onDesktop = layers();
    check(onDesktop.every(z => z.shown), 'on the desktop, every widget stays visible on Win+D', JSON.stringify(onDesktop));
    showDesktop();
    const back = await until(() => layers().every(LAYER_OK.desktop), 'behind', 4000).catch(() => false);
    check(back, 'and goes back behind the windows when they return', JSON.stringify(layers()));
  }

  // Opening Vertex again hands over to the running app and exits.
  const again = spawn(EXE, [], { env: ENV, stdio: 'ignore' });
  const exited = await Promise.race([new Promise(r => again.on('exit', code => r(code === 0))), sleep(8000).then(() => false)]);
  if (!exited) try { execFileSync('taskkill', ['/PID', String(again.pid), '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
  check(exited, 'a second launch exits and leaves one Vertex running');
  check(app.exitCode === null, 'the first Vertex is still running');

  // After a restart each widget is set up as you left it, in its place among the windows.
  await configure({ mode: 'desktop', colour: 'amber', opacity: 85 });
  let left = null;
  if (second) {
    await setSecond({ size: 'medium' });
    await until(() => looks(second, 'next', 'blue', 356, 170), 'medium', 4000).catch(() => {});
    left = await placeOf(second);
    second.close();
  }
  widget.close();
  main.close();
  await quit();
  app = launch();
  main = await connect(await page(isMain, 60000));
  await until(() => main.evaluate(`!!document.getElementById("widgetBtn") && ${ready}`), 'the app did not start again', 20000);
  if (!(await main.evaluate('document.getElementById("widgetBtn").getAttribute("aria-pressed") === "true"'))) await main.evaluate('document.getElementById("widgetBtn").click()');
  widget = await openWidget();
  const look = () => widget.evaluate('[document.documentElement.dataset.colour, document.documentElement.dataset.opacity].join()');
  check(await until(async () => (await look()) === 'amber,85', 'look', 8000).catch(() => false), 'colour and opacity are kept after a restart', await look());
  check(await settled('desktop'), 'and so is the position', JSON.stringify(layer(app.pid)));

  if (left) {
    second = await openWidget('next').catch(() => null);
    check(!!second, 'the second widget is back too');
    const same = async () => await looks(second, 'next', 'blue', 356, 170) && JSON.stringify(await placeOf(second)) === JSON.stringify(left);
    check(await until(same, 'same', 5000).catch(() => false), 'where it was, with its own size and colour', `${await lookOf(second)} ${JSON.stringify([left, await placeOf(second)])}`);
    check(await settled('desktop', NEXT), 'and in its position', JSON.stringify(layer(app.pid, NEXT)));

    // One added after a removal starts afresh, though it gets the same window name.
    const only = async () => (await widgetPages()).length === 1 && layer(app.pid, NEXT).widget < 0;
    const removed = await choose(app.pid, NEXT, 'Remove this widget', openMenu(second));
    check(await until(only, 'removed', 6000).catch(() => false), '"Remove this widget" closes it and leaves the other', `menu: ${removed}, ${JSON.stringify(layer(app.pid, NEXT))}`);
    const kept = await widget.evaluate(`window.__TAURI__.core.invoke('widget_settings').then(s => s.kind + s.colour)`);
    check(kept === 'dayamber' && layer(app.pid).widget >= 0, 'the first one is as it was', kept);
    second = await addSecond();
    check(second && await until(async () => await looks(second, 'next', 'amber', 170, 170) && apart(await placeOf(widget), await placeOf(second)), 'afresh', 5000).catch(() => false),
      'one added again starts small, next to the first', second ? `${await lookOf(second)} ${JSON.stringify([await placeOf(widget), await placeOf(second)])}` : 'it did not open');
    if (second) second.close();
  }

  await configure({ mode: before.mode, colour: before.colour, opacity: before.opacity, board: before.board || '', show: before.show });
  widget.close();
  main.close();
} catch (e) {
  check(false, 'smoke test ran to the end', e.message);
} finally {
  if (desktopShown) showDesktop(); // never leave your windows hidden
  await stop();
  try { forget(); } catch { /* removed by the next run */ }
  try { rmSync(TOOLS, { recursive: true, force: true }); } catch { /* left in %TEMP% */ }
  try { rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* left in %TEMP% */ }
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
