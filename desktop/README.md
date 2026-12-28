# Vertex for Windows (Tauri v2)

The Vertex web app in a native window, plus things only the desktop app has:

- **Desktop widget**: your day at a glance, laid out for the size you give it. Small shows the one thing up next and how
  long until it; medium a short list; large and wide the *Today / Tomorrow / Both* tabs with the Top 3, the schedule and
  what is due. Rows are never cut in half: *+N more* shows the rest. Tick a time block or a Top 3 item and it is ticked in
  your day plan; click a task to open it in Vertex (due tasks have no tick box, because company tasks go through approval).
  A line at the bottom adds a task to your own personal board, due on the day shown (`Call the bank !high`).
  - **Set it up** with a right-click, the `⋯` that appears when you point at it, or Shift+F10: size, what it shows, one
    board or all, colour, opacity and position. It keeps all of this, and follows the app's light or dark theme.
  - **Position**: on top of other windows, on the desktop, or like a normal window. On the desktop it belongs to the desktop
    itself: it stays behind your windows, stays visible and clickable when Win+D (Show desktop) hides them, and is left out
    of the taskbar and Alt+Tab.
  - **Keys**: `N` add, `1` `2` `3` tabs, arrows and Space, `P` position, `O` open Vertex, `?` all of them; `W` in Vertex
    shows or hides it.
- **Tray icon**: closing the window keeps Vertex running. The tray menu has *Open Vertex*, *Show / hide desktop widget*,
  *Start with Windows* and *Quit*.
- **Start with Windows**: starts in the tray, and reopens the widget if it was open.
- **Windows notifications** for reminders, assignments, reviews and comments while the window is hidden or in the background.
- **Single instance**: opening Vertex again brings the running window forward.

## How it fits together

```
desktop/
  build-web.mjs        copies the web app (index.html, css/, js/, logo) into dist/ and adds the desktop scripts
  web/widget-feed.js   builds the widget's data in the app window (your own plan and tasks only)
  web/bridge.js        app window ⇄ Rust: publishes the feed, runs widget actions, notifications, widget button
  web/widget.*         the widget window (renders the feed; holds no data of its own)
  src-tauri/           Rust: windows, tray, autostart, the widget's menu and settings, commands and their permissions
```

The website (Vercel / Firebase Hosting) never contains the desktop files. The app window has the same Content
Security Policy as the website plus Tauri's IPC. Each window may call only the commands its file in
`src-tauri/capabilities/` grants: the widget can read the feed, send one of five checked actions
(tick a block, tick a Top 3 item, add a task, open a task, open the app), open its own menu and change its own settings,
and nothing else. The settings are in `widgets.json` in the app's config folder; a damaged file is kept as
`widgets.json.bad` and the defaults apply.

## Build

Needs Node 18+, Rust (stable) and WebView2 (built into Windows 10/11).

```bash
cd desktop
npm install
npm run dev      # run with live Rust rebuilds
npm run build    # NSIS installer in src-tauri/target/release/bundle/nsis/
```

The Rust side builds with either Windows toolchain. On `x86_64-pc-windows-gnu` it needs MinGW-w64 (gcc, dlltool) on PATH.

## Tests

```bash
node tests/app/desktop.test.mjs      # feed, widget view, desktop build, permission contract (from the project root)
cd desktop/src-tauri && cargo test   # Rust: feed and action validation, widget settings and menu
cd desktop && npm run smoke          # the built app on Windows: drag and drop, widget, ticks, menu, sizes, positions, Win+D, restart, single instance
```

The smoke test drives the real app through WebView2's DevTools protocol, drags a card with the real
mouse and reads the widget's window layer back from Windows. Without a path it builds the debug app
under a test identity and runs it with a fresh WebView2 profile, so an installed Vertex can stay open
and your account is never touched; it signs in to the on-device demo company only. To test another
build, pass its path (`npm run smoke -- <path.exe>`) and close Vertex first.

## Cloud accounts in the app

The app window runs at `http://tauri.localhost`. If the Firebase API key has HTTP-referrer restrictions,
add `http://tauri.localhost/*` to the allowed referrers in Google Cloud Console → Credentials.
With App Check (see the main README), add `tauri.localhost` to the reCAPTCHA key's domains and check that
the app's requests show up as verified before enforcing App Check; otherwise enforcing locks the app out.
