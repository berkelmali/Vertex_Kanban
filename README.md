# Vertex KANBAN System

A premium, state-of-the-art task management application designed and developed by **Berk Elmalı**. Vertex Kanban is a responsive, highly-interactive web-based single-page application (SPA) created to streamline project planning, task visualization, and team coordination.

It supports solo users and whole companies: an owner can assign work down an Owner → Manager → Employee hierarchy, approve finished work, follow team workload, while every person keeps a private daily and weekly planner that nobody else can see.

---

## 🚀 Key Features

- **📊 Modern Kanban Board Interface**: Personal boards use `To Do`, `In Progress` and `Done`; company projects add an `In Review` column for work waiting for approval.
- **🔦 Spotlight Hover Cards & Ink Threads**: Hovering a card lifts it forward, expands its full description and reveals quick actions (Start, Delegate/Split, Send for review, Approve, ☀ Today, Edit), while unrelated cards in the same column fade back. When a card belongs to a delegated task family, delicate curved ink threads illuminate its linked parent/pieces across columns without dimming other columns. Cards never get squeezed or clipped: only the card list scrolls.
- **↳ Cascade Delegation**: Owners and managers can split a task and delegate pieces down their team (`Owner → Manager → Employee`), while personal and shared board editors can split tasks into sub-tasks. Parent cards track live roll-up progress (`↳ X/Y delegated`) and notify the owner/manager once all pieces finish; employees see only their own piece and parent title without leaking sibling tasks.
- **🗂 Comfort / Stacked Density**: A top-bar switch folds cards into an overlapping deck that opens on hover — handy for long `Done` columns.
- **🆔 Vertex ID**: Every account gets a unique `@username` inside Vertex (suggested from your name, e.g. `@ayla.kilic.sen`). Sign in with it or your email, share it so people can invite you, and change it any time from **My account** — records point at an internal id, so nothing breaks.
- **📝 Richer Sign-up**: Personal, *New company* or *I'm invited* accounts; live Vertex ID availability with suggestions, password strength meter, show/hide and confirmation; recently used accounts on the device for quick sign-in.
- **🔗 Shared Boards & Invite Links**: Share any board without a company. Invite people **by Vertex ID** (they accept or decline in the app) or with a **link** (`#invite=PJ-XXXX-XXXX`) as *Editor* or *Viewer*. Opening a link signs you up or asks you to join if you are already signed in.
- **👤 My Account**: Profile, Vertex ID, profile photo (cropped, resized and re-encoded in the browser, then shown wherever you appear), avatar colour, password change, pending invitations, invite codes, and every company and shared board you belong to.
- **💾 Backup**: From **My account**, save every board you are on, with its tasks and comments, and your day plans as one JSON file, or one board as a table that opens in Excel. A file holds only what you can already see; emails, passwords, photos and invite codes are left out. Vertex cannot load the file back yet.
- **🌐 Clickable Links**: Web addresses in task descriptions, comments and review notes are links. They open in a new tab, or in your own browser from the Windows app. Only `http(s)` addresses count, and a link always goes where its text says.
- **🏢 Companies, Roles & Hierarchy**: Create a company (you become the **Owner**), invite people with codes or links, and arrange them as **Owner → Manager → Employee**. Start flat and add managers later.
- **📌 Hierarchical Assignment**: Owners assign to anyone, managers to themselves and their team, employees only to themselves. Each person sees the company tasks their position allows.
- **✅ Approval Workflow**: Mark a task "Require approval when completed". The assignee sends it to **In Review** with a note; the owner, the assigner or the assignee's manager **approves** it or **requests a revision** with feedback.
- **☀ Private Personal Planning**: *Today* (Top 3 focus, hourly time blocks 08:00–22:00, private to-dos, notes) and *This week* calendar. Drag company tasks onto your timeline; their status stays in sync while your plan stays visible only to you — bosses included. At the end of the day, **🌙 Close the day** moves unticked time blocks and Top 3 to tomorrow, at the same hours where they are free, with one Undo. If the day had open company tasks, it first offers a one-line **handover note** for each (e.g. "API done, to be tested at 11:00"); it goes into the task's activity, for the people who can see the task. **Quiet hours** (in your account) keep other people's notifications out of pop-ups and Windows alerts outside your working hours or during a one-hour focus; they stay in your panel, and you get one summary when quiet ends.
- **📈 Team Workload Dashboard**: Active, in-review, overdue and recently done work per person, with quick reassignment, and two charts: work finished per day over the last 14 days, and open work due in the next 7 (each also as a table). Every number and bar leads to its tasks: a single one opens at once, several are listed.
- **🔔 Targeted Notifications**: Every notification has a recipient: "assigned you", "sent for review", "approved", "requested a revision", comments and change requests. Clicking one opens the task. Text from other users is always escaped.
- **☁ Cloud Sync with Firebase**: With Firebase configured, accounts use Firebase Authentication and all data lives in Cloud Firestore, so the boss and employees work together from their own devices in real time. Firestore security rules enforce who can read and change what (hierarchy, private plans, board roles, invites). Without configuration the app runs in **local mode** in the browser.
- **👥 Live Multi-User on One Device**: In local mode, sessions are per browser tab and tabs sync instantly — sign in as the boss in one tab and as an employee in another to watch assignments and approvals arrive live.
- **⚡ Quick Add**: Type a task under any column and press Enter. `Send the offer friday !high @elif.demir` sets the due date (`today`, `tomorrow`, a weekday, `+3d`, `2027-01-15`, at the end of the line), priority and assignee; a line under the field shows what will be created.
- **🔁 Repeating Tasks**: On personal and shared boards a task can repeat every day, weekday, week, two weeks or month. When you finish it, the next one opens in To Do with its new due date and reminder; dates that have already passed are skipped, and Undo takes it back. Sub-tasks and comments stay with the finished one. To end a series, set **Repeat** to "Does not repeat" or delete the open task.
- **⌨ Command Palette & Shortcuts**: `Ctrl+K` finds any task, board, page or action you can reach. `N` new task, `/` search, `B` sidebar, `H` tour, `G` then a letter for pages, `Q` quick add, `F` filters, arrows to walk the cards, `Shift` + `←`/`→` to move one, `E` `C` `T` to edit, duplicate or plan it. `?` lists them all.
- **▶ How to Use tour**: Press `H` once you are signed in, or use **▶ Tour** in the sidebar; on the sign-in page choose **See how it works**. It plays like a video in nine chapters, at a person's speed: a pointer uses the real app with a demo company and goes through its functions one by one, from your board and your day to sharing, your company, its work and your account. Pause it, go back and on, pick a chapter or another speed, or press **Try it yourself** at any step. All of it happens in a copy that lives in memory only and never touches your data.
- **🌗 Light & Dark Theme**: Follows the system until you choose, from the top bar or **My account** (kept per device). Text in both is checked for WCAG AA contrast.
- **🔎 Filter, Sort & Board Summary**: Filter by due date, priority and member, sort by due date, priority, title or last change; the line above the board shows progress, overdue and upcoming work. **⧉ Duplicate** copies a task from its ⋯ menu.
- **🔍 Real-Time Search**, **⏰ Reminders & Overdue Alerts**, **🔐 Salted PBKDF2-SHA256 passwords** (older accounts are upgraded on their next login).

