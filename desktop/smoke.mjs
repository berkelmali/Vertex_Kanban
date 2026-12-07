// Smoke test for the built Windows app: starts it, drives both windows through the
// WebView2 DevTools protocol and checks the widget's window layer with Win32 itself.
//
//   npm run smoke                 (debug build: cargo build in src-tauri first)
//   npm run smoke -- <path.exe>   (any other build)
//
// It uses the on-device demo company, never a cloud account, and puts the widget's
// tick and pin mode back as they were. Close Vertex before running it.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const EXE = process.argv[2] || fileURLToPath(new URL('./src-tauri/target/debug/vertex-desktop.exe', import.meta.url));
const PORT = 9333;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (cond, label, detail = '') => {
  console.log(`  ${cond ? '✓' : '✗'} ${label}${cond || !detail ? '' : `\n      ${detail}`}`);
  if (!cond) failures++;
};

if (process.platform !== 'win32') { console.error('Windows only.'); process.exit(2); }
if (!existsSync(EXE)) { console.error(`No app at ${EXE}: run cargo build in desktop/src-tauri first.`); process.exit(2); }
if (execFileSync('tasklist', ['/FI', 'IMAGENAME eq vertex-desktop.exe']).toString().includes('vertex-desktop.exe')) {
  console.error('Vertex is running: close it (tray → Quit) and run again.');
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
    ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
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

/* ── Win32: the widget's layer, read from Windows ── */
const PS = `
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class VertexZ {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  public static string Of(uint pid) {
    int i = 0, widget = -1, main = -1; bool top = false;
    EnumWindows((h, l) => { if (!IsWindowVisible(h)) return true; var s = new StringBuilder(256); GetWindowText(h, s, 256);
      if (s.Length == 0) return true; uint p; GetWindowThreadProcessId(h, out p); var t = s.ToString();
      if (p == pid && t.StartsWith("Vertex ")) { widget = i; top = (GetWindowLong(h, -20) & 8) != 0; }
      if (p == pid && t == "Vertex") main = i;
      i++; return true; }, IntPtr.Zero);
    return "{\\"topmost\\":" + (top ? "true" : "false") + ",\\"widget\\":" + widget + ",\\"main\\":" + main + "}";
  }
}
'@
[VertexZ]::Of([uint32]$args[0])`;
const layer = pid => JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', `& {${PS}} ${pid}`]).toString().trim());
const LAYER_OK = {
  top: z => z.topmost,
  normal: z => !z.topmost,
  desktop: z => !z.topmost && z.widget > z.main
};

/* ── Run ── */
const app = spawn(EXE, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}` }, stdio: 'ignore' });
const stop = () => { try { execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } };

try {
  console.log('Vertex desktop smoke test');
  // The first start after a build is slow (Windows scans the new exe).
  const main = await connect(await page(u => /^http:\/\/tauri\.localhost\/(#.*)?$/.test(u), 90000));
  check(await until(() => main.evaluate('!!window.__TAURI__ && !!document.getElementById("widgetBtn")'), 'bridge'), 'app window has the desktop bridge');

  // Start-up is done when either the sign-in form or the board is showing, with no boot overlay.
  const ready = `!document.getElementById('bootOverlay').classList.contains('active')
    && (document.getElementById('authView').classList.contains('active') || document.getElementById('appView').classList.contains('active'))`;
  await until(() => main.evaluate(ready), 'the app did not finish starting', 20000);
  const signedIn = await main.evaluate('!!AuthManager.getCurrentUser()');
  if (!signedIn) {
    await main.evaluate('document.getElementById("demoBtn").click()');
    await until(() => main.evaluate(`Backend.active === "local" && !!AuthManager.getCurrentUser() && ${ready}`), 'demo did not open', 20000);
  }
  check(await main.evaluate('Backend.active === "local" || !!AuthManager.getCurrentUser()'), 'signed in (demo company on this device)');

  if (!(await main.evaluate('document.getElementById("widgetBtn").getAttribute("aria-pressed") === "true"'))) {
    await main.evaluate('document.getElementById("widgetBtn").click()');
  }
  const widget = await connect(await page(u => u.endsWith('/desktop/widget.html')));
  await until(() => widget.evaluate('document.querySelectorAll(".w-tabs button").length === 3'), 'widget did not render');
  const name = await main.evaluate('AuthManager.getCurrentUser().name');
  const heading = await widget.evaluate('document.querySelector(".w-heading").innerText');
  check(heading.includes(name), `widget shows ${name}'s day`, heading);

  // Tick a block in the widget: the plan in the app window follows, then the widget confirms.
  const box = await widget.evaluate('(() => { const b = document.querySelector("input[data-block]"); return b && { id: b.dataset.block, date: b.dataset.date, done: b.checked }; })()');
  if (box) {
    const doneInApp = `PersonalPlanner.getPlan(${JSON.stringify(box.date)}).blocks.find(b => b.id === ${JSON.stringify(box.id)}).done`;
    const flip = `document.querySelector('input[data-block="${box.id}"]').click()`;
    await widget.evaluate(flip);
    check(await until(async () => (await main.evaluate(`!!${doneInApp}`)) === !box.done, 'plan did not change').catch(() => false), 'ticking in the widget updates the day plan');
    await widget.evaluate(flip);
    check(await until(async () => (await main.evaluate(`!!${doneInApp}`)) === box.done, 'tick not undone').catch(() => false), 'unticking puts it back');
  } else {
    console.log('  – no time block today to tick (skipped)');
  }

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
  while ((await widget.evaluate('localStorage.getItem("vertex_widget_mode")')) !== startMode) await clickMode();
  await settled(startMode);

  // Opening Vertex again hands over to the running app and exits.
  const env = { ...process.env };
  delete env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;
  const second = spawn(EXE, [], { env, stdio: 'ignore' });
  const exited = await Promise.race([new Promise(r => second.on('exit', code => r(code === 0))), sleep(8000).then(() => false)]);
  if (!exited) try { execFileSync('taskkill', ['/PID', String(second.pid), '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
  check(exited, 'a second launch exits and leaves one Vertex running');
  check(app.exitCode === null, 'the first Vertex is still running');

  widget.close();
  main.close();
} catch (e) {
  check(false, 'smoke test ran to the end', e.message);
} finally {
  stop();
}

console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
