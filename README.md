# Vertex KANBAN System

A premium, state-of-the-art task management application designed and developed by **Berk Elmalı**. Vertex Kanban is a responsive, highly-interactive web-based single-page application (SPA) created to streamline project planning, task visualization, and team coordination.

Developed as a modern, high-performance client-side solution, the system leverages native browser technologies to deliver rich user experiences, fluid animations, and real-time reminders without requiring heavy backend overhead.

---

## 🚀 Key Features

- **📊 Modern Kanban Board Interface**: Organize your workflows into three intuitive stages: `To Do`, `In Progress`, and `Done`.
- **🖱️ Interactive Drag & Drop Task Lifecycle**: Visually drag and drop task cards across columns to update task status in real time. State changes, visual column identities, and `localStorage` are instantly synchronized with fluid drop micro-animations.
- **📁 Advanced Project Management**: Create multiple workspace projects, each maintaining its own independent task boards, member pools, and custom theme identities.
- **👥 Multi-Assignee Collaboration**: Tag one or multiple members to any task with dynamic auto-suggestions and intuitive tag removals.
- **🔍 Real-Time Search & Dynamic Filters**: Perform instant fuzzy searching on titles/descriptions and filter boards by Priority or Assignee.
- **🔔 ID-Linked Notification & Navigation Feed**: View a rich, persistent feed of updates (creations, transitions, edits, deletions). Since **every notification is assigned the unique task ID**, clicking on a notification item (or top-right Toast alert) automatically switches the workspace to the task's project and opens the details editor modal for immediate, seamless task management.
- **⏰ Precise Reminders & Overdue Alerts**: Configure deadline reminders with `datetime-local` selectors and receive active toast alerts when a task reaches its due time or becomes overdue, with one-click direct access to the task modal.
- **🔐 Multi-User Registration & Secure Authentication**: Features a complete, dynamic registration and login system. Any user can sign up to create an isolated personalized profile. All workspaces, projects, and task databases are strictly partitioned by user account.

---

## 🛠️ Technology Stack & Architecture

Vertex Kanban relies on a modern, decoupled vanilla architecture designed for maximum performance, maintainability, and clean separation of concerns:

- **HTML5 (Semantic Layout)**: Utilizes structural elements to ensure accessibility, search engine friendliness (SEO), and standard browser accessibility compliance.
- **CSS3 (Premium Glassmorphism & Custom Properties)**: Styled fully in Vanilla CSS using CSS Custom Properties (CSS variables) for fluid theming, curated vibrant HSL colors, responsive layouts (Flexbox/Grid), and elegant dark glassmorphism effects.
- **Vanilla ES6+ JavaScript**: Implements the **Module Pattern** to scope state and behaviors securely across dedicated functional modules:
  - `AuthManager`: Handles encryption, signup/login session flows, and user identity state.
  - `ProjectManager`: Oversees multi-project creation, ownership, and active project switching.
  - `TaskManager`: Encapsulates full CRUD logic, deadline/due evaluations, and task transitions.
  - `NotificationManager`: Controls activity histories, browser toasts, and running reminders.
  - `BoardRenderer`: Handles DOM updates for Kanban lists, drag-and-drop event binds, and search filters.
  - `ModalController`: Standardizes multi-purpose forms, tag inputs, and custom confirmations.
  - `App`: Serves as the central bootstrapping coordinator linking all modules together.
- **Storage Strategy**: Employs `localStorage` for cross-session database persistence and `sessionStorage` for temporary toast throttles.

---

## 📐 UML Use Case Diagram

The diagram below maps the primary actors and core operations supported by Vertex Kanban, representing how a registered user interacts with the system services:

```mermaid
flowchart LR
    User((Registered User))
    
    subgraph System ["Vertex Kanban System"]
        UC_Auth([Authenticate <br/> Login / Register])
        UC_Proj([Workspace Management <br/> Create, Switch, Delete Projects])
        UC_Task([Task Management <br/> Create, Edit, Delete Tasks])
        UC_Move([Drag & Drop Operations <br/> Transition Status Columns])
        UC_Search([Fuzzy Search & Filters <br/> Priority & Assignee Sorting])
        UC_Notif([Real-time Notifications <br/> Activity Feed Navigation])
        UC_Remind([Automated Reminders <br/> Overdue Alerts & DateTime Toasts])
    end

    User --> UC_Auth
    User --> UC_Proj
    User --> UC_Task
    User --> UC_Move
    User --> UC_Search
    User --> UC_Notif
    User --> UC_Remind
```