---

## 🛠️ Technology Stack & Architecture

Vanilla HTML5, CSS3 and ES6+ JavaScript with no build step. Modules follow the **Module Pattern**, and all business modules talk to a storage abstraction instead of `localStorage` directly:

| Module | Responsibility |
| :--- | :--- |
| `DataStore` + `LocalAdapter` (`storage.js`) | In-memory cache, persistence adapter, change events, cross-tab sync, one-time migration of v1 data |
| `Backend` (`backend.js`), `CloudBackend` (`cloud.js`) | Chooses local or cloud mode per tab; Firebase Auth sign-in and the Firestore adapter (live queries, optimistic writes, invite lookups) |
| `AuthManager` (`auth.js`) | Accounts, Vertex ID, sign-in by email or ID, per-tab sessions, active company, profile & password |
| `OrgManager` (`org.js`) | Companies, members, reporting lines, company invite links |
| `InviteManager` (`invites.js`) | Invite links (`VX-…` company, `PJ-…` board) and invitations by Vertex ID, accept/decline |
| `PermissionGuard` (`permissions.js`) | Every rule of the permission matrix (RBAC + hierarchy) |
| `ProjectManager` (`project.js`) | Personal (`personal`), shared (`shared`, with Editor/Viewer members) and company (`org`) boards |
| `TaskManager` (`task.js`) | Task CRUD, status flow, review/approve/revision, comments |
| `NotificationManager` (`notification.js`) | Per-recipient feed, toasts, reminders |
| `PersonalPlanner` (`planner.js`) | Today planner and week calendar |
| `QuickAdd` (`quickadd.js`), `Palette` (`palette.js`) | One-line task entry; Ctrl+K search and keyboard shortcuts |
| `Sandbox` (`sandbox.js`) | Opens the app once more in a frame, on storage that is only in memory; without that storage the copy does not open |
| `Hand` (`tour-hand.js`) | The pointer in that copy: goes, presses, types, picks from lists and drags as a person does |
| `TourSteps` (`tour-steps.js`) | What the tour shows and asks, and how it knows that you did it |
| `TourDrawings` (`tour-drawings.js`) | The pictures in the tour of what that copy cannot show: the cloud, who sees what, the Windows app and its widgets |
| `Tour` (`tour.js`) | The How to Use tour: the window around that copy, with no access to your data |
| `Backup` (`backup.js`) | Your boards and plans as a JSON file, one board as a table for Excel |
| `Theme` (`theme.js`), `SignInScene` (`scene.js`) | Light / dark theme (loaded before the stylesheet); the CSS 3D board on the sign-in page |
| `BoardRenderer`, `ModalController`, `WorkspaceViews`, `TeamView` | Board, dialogs, Assigned / Review / Workload views, team & org chart |
| `ShareDialog` (`share.js`), `AccountView` (`account.js`) | Sharing a board or company project; the My account page |
| `Router`, `App` | Hash routes (`#/board/:id`, `#/today`, `#/week`, `#/assigned`, `#/review`, `#/team`, `#/dashboard`, `#/account`) and bootstrapping |

