# Vertex Kanban tests

Five suites, all runnable from the project root.

The use cases take about a minute and the browser suite about two. `VERTEX_ONLY=<regex>` runs only the
tests of those two (and of the security and desktop suites) whose name matches, so a slow suite can be split into
parts that run side by side, each in its own terminal (every browser run has its own browser, port and profile):

```bash
VERTEX_ONLY='UC-[A-G]' node tests/app/usecases.test.mjs     # also 'UC-[H-M]' and 'UC-[N-Z]'
VERTEX_ONLY='UI-([1-9]|[1-4][0-9]) ' node tests/app/browser.test.mjs
VERTEX_ONLY='UI-([5-9][0-9]|1[0-9][0-9]) ' node tests/app/browser.test.mjs
```

In PowerShell set it first, `$env:VERTEX_ONLY = 'UC-[A-G]'`, and clear it afterwards, `Remove-Item Env:VERTEX_ONLY`,
or every later run in that window stays filtered. Keep the space at the end of the browser patterns,
and check that the passed counts of the parts add up to the whole.

## 1. Management use cases (`tests/app`)

Runs the real app modules (the same files `index.html` loads) in local mode inside Node. No install, no browser.

```bash
node tests/app/usecases.test.mjs
```

| ID | Use case |
| :--- | :--- |
| UC-A1 | Sign-up suggests a Vertex ID from the name (Turkish letters transliterated) |
| UC-A2 | Duplicate email, taken / reserved / malformed Vertex IDs are refused |
| UC-A3 | Sign in with email or @Vertex ID; wrong password refused |
| UC-A4 | Renaming a Vertex ID frees the old one |
| UC-B1 | Company invite link: `VX-` code, stored under the code |
| UC-B2 | Every board link gets its own `PJ-` code; codes differ across boards |
| UC-B3 | 600 links across boards and a company are all unique |
| UC-B4 | Codes are found case-insensitively and inside a pasted link |
| UC-B5 | A board code joins only its own board, with the link's role |
| UC-B6 | Revoked and expired codes are refused; the use count only counts new members |
| UC-B7 | Invitation by Vertex ID: only the invited person can accept; no self / duplicate / unknown |
| UC-B8 | Declining notifies the inviter and gives no access |
| UC-B9 | Company link sets role and manager; a project link lands on the project |
| UC-C1 | Owner assigns anyone, a manager their team, an employee only themselves |
| UC-C2 | Reporting lines cannot loop; employees cannot be managers |
| UC-C3 | Demoting a manager moves the team up and updates who sees their tasks |
| UC-C4 | Removing a member: open tasks go to their manager, done tasks stay |
| UC-C5 | A manager with a team cannot leave; an employee can |
| UC-C6 | Only owner / managers create company projects; deletion rights |
| UC-D1 | Employees can only assign themselves |
| UC-D2 | Approval flow: Done → In Review → approve, or revision with a note |
| UC-D3 | `visibleTo` = assignee + assigner + owner + managers above |
| UC-D4 | Colleagues do not see each other's tasks; managers see their team |
| UC-D5 | Assignees request changes instead of editing |
| UC-D6 | Whoever works on their own task cannot switch off the approval asked for it; the owner and the manager above can |
| UC-D7 | Giving a company task to someone else and showing it to them is one change; its comments follow |
| UC-E1 | Sharing turns a board and its tasks into shared ones |
| UC-E2 | Editors add and assign; viewers only move their own tasks |
| UC-E3 | Leaving returns open tasks to the owner; private again only when empty |
| UC-E4 | Only the board owner manages people and links |
| UC-E5 | A board made private again keeps the tasks its editors added: the owner sees, edits, plans and is reminded of them; the removed editor is not |
| UC-E6 | On a shared board a task is deleted only by who added it or the board owner; a refused delete leaves comments, sub-tasks and notifications alone |
| UC-E7 | Whoever left or was removed from a shared board hears nothing more about its tasks; those still on it do |
| UC-F1 | Day plans are private, even from the owner |
| UC-F2 | Notifications reach only their recipient |
| UC-F3 | A removed manager hears nothing more about the tasks they assigned; reviews and requests go to who is in charge now |
| UC-G1 | Sample company "Örnek Yazılım": invite → project → tasks → approval / revision |
| UC-H1 | Manager delegates an owner task; owner/manager see chain, employee sees piece + parentTitle |
| UC-H2 | Hierarchy, 1-level depth, and done guards on task delegation |
| UC-H3 | Roll-up stats, delegate activity log, and all-pieces-done notification |
| UC-H4 | Renaming parent syncs `parentTitle`; deleting parent unlinks children |
| UC-H5 | Shared/personal board task splitting respects Editor/Viewer roles |
| UC-I1 | ☀ Today shows an Undo toast; Undo removes exactly that block, and only once |
| UC-I2 | Undo keeps everything else changed in the plan meanwhile (other blocks, notes, to-dos) |
| UC-I3 | Moving a planned task to another hour can be undone |
| UC-I4 | "Remove from my plan" clears every day and Top 3; Undo puts all of it back |
| UC-I5 | The Today list "−" removes one day only and leaves Top 3 |
| UC-I6 | An undo never touches another person's plan |
| UC-I7 | A stale undo reports it instead of guessing |
| UC-J1 | Your own move is listed under "Your recent activity", never sent to yourself |
| UC-J2 | Activity is per person; other people's actions arrive as notifications |
| UC-J3 | Errors, hints and reminders are not activity; last 30 kept; Clear All empties it |
| UC-J4 | Approving a task says "Task Approved" and is listed under your activity |
| UC-K1 | A person saves a profile photo, colleagues see it, and it can be removed later |
| UC-K2 | Saving name, Vertex ID or colour keeps the photo and does not send it again |
| UC-K3 | Demo company: a demo person sets a photo and the others see it |
| UC-K4 | The photo shows wherever that person's avatar is drawn (every view uses `Utils.avatar`, plus the sidebar and account avatars); without one, avatars are unchanged |
| UC-K5 | A chosen image is cropped to its centred square, drawn at 256 × 256 and re-encoded (WebP, or JPEG on white) before saving |
| UC-K6 | A photo that does not fit is compressed further (lower quality, then 192 / 128 px); nothing over 64 KiB is produced |
| UC-L1 | 🌙 Close the day: unticked time blocks and Top 3 move to tomorrow at the same hours; ticked ones, to-dos and notes stay |
| UC-L2 | A taken hour moves the block to the next free one; a task already planned tomorrow, or a focus when tomorrow's Top 3 is full, stays today |
| UC-L3 | Undo puts everything back where it was, keeps other changes to tomorrow, and runs once |
| UC-L4 | Undo brings back only what is still in tomorrow's plan, and says so when nothing is |
| UC-L5 | Undo never drops a focus: if today's Top 3 has filled up meanwhile, it stays tomorrow |
| UC-L6 | With nothing unfinished it says so: no toast, and no plan is created for tomorrow |
| UC-L7 | Closing the day changes only your own plan |
| UC-L8…10 | A handover note goes on the day's open company tasks only, as one line of up to 200 characters; the others on the task hear about it |
| UC-L11 | A note the server refuses leaves no trace, nobody hears of it, and the caller learns which one |
| UC-L12 | A finished task is not unfinished work: its unticked block and Top 3 slot stay on their day |
| UC-M1 | Quiet hours: outside your working window is quiet, inside is not; the window's time zone is yours; off means never quiet |
| UC-M2 | A window over midnight (a night shift, 22:00–07:00) is quiet outside its hours |
| UC-M3 | Focus silences notifications even inside your window, and ends by itself |
| UC-M4 | While quiet, notifications from other people are not shown (or sent to Windows); your own confirmations (planned, created, deleted…) and your own reminders still are |
| UC-M5 | When quiet ends you get one summary of what was held back (other people's notifications and the overdue reminder), then none |
| UC-M6 | Nothing is quiet by default, so existing people see no change |
| UC-M7 | Your quiet-hours settings are only yours; another person never reads them |
| UC-M8 | Invalid settings (a bad time, time zone or focus end) are refused and nothing is saved |
| UC-M9 | While quiet, your own reminder still shows and is not counted in the summary |
| UC-M10 | While quiet, the overdue reminder is held back and counted; the summary reports it when quiet ends |
| UC-M11 | A notification with no actor (your own note) is never held back |
| UC-O1…2 | Reminders missed in the last 24 hours and overdue tasks come in one summary, once; the panel lists each reminder; one at its time keeps its own toast |
| UC-O3…5 | An alert is shown by one visible tab per browser; background tabs leave it; a second device does not call it missed |
| UC-O6 | While quiet, the summary has your missed reminders but not overdue tasks |
| UC-O7…8 | Comments: 1 to 2000 characters, refused rather than cut; one that cannot be stored leaves no trace and notifies nobody |
| UC-O9…11 | Deleting on a personal board: hidden at once in every tab, Undo restores everything, final when the toast or page goes away |
| UC-O12…13 | Moves on a personal board can be undone; shared and company boards are unchanged |
| UC-O14 | What quiet hours held back survives closing the tab: afterwards the summary and the overdue task come, once, in one tab |
| UC-O15 | The summary is not spent in a background tab or a hidden Windows app window |
| UC-O16…17 | An unfinished delete gives way to a later edit or comment, and is finished when nothing changed |
| UC-N1…2 | Quick add reads priority, people and a due date at the end of the line; words that only look like a command stay in the title |
| UC-N3…4 | Quick add obeys the permission matrix: an employee cannot assign a colleague, a viewer cannot add |
| UC-N5 | Cards sort and filter by due date, priority, title and last change; the stored list is not reordered |
| UC-N6…7 | A duplicate starts fresh in To Do (no reminder, approval or completion); people you may not assign are left out; a task you cannot see cannot be copied |
| UC-N8 | Ctrl+K search finds by any word, ignores accents, and never shows hidden tasks or pages |
| UC-N9 | Workload charts count finished work per day and open work by due date |
| UC-N10 | The theme follows the device until you choose; unknown themes are refused |
| UC-N11 | Quick add's fallback date is used only when the text names none |
| UC-N12 | A new personal account starts with a short board about Vertex itself, with nothing overdue |
| UC-N13 | The tasks behind each workload number are exactly as many as the number says |
| UC-P1…2 | The backup holds every board you are on, with tasks, comments and day plans; a task you can still undo deleting is left out |
| UC-P3 | While a board is still loading nothing is saved, instead of a backup with holes |
| UC-P4…5 | One board as a table: column order, names, line breaks, quotes and Turkish letters; written as UTF-16 for Excel |
| UC-Q1…3 | Addresses in a text become links and the rest stays as typed; a link ends where the address ends (sentence marks, brackets, Turkish suffixes); look-alikes stay text |
| UC-R1…2 | Repeating tasks: the next date for every rhythm, skipping dates that have passed; the 31st survives short months |
| UC-R3…5 | Finishing one opens the next, once, and the finished one stays as history; Undo takes the next one back unless it is in use |
| UC-R6…7 | Repeating needs a due date; company tasks, sub-tasks and duplicates do not repeat; it also works from the form and for finished tasks |
| UC-R8 | Shared board: the same people get the next one; after an assigned viewer finishes, an editor opens it |
| UC-R9 | Undo leaves a next task alone that was there before |
| UC-T1 | Quick add understands the line the How to Use tour asks you to type |
| UC-T2 | Every step of the tour has its words; a step you can do yourself says how, for the mouse and for touch |
| UC-T3 | Outside the tour's copy of the app its lists are words only: nothing in them can act on your boards |
| UC-T4 | The tour cannot reach your data: its code names no store, task or storage |
| UC-T5 | Whatever the README calls a key feature is told in a named chapter of the tour; a new feature fails here until the tour tells about it |
| UC-T6 | Every drawing a step of the tour names is there |
| UC-T7 | Every control in the app (read from its code) belongs to a function in `tour-inventory.mjs`; a new button fails here until the tour has a place for it |
| UC-T8 | Every one of those functions has a step that really does it, or a reason why it can only be told |

Invite codes look like `VX-7K2P-QM4D` (company) or `PJ-…` (board). They use 32 unambiguous characters
(no `0/O`, `1/I`), about 10¹² combinations per prefix, drawn from the browser's secure random source
(`crypto.getRandomValues`); a new code is checked against existing ones and regenerated on a clash.
Invite links put the code after `#` (`…/#invite=PJ-…`), so it is never sent to a server; older `?invite=` links still work. In cloud mode the code is also the document id, and the security rules stop
anyone from taking over an existing code.

## 2. Client security (`tests/app`)

```bash
node tests/app/security.test.mjs
```

| ID | Check |
| :--- | :--- |
| SEC-1…3 | Invite codes use `crypto.getRandomValues`; 5000 codes are valid and unique; links use `#invite=` |
| SEC-4…7 | Local passwords: salted PBKDF2-SHA256 (310k rounds), older hashes upgrade on sign-in, 8+ characters |
| SEC-8 | Password reset by email is cloud-only |
| SEC-9…11 | Client writes match the rules: bounded notifications, one-write handover, no `lastOrgId` in cloud profiles |
| SEC-12 | Only `#rrggbb` colours reach `style` attributes |
| SEC-13…15 | `vercel.json` and `firebase.json` send the same headers; the CSP allows exactly what the app loads; no inline scripts or handlers |
| SEC-16…18 | Profile photos: only base64 JPEG / PNG / WebP `data:` URLs up to 64 KiB count; a photo is saved only on your own profile and only when valid; `cloud.js` and `firestore.rules` agree on the profile fields, the size limit and the format |
| SEC-19 | A photo never becomes markup: avatars are only marked, the image is created in the DOM and gets the checked value as its `src`; forged values are never shown; a broken image falls back to the initials |
| SEC-20 | Only real JPEG / PNG / WebP files are read: declared type, 10 MB limit and the file's first bytes are checked before decoding (a renamed SVG or HTML file is refused); oversized images are not drawn |
| SEC-21 | App Check starts before Auth and Firestore, with the configured reCAPTCHA (v3 or Enterprise) site key, and refreshes its token by itself |
| SEC-22 | Without a site key, with an unknown provider or on the emulator, App Check stays off (its SDK is not even loaded) and cloud mode starts as before |
| SEC-23 | If App Check cannot load, cloud mode still starts and the console says why |
| SEC-24 | Cloud settings carry the config's App Check entry, the emulator's none; `firebase-config.js` has the entry |
| SEC-25 | The CSP allows reCAPTCHA only under `/recaptcha/` (script, frames, and the reports it sends from the page) plus App Check's token endpoint; no whole Google host, no wildcards |
| SEC-26 | The comment limit matches `firestore.rules`; a cloud comment counts as saved only when the server says so, and a refused one disappears |
| SEC-27 | A delete the server never heard of is remembered until the board's tasks have really arrived (an empty offline cache does not count) and until the server confirms it |
| SEC-28…29 | It is dropped when the task was edited on another device, or is already gone; a refused delete shows the task again |
| SEC-30 | A backup never holds someone else's tasks, boards or plans, nor emails, passwords or invite codes |
| SEC-31 | Text from other people cannot become a formula in Excel |
| SEC-32…33 | A text from someone else can only make plain http(s) links: no script, markup, `bank.com@evil.com` or invisible characters; a text made to be slow is handled at once |
| SEC-34 | A handover note tells nothing about your plan, and only people who can see the task can read or write one |
| SEC-35 | A repetition written by someone else's client cannot freeze the page, choose a path, or overwrite a task |
| SEC-36…37 | A broken field in someone else's document (board, task, comment, profile, notification, invitation) never stops your page; only that field is emptied |
| SEC-38 | In the cloud only your newest 100 notifications are kept, whoever sent them; one your other device deleted first is no error |
| SEC-39 | A board is not deleted before its tasks have arrived, so none stays behind |
| SEC-40 | Only the profiles of people you share something with are loaded, one by one; ids that are none are left out |

To try the app with the production headers (CSP and friends) before deploying:

```bash
node tests/serve.mjs      # http://localhost:8765
```

## 3. Desktop app (`tests/app/desktop.test.mjs`)

```bash
node tests/app/desktop.test.mjs
cd desktop/src-tauri && cargo test     # Rust unit tests
```

| ID | Check |
| :--- | :--- |
| DESK-1…6 | Widget feed: signed-out feed, time blocks in order with live titles, due and overdue tasks without duplicates, Top 3 and ticks, **only the signed-in person's data**, stable and size-capped |
| DESK-7…8 | Widget view: titles and colours cannot inject markup; Today / Tomorrow / Both tabs, empty and signed-out states |
| DESK-9 | The desktop build adds the bridge after `app.js`; the website never ships desktop files |
| DESK-10 | Every command a page calls is declared in Rust and granted to that window only (no unused grants) |
| DESK-11 | The app window's CSP covers the website's, plus Tauri IPC |
| DESK-17 | Widget: Now marks this hour's open blocks, otherwise Next; only on today |
| DESK-18 | Widget quick add: on your own board, due on the day shown unless the text names one; refused when signed out |
| DESK-19 | The widget's actions and limits match what Rust accepts; a reply is not part of the remembered feed |
| DESK-20 | Links open in the person's own browser: only http(s), never as a window of the app |
| DESK-12 | Commands that create, show or move windows are async, and the tray toggles the widget off the main thread (a sync command freezes the app on Windows) |
| DESK-21 | A Top 3 tick from the widget lands only on the item the widget showed, and only in your own plan |
| DESK-22 | The feed names the boards of the open workspace and says which board each item is from |
| DESK-23…24 | The layout follows the window's real size; done rows are left out first, *Now* and *Next* last |
| DESK-25 | Board and parts: only what was chosen; a board that is gone means every board |
| DESK-26 | Up next (small widget): now, next, still open, Top 3, due, then tomorrow; no tick box on tasks or on tomorrow |
| DESK-27 | The menu and the page change settings through one checked place, off the main thread; every colour and opacity Rust accepts has its look |
| DESK-28 | The four kinds: Up next with what follows it, the Top 3, what is due; a small Day shows Up next; no tick box on tasks |
| DESK-29 | Several widgets: each hears only its own events and keeps its own tab, all get the feed, a removed one lets go of the desktop |
| DESK-30 | A finished task is done in the widget too: not "Now", not "Up next", and its box is locked |
| DESK-13 | Positions change one at a time, in click order, and end with a synchronous `SetWindowPos` (tao's asynchronous one can be dropped) |
| DESK-14 | The app window turns off Tauri's file-drop handler (`dragDropEnabled: false`), so cards can be dropped on another column and tasks on the day planner |
| DESK-15 | "On the desktop" makes the desktop window (Progman) the widget's owner, so Win+D does not hide it; other modes clear the owner first; a foreground hook puts it back just above the desktop (synchronously) and ties it to a new desktop window after an Explorer restart |
| DESK-16 | While quiet, your own reminder reaches the desktop bridge (and Windows) and the overdue reminder does not |

The smoke test starts the built app and checks it against Windows itself. It builds the
debug app under a test identity (`io.github.berkelmali.vertex.smoke-…`, one per checkout) and gives every run a fresh
WebView2 profile, so it can run next to an installed Vertex and never sees your account; it
signs in to the on-device demo company only. It moves the mouse for a moment to drag a card and
presses Win+D twice (your windows hide and come back), so leave the mouse and keyboard alone.
That goes for `--quiet` too: it opens menus, and a key or click of yours can land in one.

```bash
cd desktop && npm run smoke                 # builds and tests the debug app
cd desktop && npm run smoke -- --quiet       # the same without moving the mouse or pressing Win+D
cd desktop && npm run smoke -- <path.exe>   # another build (close Vertex first)
```

It covers: the bridge, the demo sign-in, dragging a card to another column with the real mouse,
the widget showing the day, ticking a block and a Top 3 item from the widget, its sizes, a choice in its
native menu, every position as Windows sees it (on top, normal, on the desktop, with the right owner), five quick
presses, settings and position kept after a restart,
the widget staying visible on Win+D and going back behind the windows after, and a second launch
handing over to the running app. A second widget is added from the menu: next to the first and not over it, with the same
feed but its own colour and position, hidden and shown together with the first, both visible on Win+D, both back in place
after a restart; then it is removed from its menu, and one added after that starts afresh.

## 4. The app in a real browser (`tests/app/browser.test.mjs`)

```bash
node tests/app/browser.test.mjs
```

Serves the app with the production headers and opens it in a headless Chrome, Edge or Chromium
(set `VERTEX_BROWSER` to pick one) with a fresh profile, in the on-device demo company. Pointer
moves, clicks and real HTML5 drags go to that hidden window through DevTools: your mouse and
keyboard are not used, and nothing appears on screen.

| ID | Check |
| :--- | :--- |
| UI-1…2 | Pointing at a card lifts it and its column-mates recede (blur, dim); other columns stay as they are; also in Stacked |
| UI-3 | A card dropped on another column moves, and the board leaves drag mode |
| UI-4…6 | After a drop the spotlight comes back (Comfort and Stacked), and clicking a card opens its details again |
| UI-7 | A drag let go nowhere moves nothing and leaves drag mode |
| UI-8 | App Check's SDK and reCAPTCHA load and run under the production CSP with nothing blocked, including the reports reCAPTCHA sends while the pointer moves (needs the internet, skipped offline; a made-up project and site key, no real one) |
| UI-9 | 🌙 Close the day on the Today page moves the unticked blocks and the open focus to tomorrow; the toast's Undo brings them back |
| UI-10 | The Close the day button is only on today's page, and only while something is unfinished |
| UI-11 | Focus for an hour, set on the account page, holds back another person's notification; ending focus shows them again |
| UI-24…25 | Deleting and moving on a personal board: Undo from the toast or with Ctrl+Z; the delete is final when the toast goes |
| UI-26 | The comment box counts down, refuses too much, and keeps the text until the comment is stored |
| UI-27 | A task without a date can be edited without one; a new task still asks for it |
| UI-28 | Several late things make one toast that leads to Today |
| UI-29 | The task form asks before it drops what you typed (Escape, ×, a click outside); untouched it just closes, and Cancel discards at once |
| UI-12 | Light and dark: the text of every page, the task details and the task form meets WCAG AA contrast (measured from computed colours; `VERTEX_VERBOSE=1` lists every finding) |
| UI-13 | Quick add: a typed line and Enter adds the card, and the field is ready for the next |
| UI-14 | Filter and sort: order, hidden cards announced, Escape, Clear |
| UI-15 | Ctrl+K takes focus, Enter opens the task found, Escape closes |
| UI-16 | On a card, Shift+arrow moves it and keeps it focused; arrows walk between cards |
| UI-17 | Single-key shortcuts work on the page, never while typing |
| UI-18 | At 375, 768, 1024 and 1280 px no page is wider than the window and the bell stays reachable |
| UI-19 | Board keys (Q, F, V), card keys (E, C, T) and day navigation (, .) |
| UI-20…21 | 3D plays only for a card that changed column, never on other redraws; with reduced motion nothing moves |
| UI-23 | The sign-in scene's boxes stay 3D (no opacity or filter animation on a box, which would flatten it) |
| UI-22 | The widget page with a stand-in for Tauri: arrow keys, tabs, ticks, quick add (sent once, text kept on failure), Now mark, progress, focus kept across feeds |
| UI-90 | The widget at seven sizes, 25 rows: whole rows only, *Now* always shown, *+N more* opens the rest |
| UI-91 | The widget in every colour, opacity and theme, over black and white: WCAG AA contrast |
| UI-92 | The widget's menu button and right-click, what board, parts and colour change, and an earlier version's position handed over once |
| UI-93 | Up next, Top 3 and Due at five sizes and in both themes: nothing cut off, readable, *+N more*, adding a task for today |
| UI-94 | A second widget: only its own events, its own tab, and not the first one's old position |
| UI-100 | A block whose task is done: its box is locked, and the arrow keys still pass over it |
| UI-30 | My account saves everything as JSON and the chosen board as a table (real downloads) |
| UI-31…32 | Links in descriptions, comments and review notes open one new tab and nothing else; readable in both themes; long addresses wrap |
| UI-33…34 | Close the day asks for handover notes by keyboard; cancelling keeps the text and the day; a note that was not saved waits in the task's comment box |
| UI-101 | The approval box of your own company task is locked once approval was asked for; for the owner it is not |
| UI-102 | Inviting by Vertex ID in the Share window: the name shows as you type, and a late answer never replaces a newer one |
| UI-35 | Company badges, avatars and the task form's name tags are readable (WCAG AA) on each of the 8 avatar colours, light and dark; UI-12 sees only the colours the random ids pick |
| UI-36…37 | A repeating task from the form to its next one and back with Undo; company tasks do not offer it; readable in both themes |
| UI-38…40 | Workload numbers and bars open their tasks: one opens at once, more are listed; person, live update, keyboard, way back; both themes, phone width |
| UI-41 | Shared board: Delete shows only for who added the task and the board owner, in the card menu and the details; editing stays |
| UI-42 | A board link opened before signing in leads to that board; signing out clears the address, and someone without access gets their own board |
| UI-43…44 | The guide mentions signing in with a Vertex ID only in local mode; the handover window opens with its first field focused |
| UI-50 | The tour opens from the sidebar, H, Ctrl+K and the sign-in page; Escape closes it and gives focus back |
| UI-51 | While the tour is open the app behind it takes no keys and no focus, not even in a card menu left open |
| UI-52 | Trying it: Next and "Show me" alone lead through both board chapters, and each step does in the copy what it says; a skipped step does not spoil the ones after it |
| UI-54 | With the mouse: type in the copy, press Start on a card, drag one, open it, post a comment, delete and Undo |
| UI-55 | With the keyboard alone, from H into the steps, and out of the copy again |
| UI-56 | On a phone: tap the line and type, tap the card and Start, open it, post; every button is big enough to tap |
| UI-57 | It plays by itself, and stands still, the app in it too, while paused or hidden |
| UI-58 | Fast skipping and closing halfway leave one screen, no copy and no running animation |
| UI-59 | With reduced motion nothing moves or goes on by itself: each step shows what came of it, says how, and waits for Next |
| UI-60 | The opening's 3D board swings flat into the app, and its boxes stay 3D |
| UI-61 | Beside the chapters it offers what fits: your board when signed in, which then has the focus, an account or the demo when not |
| UI-62 | A toast shows above the tour and leads out of it; a task opened from the widget, page change and sign-out close it; live updates do not |
| UI-65 | Watching and trying write nothing to the browser's storage or history, and the Content-Security-Policy blocks nothing in them |
| UI-66 | Every screen fits and is readable: phones (also on their side), tablet, laptop, light and dark |
| UI-67 | A person's speed: a line is typed letter by letter, a caption stays long enough to read, and the speed you choose counts at once |
| UI-68 | Left alone it plays every chapter to the end, one after the other, each under its title; nothing fails, and each step really uses what `tour-inventory.mjs` says it shows |
| UI-70 | The tour leaves a message's Undo button focused, whatever comes, and Undo leaves the tour open |
| UI-80 | The page behind the tour neither scrolls nor shows a scroll bar of its own, and is where you left it afterwards |
| UI-81 | The second half of a double-click, a quick second tap or a held Enter does not press what comes up next |
| UI-85 | Without a copy in time the tour says so and offers the ways on; a copy that comes later does not show up |
| UI-86 | You may leave the path: Back to this step puts everything in place again, even if the board, the card or the person is another |
| UI-87 | In the copy Escape closes the app's own window first, then the tour; the app's other keys work there |
| UI-88 | Watched again from the start, it begins with the demo company as it was at first |
| UI-110 | The copy starts with the demo company and leaves your data, session and browser history as they were |
| UI-111 | Where the storage cannot be replaced the copy never opens: not one script of it runs |
| UI-112 | The copy loads neither the cloud settings nor the desktop app's scripts |
| UI-113 | In the copy nobody can sign out, watch the tour again or reach the cloud; what others do in your browser does not reach it |
| UI-120 | Your day: the buttons alone lead through it, and each step does in the copy what it says; nothing is left behind and nothing fails |
| UI-121 | Your company: starting one, inviting, joining with its code, leaving and removing really happen in the copy |
| UI-122 | Find and adjust: what was tried is put back, and the keys do what they are said to |
| UI-123 | Everywhere is drawn, says so, fits and is readable; the app behind a drawing takes no keys, and comes back after it |
| UI-124 | Your own way counts too: Ctrl+K with the keyboard, a revision with a note, and a day closed with a line written |
| UI-125 | On a phone Today stays as wide as the screen, so + can be reached; Stacked, which needs a mouse, is only shown there |
| UI-126 | Share and join: both sides really happen in the copy, and your clipboard stays yours |
| UI-127 | Work in a company: delegate, ask, send for review, approve, send back and give to somebody else really happen in the copy |
| UI-128 | Your account: an account is made in the copy, its form is only to look at, nobody is signed out of yours, and no file is saved |

A drop redraws the board and takes the dragged card out of the page before its `dragend` arrives,
so the board listens for `dragend` on the card itself. Before that fix, one drop left the board in
drag mode: no spotlight, and clicks on cards no longer opened their details.

### Quiet hours: checks that fail when the code is broken

Each fix was checked by breaking it on purpose and running the suites. Every break was caught; the files were then restored.

| Break | Caught by |
| :--- | :--- |
| A. Your own reminder put behind the quiet gate | UC-M9, DESK-16 |
| B. Your own confirmations held again (gate in `toast()` and `created` / `deleted` in the held list) | UC-M4, UC-M9, UC-M10, UC-M11 |
| C. Notes with no actor treated as coming from others | UC-M11 |
| D. The overdue reminder not held back | UC-M10, DESK-16 |

B is caught only by the use-case suite; the desktop suite checks the reminder paths.

### How to Use tour: checks that fail when the code is broken

Checked the same way: the code was broken on purpose, one break at a time, and then restored.

| Break | Caught by |
| :--- | :--- |
| The copy's storage not checked before its scripts are written | UI-111 |
| The copy given the cloud's settings | UI-110, UI-112 |
| Pages in the copy adding steps to the browser's history | UI-52, UI-65, UI-110 |
| The tour writing to `localStorage` | UC-T4, UI-65 |
| The tour no longer stops keys from reaching the app | UI-51 |
| Escape in the copy always closing the tour | UI-87 |
| The copy taking the focus while it plays | UI-59 |
| "Show me" going on after its step | UI-58 |
| The opening going on after the tour was closed | UI-58 |
| Pause leaving the app in the copy running | UI-57 |
| Pause leaving the 3D board running | UI-57 |
| A copy that comes too late still shown | UI-85 |
| The demo company not put back when a step finds its board deleted | UI-86 |
| A story not beginning with the demo company as it was at first | UI-88 |
| No guard against a double-click, a quick second tap or a held key | UI-81 |
| No layout rules for low screens | UI-66 |
| A new button in the app that the inventory does not know | UC-T7 |
| A step that no longer uses what it is said to show | UI-68 |
| Typing much faster than a person | UI-67 |
| A jump to a later step that leaves another board open | UI-52 |

## 5. Security rules (`tests/rules`)

Checks `firestore.rules` against the Firestore emulator (needs Java and the Firebase CLI).

```bash
cd tests/rules
npm install
npm test        # starts the emulator, runs the tests, stops it
```

With the emulator already running (`firebase emulators:start --only firestore`), `node rules.test.mjs` is enough.
The suites use separate projects, so they can run at the same time.

On a Windows set to Turkish (or another language the emulator has no messages for) the emulator crashes on some refused
requests and the tests hang. Start it in English, in the same terminal:

```powershell
$env:JAVA_TOOL_OPTIONS = '-Duser.language=en -Duser.country=US'
```

`rules.test.mjs` also covers quiet hours: your settings (`prefs/{uid}`) are readable and writable only by you, with only the listed fields and valid times.

`hardening.test.mjs` (H1–H31) attacks the rules the way a modified client could: forged invite joins, self-approval,
cross-company task moves, fake notification senders, oversized or markup-carrying fields, and profile photos that are
someone else's, too large, or not a base64 JPEG / PNG / WebP `data:` URL (SVG, links, `javascript:`). Every attack must fail and
every legitimate action next to it must still succeed.

`takeover.test.mjs` (T1–T15) covers taking over a company or a board: rewriting an invite, using one that was rewritten
earlier, a removed manager turning a company board into a personal one, and reopening a closed invitation. Each attack must
fail and the legitimate action next to it must work. `node takeover.test.mjs company` runs one group (`company`, `board`,
`removedManager`, `reopening`).

`authority.test.mjs` (A1–A13) covers who may do what inside a board or a company: putting people on a board without an
invite, opening an approval gate or signing for someone else, hiding work from the people above, forged or hidden notes,
and what a viewer may still change. Each attack must fail and the legitimate action next to it must work. It runs one
group too (`boards`, `approval`, `hiding`, `comments`, `viewers`).

`client.test.mjs` (C0–C16) runs the real app code in cloud mode against the rules: four people found a company, invite, join,
accept, decline, cancel, share, leave, delete, hand over and finish repeating tasks; a viewer
leaves with open tasks, and removed people hear nothing more; a company task is reassigned with its notes, reviewed, split
and handed over; a manager deletes a board with a task they cannot see; strangers' names stay unknown until they share
something. No write may be refused, so a rule change cannot break the live app unnoticed.

Now and then the emulator sends a broken message (`RESOURCE_EXHAUSTED: Received message larger than max`). The live queries of one
person then stand still, and `client.test.mjs` reports "timed out waiting for …" at a different check each time, or cannot
clear the emulator at the start. Run it again: a real mistake fails at the same check every time.
