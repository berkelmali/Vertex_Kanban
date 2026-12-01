# Vertex KANBAN System

A premium, state-of-the-art task management application designed and developed by **Berk Elmalı**. Vertex Kanban is a responsive, highly-interactive web-based single-page application (SPA) created to streamline project planning, task visualization, and team coordination.

It supports solo users and whole companies: an owner can assign work down an Owner → Manager → Employee hierarchy, approve finished work, follow team workload, while every person keeps a private daily and weekly planner that nobody else can see.

---

## 🚀 Key Features

- **📊 Modern Kanban Board Interface**: Personal boards use `To Do`, `In Progress` and `Done`; company projects add an `In Review` column for work waiting for approval.
- **🔦 Spotlight Hover Cards**: Hovering a card lifts it forward, expands its full description and reveals quick actions (Start, Send for review, Approve, ☀ Today, Edit), while the other cards in the same column fade back. Cards never get squeezed or clipped: only the card list scrolls.
- **🗂 Comfort / Stacked Density**: A top-bar switch folds cards into an overlapping deck that opens on hover — handy for long `Done` columns.
- **🆔 Vertex ID**: Every account gets a unique `@username` inside Vertex (suggested from your name, e.g. `@ayla.kilic.sen`). Sign in with it or your email, share it so people can invite you, and change it any time from **My account** — records point at an internal id, so nothing breaks.
- **📝 Richer Sign-up**: Personal, *New company* or *I'm invited* accounts; live Vertex ID availability with suggestions, password strength meter, show/hide and confirmation; recently used accounts on the device for quick sign-in.
- **🔗 Shared Boards & Invite Links**: Share any board without a company. Invite people **by Vertex ID** (they accept or decline in the app) or with a **link** (`?invite=PJ-XXXX-XXXX`) as *Editor* or *Viewer*. Opening a link signs you up or asks you to join if you are already signed in.
- **👤 My Account**: Profile, Vertex ID, avatar colour, password change, pending invitations, invite codes, and every company and shared board you belong to.
- **🏢 Companies, Roles & Hierarchy**: Create a company (you become the **Owner**), invite people with codes or links, and arrange them as **Owner → Manager → Employee**. Start flat and add managers later.
- **📌 Hierarchical Assignment**: Owners assign to anyone, managers to themselves and their team, employees only to themselves. Each person sees the company tasks their position allows.
- **✅ Approval Workflow**: Mark a task "Require approval when completed". The assignee sends it to **In Review** with a note; the owner, the assigner or the assignee's manager **approves** it or **requests a revision** with feedback.
- **☀ Private Personal Planning**: *Today* (Top 3 focus, hourly time blocks 08:00–22:00, private to-dos, notes) and *This week* calendar. Drag company tasks onto your timeline; their status stays in sync while your plan stays visible only to you — bosses included.
- **📈 Team Workload Dashboard**: Active, in-review, overdue and recently done work per person, with quick reassignment.
- **🔔 Targeted Notifications**: Every notification has a recipient: "assigned you", "sent for review", "approved", "requested a revision", comments and change requests. Clicking one opens the task. Text from other users is always escaped.
- **👥 Live Multi-User on One Device**: Sessions are per browser tab, and tabs sync instantly — sign in as the boss in one tab and as an employee in another to watch assignments and approvals arrive live.
- **🔍 Real-Time Search & Filters**, **⏰ Reminders & Overdue Alerts**, **🔐 Salted SHA-256 passwords** (older accounts are upgraded on their next login).

---

## 🛠️ Technology Stack & Architecture

Vanilla HTML5, CSS3 and ES6+ JavaScript with no build step. Modules follow the **Module Pattern**, and all business modules talk to a storage abstraction instead of `localStorage` directly:

| Module | Responsibility |
| :--- | :--- |
| `DataStore` + `LocalAdapter` (`storage.js`) | In-memory cache, persistence adapter, change events, cross-tab sync, one-time migration of v1 data |
| `AuthManager` (`auth.js`) | Accounts, Vertex ID, sign-in by email or ID, per-tab sessions, active company, profile & password |
| `OrgManager` (`org.js`) | Companies, members, reporting lines, company invite links |
| `InviteManager` (`invites.js`) | Invite links (`VX-…` company, `PJ-…` board) and invitations by Vertex ID, accept/decline |
| `PermissionGuard` (`permissions.js`) | Every rule of the permission matrix (RBAC + hierarchy) |
| `ProjectManager` (`project.js`) | Personal (`personal`), shared (`shared`, with Editor/Viewer members) and company (`org`) boards |
| `TaskManager` (`task.js`) | Task CRUD, status flow, review/approve/revision, comments |
| `NotificationManager` (`notification.js`) | Per-recipient feed, toasts, reminders |
| `PersonalPlanner` (`planner.js`) | Today planner and week calendar |
| `BoardRenderer`, `ModalController`, `WorkspaceViews`, `TeamView` | Board, dialogs, Assigned / Review / Workload views, team & org chart |
| `ShareDialog` (`share.js`), `AccountView` (`account.js`) | Sharing a board or company project; the My account page |
| `Router`, `App` | Hash routes (`#/board/:id`, `#/today`, `#/week`, `#/assigned`, `#/review`, `#/team`, `#/dashboard`, `#/account`) and bootstrapping |

**Backend-ready:** an adapter only has to implement `load`, `write` and `watch`. A Firebase (Firestore + Auth) adapter can fill the cache from `onSnapshot` and the UI stays unchanged. The same permission rules must then also be enforced server-side with Firestore security rules.

### 🔑 Permission Matrix

| Action | Owner | Manager | Employee | Personal space |
| :--- | :---: | :---: | :---: | :---: |
| Company settings, invite codes, roles, reporting lines, remove members | ✅ | — | — | — |
| Create company projects | ✅ | ✅ | — | ✅ own boards |
| Assign tasks to others | Everyone | Own team | — (self only) | Self |
| Edit / delete an assigned task | ✅ | Tasks they assigned | Request a change | ✅ |
| Move through To Do → In Progress → In Review | ✅ | ✅ | Own tasks | ✅ |
| Approve / request revision | ✅ | Their team's tasks | — | — |
| See workload | Everyone | Own team | Self | — |
| See someone else's personal plan | ❌ | ❌ | ❌ | Owner only |

**Shared boards** (no company needed): the board owner invites and removes people and sets roles. **Editors** add, edit, assign, move and delete tasks; **Viewers** read and comment, and can move tasks assigned to them. Anyone on the board can be assigned. Approval and hierarchy rules apply only to company projects.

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

Demo accounts sign in with their Vertex ID (for example `@deniz.arslan`, `@can.ozturk`) and the password `demo`. Mert has a pending invitation to Can's board. Invite links to try: `?invite=VX-DEMO-TEAM` (joins the company under Mert) and `?invite=PJ-DEMO-HACK` (joins the hackathon board as Editor).

---

## 💻 Running & Deploying Locally

Vertex Kanban is built as an ultra-fast, zero-dependency client-side application. No database installations or heavy server runtimes are required.

### 🔌 Direct Launch
Simply open `index.html` in any modern web browser (Chrome, Firefox, Edge, Safari) to run the application immediately.

### 🌐 Using a Local Development Server
To experience the full functionality of premium features (such as module resolution, asset loading, and persistent browser configurations) without CORS issues, it is recommended to run a lightweight server:

**Option A: Python HTTP Server (Built-in)**
```bash
# Python 3
python -m http.server 8000
```
Then navigate to `http://localhost:8000` in your browser.

**Option B: Node.js http-server (NPM)**
```bash
# Run instantly with npx
npx http-server -p 8000
```
Then navigate to `http://localhost:8000` in your browser.

### 💾 Data Persistence & Clearing
- Data lives in `localStorage` under keys prefixed with `vx2:` (`users`, `orgs`, `members`, `invites`, `projects`, `tasks`, `comments`, `plans`, `notifications`). Data from earlier versions (`vertex_*` keys) is migrated once on first load and left in place; accounts created before Vertex IDs existed get one automatically.
- Because storage is local, invites and shared boards work between accounts in the same browser profile (each tab can be a different person). Sharing across devices needs the cloud adapter (planned: Firebase), which can keep the same Vertex ID and invite model.
- To reset everything, open Developer Tools (F12) → **Application/Storage** → **Clear Site Data**, or run `localStorage.clear()` in the Console.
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