**Two backends, one UI:** `DataStore` talks to an adapter (`load`, `write`, `watch`). `LocalAdapter` uses `localStorage`; the Firestore adapter in `cloud.js` fills the same cache from live queries, so every view works the same in both modes. The permission matrix is enforced twice: in `PermissionGuard` (to hide what you cannot do) and in `firestore.rules` (the real boundary). The rules also decide who may approve a company task or switch its approval off; finer workflow details are checked in the app.

### 🔑 Permission Matrix

| Action | Owner | Manager | Employee | Personal space |
| :--- | :---: | :---: | :---: | :---: |
| Company settings, invite codes, roles, reporting lines, remove members | ✅ | — | — | — |
| Create company projects | ✅ | ✅ | — | ✅ own boards |
| Assign tasks to others | Everyone | Own team | — (self only) | Self |
| Edit / delete an assigned task | ✅ | Tasks they assigned | Request a change | ✅ |
| Move through To Do → In Progress → In Review | ✅ | ✅ | Own tasks | ✅ |
| Approve / request revision | ✅ | Their team's tasks | — | — |
| Switch off a task's approval | ✅ | Their team's tasks | — | — |
| See workload | Everyone | Own team | Self | — |
| See someone else's personal plan | ❌ | ❌ | ❌ | Owner only |

**Shared boards** (no company needed): the board owner invites and removes people and sets roles. **Editors** add, edit, assign and move tasks, and delete the ones they added (the board owner can delete any); **Viewers** read and comment, and can move tasks assigned to them. Anyone on the board can be assigned. Approval and hierarchy rules apply only to company projects.

---

## 📐 UML Use Case Diagram