---

## 🏛️ UML Class Diagram

The following diagram represents the structural modular architecture of the Vertex Kanban frontend system, documenting the public APIs, private methods, and dependencies between the managers:

```mermaid
classDiagram
    class AuthManager {
        +login(email, password) Object
        +register(name, email, password) Object
        +logout() void
        +getCurrentUser() Object
        +getInitials(name) String
    }

    class ProjectManager {
        +create(name, desc, color, userId, userName) Object
        +getByUser(userId) Array
        +getById(id) Object
        +deleteProject(id) void
        +setActive(id) void
        +getActive() String
    }

    class TaskManager {
        +create(taskData) Object
        +update(taskId, taskData) Object
        +deleteTask(taskId) void
        +getById(id) Object
        +getByProject(projectId) Array
        +updateStatus(taskId, newStatus) void
    }

    class NotificationManager {
        +create(msg, taskId) Object
        +clearAll() void
        +markAllRead() void
        +updateBadge() void
        +renderPanel() void
        +startReminderChecker() void
        +stopReminderChecker() void
    }

    class BoardRenderer {
        +render() void
        +setSearch(term) void
        +setPriorityFilter(priority) void
        +setAssigneeFilter(assignee) void
    }

    class ModalController {
        +init() void
        +openProjectModal() void
        +openTaskModal(status, taskId) void
        +openDetailModal(taskId) void
        +showConfirm(title, msg, onConfirm) void
        +updateAssigneeSuggestions() void
    }

    class App {
        +init() void
        -showAuthView() void
        -showAppView(user) void
        -renderSidebar() void
        -onProjectSwitch() void
        +viewTask(taskId) void
        +editTask(taskId) void
        +confirmDeleteTask(taskId) void
    }

    App --> AuthManager : Coordinates session state
    App --> ProjectManager : Queries workspaces
    App --> TaskManager : Manages board tasks
    App --> NotificationManager : Dispatches reminder timers
    App --> BoardRenderer : Directs list view updates
    App --> ModalController : Binds workspace forms
    BoardRenderer --> TaskManager : Fetches tasks for active project
    ModalController --> TaskManager : Saves edited task values
```

---

## 🔄 UML Sequence Diagram

This sequence diagram illustrates the lifecycle of a task card transition, detailing how a drag-and-drop status update flows dynamically through the system components, updates LocalStorage, and triggers activity feeds and UI toasts:

```mermaid
sequenceDiagram
    autonumber
    actor User as Registered User
    participant BR as BoardRenderer
    participant TM as TaskManager
    participant NM as NotificationManager
    
    User->>BR: Drag task card and drop on "In Progress" column
    BR->>BR: Extract taskId and target status from event
    BR->>TM: updateStatus(taskId, "inprogress")
    activate TM
    TM->>TM: Find task by taskId in local memory
    TM->>TM: Update task.status = "inprogress"
    TM->>TM: Save updated task array to LocalStorage
    TM->>NM: create("Moved task 'Database Design' to In Progress", taskId)
    activate NM
    NM->>NM: Append new alert log to history
    NM->>NM: Persist notification log to LocalStorage
    NM->>NM: Trigger updateBadge() (increment UI counter)
    NM->>NM: Dispatch Toast popup on top-right screen
    NM-->>TM: Return success status
    deactivate NM
    TM-->>BR: Return confirmation
    deactivate TM
    BR->>BR: Redraw active columns with new layouts
    BR->>User: Render smooth drop animation & show Toast confirmation
```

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
- All project boards, authentication details, tasks, and notification feeds are stored in `localStorage` under keys prefixed with `vertex_kanban_`.
- To completely reset the application state, open your browser's Developer Tools (F12), go to the **Application/Storage** tab, and select **Clear Site Data**, or execute `localStorage.clear()` in the Console.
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





