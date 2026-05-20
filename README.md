# Vertex KANBAN System

A premium, state-of-the-art task management application designed and developed by **Berk Elmalı**. Vertex Kanban is a responsive, highly-interactive web-based single-page application (SPA) created to streamline project planning, task visualization, and team coordination.

Developed as a modern, high-performance client-side solution, the system leverages native browser technologies to deliver rich user experiences, fluid animations, and real-time reminders without requiring heavy backend overhead.

---

## 🚀 Key Features

- **📊 Modern Kanban Board Interface**: Organize your workflows into three intuitive stages: `To Do`, `In Progress`, and `Done`.
- **🖱️ Drag & Drop Task Lifecycle**: Drag and drop cards across columns to dynamically update task status with smooth visual indicators and micro-interactions.
- **📁 Advanced Project Management**: Create multiple workspace projects, each maintaining its own independent task boards, members, and visual color identities.
- **👥 Multi-Assignee Collaboration**: Tag one or multiple members to any task with dynamic auto-suggestions and intuitive tag removals.
- **🔍 Real-Time Search & Dynamic Filters**: Perform instant fuzzy searching on titles/descriptions and filter boards by Priority or Assignee.
- **🔔 Activity Feed & Smart Notifications**: View a rich, persistent feed of updates (creations, moves, updates, deletions) and navigate directly to tasks by clicking alerts.
- **⏰ Precise Reminders & Overdue Alerts**: Configure deadline reminders with `datetime-local` selectors and receive active toast alerts when a task reaches its due time or becomes overdue.
- **🔑 Clean Session-Based Authentication**: Secure login and signup flows with local storage encryption, state verification, and personalized avatar rendering.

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

The diagram below maps the primary actors and core operations supported by Vertex Kanban, representing how a user (Berk Elmalı) interacts with the system services:

```mermaid
usecaseDiagram
    actor User as "User (Berk Elmalı)"

    rectangle "Vertex Kanban System" {
        usecase UC_Auth as "Authenticate
        (Login / Register)"
        
        usecase UC_Proj as "Workspace Management
        (Create, Switch, Delete Projects)"
        
        usecase UC_Task as "Task Management
        (Create, Edit, Delete Tasks)"
        
        usecase UC_Move as "Drag & Drop Operations
        (Transition Status Columns)"
        
        usecase UC_Search as "Fuzzy Search & Filters
        (Priority & Assignee Sorting)"
        
        usecase UC_Notif as "Real-time Notifications
        (Activity Feed Navigation)"
        
        usecase UC_Remind as "Automated Reminders
        (Overdue Alerts & DateTime Toasts)"
    }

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
    actor User as User (Berk Elmalı)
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

## 📄 License & Author

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

Developed with ♥ by **Berk Elmalı**