```mermaid
flowchart LR
    Owner((Owner))
    Manager((Manager))
    Employee((Employee))

    subgraph System ["Vertex Kanban System"]
        UC_Org([Manage company <br/> Invites, roles, hierarchy])
        UC_Assign([Assign tasks <br/> within hierarchy])
        UC_Review([Approve / request revision])
        UC_Work([Work on tasks <br/> Move, comment, send for review])
        UC_Plan([Private planning <br/> Today & week])
        UC_Load([Team workload dashboard])
        UC_Notif([Targeted notifications])
    end

    Owner --> UC_Org
    Owner --> UC_Assign
    Owner --> UC_Review
    Owner --> UC_Load
    Manager --> UC_Assign
    Manager --> UC_Review
    Manager --> UC_Load
    Employee --> UC_Work
    Owner --> UC_Plan
    Manager --> UC_Plan
    Employee --> UC_Plan
    Employee --> UC_Notif
    Manager --> UC_Notif
```

---

## 🏛️ UML Class Diagram

```mermaid
classDiagram
    class DataStore {
        +init(adapter) void
        +all(collection) Array
        +get(collection, id) Object
        +insert(collection, doc) Object
        +update(collection, id, patch) Object
        +remove(collection, id) void
        +subscribe(listener) Function
    }
    class LocalAdapter {
        +load(collection) Array
        +write(collection, docs) void
        +watch(callback) void
    }
    class AuthManager {
        +register(data) Promise
        +login(email, password) Promise
        +getCurrentUser() Object
        +setActiveOrg(orgId) void
    }
    class OrgManager {
        +createOrg(name, ownerId) Object
        +createInvite(orgId, options) Object
        +joinWithCode(code, userId) Object
        +setRole(orgId, userId, role) Object
        +setManager(orgId, userId, managerId) Object
        +subtree(orgId, userId) Array
    }
    class PermissionGuard {
        +assignableUserIds(orgId) Array
        +canViewTask(task) Boolean
        +canEditTask(task) Boolean
        +canMoveTask(task, status) Boolean
        +canReview(task) Boolean
        +canViewPlan(plan) Boolean
    }
    class TaskManager {
        +create(data) Object
        +update(id, data) Object
        +moveTask(id, status) Object
        +submitForReview(id, note) Object
        +approve(id, note) Object
        +requestRevision(id, note) Object
    }
    class PersonalPlanner {
        +addTaskToDay(taskId, date, hour) Object
        +rollOver(date) Object
        +renderToday(date) void
        +renderWeek(date) void
    }
    class NotificationManager {
        +notify(recipientIds, payload) void
        +onStoreChange(collections, source) void
    }

    DataStore --> LocalAdapter : persists through
    AuthManager --> DataStore
    OrgManager --> DataStore
    TaskManager --> DataStore
    PersonalPlanner --> DataStore
    TaskManager --> PermissionGuard : checks
    OrgManager --> PermissionGuard : checks
    PermissionGuard --> OrgManager : reads hierarchy
    TaskManager --> NotificationManager : notifies recipients
    PersonalPlanner --> TaskManager : links company tasks
```

---

## 🔄 UML Sequence Diagram — Assignment & Approval

```mermaid
sequenceDiagram
    autonumber
    actor Boss as Owner / Manager
    participant TM as TaskManager
    participant PG as PermissionGuard
    participant NM as NotificationManager
    actor Worker as Employee

    Boss->>TM: create(task, assignee, requiresApproval)
    TM->>PG: canAssignTo(org, assignee)?
    PG-->>TM: allowed (assignee is in Boss's team)
    TM->>NM: notify(assignee, "assigned you")
    NM-->>Worker: Toast + feed entry (live in another tab)
    Worker->>TM: moveTask(id, "done")
    TM->>PG: canMoveTask? (approval required)
    TM->>TM: submitForReview instead → status "inreview"
    TM->>NM: notify(reviewer, "sent for review")
    alt Approve
        Boss->>TM: approve(id)
        TM->>NM: notify(assignee, "approved")
    else Request revision
        Boss->>TM: requestRevision(id, note)
        TM->>NM: notify(assignee, "requested a revision", note)
    end
```

---

## 🧪 Demo Company

On the sign-in screen choose **✨ Explore the demo company**. It creates a fictional company on this device with an owner (Deniz), two managers (Mert, Elif) and three employees, plus projects, tasks in review, personal plans and a shared board ("Weekend Hackathon", owned by Can). Switch people from **Demo · view as** at the bottom of the sidebar, or open a second tab and pick someone else there to see changes arrive live.

Demo accounts sign in with their Vertex ID (for example `@deniz.arslan`, `@can.ozturk`) and the password `demo`. Mert has a pending invitation to Can's board. Invite links to try: `#invite=VX-DEMO-TEAM` (joins the company under Mert) and `#invite=PJ-DEMO-HACK` (joins the hackathon board as Editor).

---

## 💻 Running Locally

Vertex Kanban is a zero-build client-side application.

- **Quickest:** open `index.html` in a browser. It runs in **local mode** (data in this browser).
- **Recommended:** serve the folder, e.g. `python -m http.server 8000` or `npx http-server -p 8000`, then open `http://localhost:8000`. Cloud mode needs this (it loads the Firebase SDK as ES modules, which browsers block on `file://`).

### 💾 Local mode data
- Data lives in `localStorage` under keys prefixed with `vx2:`. Data from earlier versions (`vertex_*` keys) is migrated once and left in place; accounts created before Vertex IDs existed get one automatically.
- Invites and shared boards work between accounts in the same browser profile (each tab can be a different person), not across devices.
- To reset, clear the site data in Developer Tools or run `localStorage.clear()`.

---

## ☁ Cloud Mode (Firebase)

Firebase's free Spark plan covers everything Vertex uses (Authentication + Cloud Firestore).

### 1. Set up the Firebase project (once)
1. In the [Firebase Console](https://console.firebase.google.com), open the project (here `vertex-kanban`).
2. **Authentication → Sign-in method →** enable **Email/Password**.
3. **Authentication → Settings → Authorized domains →** add the domain you deploy to (for example `vertex-kanban.vercel.app`). `localhost` is allowed by default.
4. **Firestore Database → Create database** (production mode, a region near your users).
5. **Project settings → Your apps →** add a **Web** app if there is none and copy its config.

### 2. Connect the app
Fill `apiKey` and `appId` in [`js/firebase-config.js`](js/firebase-config.js). These values identify the project and are not secrets; the security rules protect the data. While they hold placeholders, the app stays in local mode.

### 3. Deploy the security rules
```bash
npm install -g firebase-tools
firebase login
firebase deploy --only firestore:rules
```
Without this step Firestore keeps its default rules, which block the app.

**Updating from 1.3.1 or earlier:** publish the website and the Windows app *before* these rules. Since then nobody can list
all profiles any more, and an app of 1.3.1 or earlier needs that list to sign in: with the new rules it cannot
finish signing in until it is updated (the profile stays as it was). The new app works with the old rules too.

### 4. Host it
Any static host works (Vercel as today, or `firebase deploy --only hosting`). The sidebar shows **☁ Cloud** when a tab is connected and **💻 Local mode** otherwise.

### 5. Keep the API key to Vertex (recommended)
Every visitor's browser downloads `apiKey`, so anyone can copy it. That cannot be avoided in a browser app, and it does not expose data: the security rules still decide who reads and writes what. These two steps stop a copied key from being used outside Vertex.

**Limit the key** in [Google Cloud Console](https://console.cloud.google.com) → APIs & Services → Credentials → *Browser key (auto created by Firebase)*:
- **Application restrictions → Websites:** `https://vertex-kanban.vercel.app/*`, `https://vertex-kanban.web.app/*`, `https://vertex-kanban.firebaseapp.com/*`, and `http://tauri.localhost/*` for the Windows app. Vercel preview links then cannot sign in to the cloud; their demo still works.
- **API restrictions:** Identity Toolkit API, Token Service API, Cloud Firestore API.

This stops other websites. A script can still pretend to be your site, which is what App Check is for.

**Turn on App Check:**
1. Firebase Console → **App Check** → register the web app with **reCAPTCHA v3**. Domains: `vertex-kanban.vercel.app`, `vertex-kanban.web.app`, `vertex-kanban.firebaseapp.com`, `tauri.localhost` (Windows app), `localhost`.
2. Put the site key in [`js/firebase-config.js`](js/firebase-config.js) → `appCheck.siteKey` and deploy. For reCAPTCHA Enterprise, set `provider: 'recaptcha-enterprise'`. The site key is public too.
3. Leave it **unenforced** for a few days. App Check → APIs shows how many requests are verified, and some are not: old tabs, the Windows app if reCAPTCHA does not vouch for it there. Check that signing in on the site *and* in the Windows app keeps working.
4. Then **Enforce** for Cloud Firestore, and for Authentication if the console offers it. From then on, requests without a valid App Check token are refused, even with the right key.

With a site key set, cloud mode loads Google's reCAPTCHA. It shows its badge in the bottom-right corner, and Google sees the visit, which is worth a line in your privacy notice. The demo and local mode never load it. The emulator never uses App Check.

### How it behaves
- **Accounts:** sign up with email + password; the Vertex ID (`@username`) is reserved in Firestore so it stays unique. In cloud mode you sign in with your **email**; the Vertex ID is how teammates find and invite you (it is never mapped back to an email publicly).
- **Keep me signed in:** checked keeps you signed in on the device; unchecked signs you out when the tab closes (handy for testing two accounts in two tabs).
- **Who sees your profile:** your name, Vertex ID, colour and photo reach the people you share a company or a board with, and
  whoever invites you by your Vertex ID. Nobody can list or search the people who use Vertex.
- **Deleting a company board:** a manager may not see every task on it, so the board disappears at once for everyone and the
  company owner's app deletes it with all its tasks the next time it runs.
- **Invite links** (`#invite=VX-…` / `#invite=PJ-…`) can be opened before signing in: the page shows who invited you to what, then signs you up and joins.
- **The demo** always runs in local mode in that tab ("Back to cloud sign-in" returns).
- **Profile photos** are cropped, resized to 256 × 256 and re-encoded in the browser, then kept in the profile document (no Firebase Storage, so the free plan is enough). The rules accept only a base64 JPEG / PNG / WebP up to 64 KiB, on your own profile. `firestore.indexes.json` keeps the photo field out of the indexes: deploy it with `firebase deploy --only firestore:indexes`.
- **Offline / blocked SDK:** if Firebase cannot load, the tab falls back to local mode and says so.

### Testing against the Firebase Emulator Suite
No real project or login needed:
```bash
firebase emulators:start --project demo-vertex --only auth,firestore
```
Open the app with `?emulator=1` (e.g. `http://localhost:8000/?emulator=1`).

---

## ✅ Tests

- **Management use cases** (137 scenarios: accounts, invite codes, hierarchy, approval, shared boards, privacy, a sample company project, planning, quiet hours, quick add, backups, repeating tasks and the How to Use tour): `node tests/app/usecases.test.mjs` — no install needed.
- **Security rules** (192 checks against the Firestore emulator): `cd tests/rules && npm install && npm test`.

The full list of use cases is in [tests/README.md](tests/README.md).

---

## 📄 License & Contact

This project is protected by a **Proprietary License** and all rights are reserved by the author. No copying, distribution, modification, or commercial usage is permitted without direct written approval. 

### 📬 Get in Touch
If you wish to obtain licensing permissions, discuss deployment, or explore collaboration opportunities, please contact the author directly:

- **Author**: Berk Elmalı
- **Email**: [berk9elmali9@gmail.com](mailto:berk9elmali9@gmail.com)
- **GitHub**: [github.com/berkelmali](https://github.com/berkelmali)
- **Link**: [vertex-kanban.vercel.app](https://vertex-kanban.vercel.app)

Developed with ♥ by **Berk Elmalı**





