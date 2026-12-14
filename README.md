# LaneLens – Vehicle Speed Monitoring System

**Full-Stack Internship Capstone Project**

A browser-based traffic operations workspace for simulated vehicle speed telemetry, threshold enforcement, reviewer decisioning, and deterministic demo challan generation.

LaneLens accepts sample speed readings, classifies them against a configurable limit, presents them in a compact monitoring table with a speed-trend chart, and routes overspeeding cases into a Review Queue. A reviewer can approve or reject each case; approvals create a stable fictional challan ID that survives refreshes and restarts.

> The demo challan is fictional and is not a real enforcement document. The application has no login, real vehicle feeds, or payment/enforcement integration.

---

## 1. Project Objective

The primary objective of this internship project is to design and build a full-stack vehicle speed monitoring demonstration named **LaneLens**. The system showcases a clean React SPA, a small Express REST API, native SQLite persistence, a status-based review workflow, atomic decision handling, idempotent approvals, and a restrained, accessible operations dashboard.

The project focuses on:

- Simulating incoming vehicle speed readings from a browser.
- Applying a single configurable speed threshold (`60 km/h` by default).
- Distinguishing `Within limit`, `Pending`, `Approved`, and `Rejected` states.
- Giving reviewers a dedicated queue with measured speed, threshold context, notes, and decisions.
- Generating a unique demo challan on approval while guaranteeing that rejection never creates one.
- Preserving all decisions and challan IDs across refreshes and API restarts.
- Presenting the data through a responsive, token-driven interface with strong contrast and visible focus states.

---

## 2. Problem Statement

Speed-monitoring demonstrations often stop at a static list of numbers. A realistic operations view needs three connected concerns: ingestion, monitoring, and review.

LaneLens addresses the following gaps:

- **No ingestion path:** sample readings need a controlled Simulator rather than manual database edits.
- **Ambiguous status handling:** a reading must move from `Pending Review` to exactly one finalized state.
- **Non-repeatable artifacts:** repeated approval clicks must not create duplicate challan IDs.
- **Unsafe state changes:** a finalized case must not be silently flipped to a conflicting decision.
- **Poor visual hierarchy:** a dense table, chart, and review queue must remain readable on desktop and mobile.
- **Disconnected theme tokens:** colors must be defined once and reused across Monitoring, Simulator, and Review Queue.

The project solves these with a small state machine on the server, a parameterized SQLite schema, atomic review transactions, and shared CSS custom properties.

---

## 3. Key Features

### Simulator

- Vehicle selector with five demo vehicles (`VH-101` to `VH-105`).
- Quick presets for `48`, `60`, and `75 km/h`, plus a custom speed input.
- Immediate feedback showing reading ID, vehicle, speed, and resulting status.
- Direct link from a flagged result to the exact Review Queue case.
- Session table of readings submitted during the current browser session.

### Monitoring

- Two-column workspace: vehicle pass log on the left, Needs review and speed trend on the right.
- Pass log columns: **Vehicle, Time, Speed, Status, Action** with reading IDs beneath vehicle IDs.
- Status filters: All, Within limit, Pending, Approved, Rejected.
- Right-aligned tabular speed values; overspeeding speeds shown in red.
- Quiet summary line for total readings, within-limit readings, and overspeeding readings.
- Needs review card driven by real backend `pendingReview` count.
- Neutral card at zero pending cases; pale amber accent on the count and review action when cases are waiting.
- Compact SVG speed-trend chart for the latest 12 readings with a dashed threshold line and matching legend.

### Review Queue

- Overspeeding-only case list with status badges and challan IDs where applicable.
- Deep-link support through `/review-queue?case=<reading.id>`.
- Measured-speed hero with “over the current demo threshold” explanation.
- Review notes plus **Approve & issue challan** and **Reject case** actions.
- Inline printable demo challan with LaneLens branding, reading metadata, notes, and threshold.
- `View challan` link that jumps directly to the generated document.
- Legacy approval recovery for older approved rows without a challan code.

### Data Integrity

- Server-side speed validation: positive number up to `350 km/h`.
- Parameterized SQL statements on all queries.
- Atomic read-modify-write review decisions using `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`.
- Idempotent repeat approvals return the same challan ID.
- Conflicting decisions on finalized cases return `409 Conflict`.
- Unique partial index prevents duplicate non-null challan codes.
- Backward-compatible migration adds `challan_code` to older databases without data loss.

---

## 4. Technology Stack

| Layer | Technologies Used | Rationale |
| --- | --- | --- |
| **Frontend** | React 19, Vite 6, React Router 7 | Fast SPA with hot module replacement, declarative routing, and deep-linkable review cases. |
| **UI & Icons** | lucide-react, semantic HTML, custom CSS | Lightweight icon set, accessible controls, and a compact operations layout without a heavy component library. |
| **Styling & Design System** | Plain CSS, CSS custom properties, responsive CSS Grid/Flexbox, `@media print` | Single source of truth for cobalt/blue, green, amber, and red tokens; responsive 70/30 workspace; deterministic one-page challan printing. |
| **Backend** | Node.js 22+ (24 recommended), Express 4, CORS | Event-driven REST API with JSON parsing, simple middleware, and a Vite dev proxy. |
| **Database** | SQLite via built-in `node:sqlite` (`DatabaseSync`) | Native in-process SQL engine, zero external database service, ACID transactions, and parameterized queries. |
| **Validation & Review Logic** | Server-side validation, SQL transactions, status state machine, partial unique index | Prevents invalid readings, duplicate challans, and conflicting finalized decisions. |
| **Tooling** | npm, Vite dev server, `concurrently`, Git/GitHub | Standard install/build workflow, dev proxying, and source control. |
| **Verification** | `npm run build`, manual/browser walkthrough | Production bundle check plus functional verification of ingestion, review, persistence, mobile layout, and print output. |

> No external authentication provider, ORM, CSS framework, or test runner is included. Dependencies are intentionally minimal so the repository is easy to run in an internship or interview setting.

---

## 5. System Architecture

```text
Browser (React SPA, port 5173)
│
├── /                 → Monitoring
├── /demo-controls    → Simulator
└── /review-queue     → Review Queue (?case=<id> deep link)
        │
        │ fetch('/api/...')
        ▼
Vite dev proxy (/api → http://localhost:5000)
        │
        ▼
Express REST API (port 5000)
        │
        ├── GET/POST /api/readings
        ├── GET /api/readings/stats
        ├── GET /api/config
        ├── GET /api/health
        ├── GET /api/review-queue
        ├── PATCH /api/review-queue/:id
        └── DELETE /api/readings
        │
        ▼
SQLite database (server/data/monitoring.db)
```

The React layer owns presentation and form state. The Express layer owns classification, summary statistics, and review transitions. SQLite is the single source of truth for readings, decisions, notes, and challan IDs.

### 5.1 Speed Submission and Classification

```mermaid
sequenceDiagram
    autonumber
    actor Operator
    participant UI as Frontend (React)
    participant API as Backend (Express)
    participant DB as Database (SQLite)

    Operator->>UI: Select demo vehicle and submit speed
    UI->>API: POST /api/readings with speed and vehicleId
    API->>API: Validate speed and check configured limit

    alt Invalid speed
        API-->>UI: 400 Invalid speed
        UI-->>Operator: Show validation error
    else Valid speed
        alt Speed is at or below the limit
            API->>DB: Save reading with status Normal
        else Speed exceeds the limit
            API->>DB: Save reading with status Pending Review
        end
        DB-->>API: Return saved reading
        API-->>UI: Return reading ID and status
        UI-->>Operator: Show result and review link if flagged
    end
```

### 5.2 Review Decision and Demo Challan

```mermaid
sequenceDiagram
    autonumber
    actor Reviewer
    participant UI as Frontend (React)
    participant API as Backend (Express)
    participant DB as Database (SQLite)

    Reviewer->>UI: Open flagged case
    UI->>API: GET /api/review-queue
    API->>DB: Fetch overspeeding readings
    DB-->>API: Return cases and saved decisions
    API-->>UI: Return review queue
    UI-->>Reviewer: Show selected case and review controls

    Reviewer->>UI: Approve or reject with optional notes
    UI->>API: PATCH /api/review-queue/:id
    API->>DB: Begin transaction and load case

    alt Case does not exist
        API-->>UI: 404 Case not found
    else Decision conflicts with a finalized case
        API-->>UI: 409 Conflict
    else Case is already approved with a challan ID
        API-->>UI: 200 Return existing challan ID
        UI-->>Reviewer: Show saved demo challan
    else Approval needs a challan ID
        API->>DB: Save approval and challan code atomically
        Note over API,DB: For a legacy approval, preserve its review notes and timestamp
        DB-->>API: Commit and return approved case
        API-->>UI: 200 Approved with challan ID
        UI-->>Reviewer: Show printable demo challan
    else Reviewer rejects case
        API->>DB: Save rejection and commit
        API-->>UI: 200 Rejected with no challan
        UI-->>Reviewer: Show rejected status
    end
```

The diagrams describe the current simulation workflow. At the default
60 km/h limit, readings of 48 and 60 km/h are within the limit, while
75 km/h enters the Review Queue. An approved case retains its demo
challan ID across refreshes and API restarts.

---

## 6. Database Schema

The schema is created automatically on API startup. `server/data/` is gitignored so local demo data is never committed.

```sql
CREATE TABLE IF NOT EXISTS speed_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reading_code TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  speed REAL NOT NULL,
  timestamp TEXT NOT NULL,
  is_overspeeding INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  review_notes TEXT,
  reviewed_at TEXT,
  challan_code TEXT
);

-- Backward-compatible migration for older databases.
ALTER TABLE speed_readings ADD COLUMN challan_code TEXT;

-- One unique non-null challan per reading; legacy NULL rows remain valid.
CREATE UNIQUE INDEX IF NOT EXISTS idx_speed_readings_challan_code
  ON speed_readings (challan_code)
  WHERE challan_code IS NOT NULL;
```

### Reading lifecycle

```text
Submitted speed
   │
   ├── speed <= threshold ──→ Normal ("Within limit")
   │
   └── speed > threshold  ──→ Pending Review
                                  │
                                  ├── Approve ──→ Approved + DEMO-CH-####
                                  └── Reject   ──→ Rejected (no challan)
```

Challan IDs use the deterministic format `DEMO-CH-${id.padStart(4, '0')}`.

---

## 7. REST API Documentation

Base URL: `http://localhost:5000/api`

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | None | Service health, project name, and configured speed threshold. |
| `GET` | `/config` | None | Project name, threshold, and speed unit. |
| `GET` | `/readings` | None | All readings, newest first. Supports `?status=` and `?limit=`. Includes summary and threshold. |
| `GET` | `/readings/stats` | None | Counts for total, normal, overspeeding, pending, approved, rejected, plus threshold. |
| `POST` | `/readings` | None | Saves a reading. Body: `{ "speed": 75, "vehicleId": "VH-101" }`. Returns the classified reading. |
| `GET` | `/review-queue` | None | Overspeeding cases. Supports `?status=Pending Review`, `Approved`, `Rejected`, or `All`. |
| `PATCH` | `/review-queue/:id` | None | Reviews a case. Body: `{ "decision": "Approved" \| "Rejected", "notes": "..." }`. Returns the updated reading and challan ID when approved. |
| `DELETE` | `/readings` | None | Demo reset: deletes all readings and restarts the ID sequence. |

### Decision response codes

| Code | Meaning |
| --- | --- |
| `200` | Decision saved, or idempotent repeat returned. |
| `400` | Invalid reading ID, invalid decision, non-overspeeding case, or invalid speed payload. |
| `404` | Review case not found. |
| `409` | Case is already finalized with a conflicting decision. |
| `500` | Unexpected persistence or server failure. |

---

## 8. Validation, Integrity & Safety Measures

- **Input validation:** speed must be a finite number greater than `0` and at most `350`.
- **Parameterized SQL:** all user-supplied values are bound parameters, not string concatenation.
- **Atomic review:** decision, notes, timestamp, and challan code are written in one SQLite transaction.
- **Immutability:** a finalized case cannot be changed to the opposite decision.
- **Idempotency:** repeating the same approval returns the existing challan ID; legacy approvals receive exactly one missing challan.
- **Unique challans:** a partial unique index blocks duplicate non-null challan codes.
- **Safe migration:** the `challan_code` column is added only when missing; existing rows are preserved.
- **Accessible UI:** visible `:focus-visible` rings, high-contrast status chips, semantic controls, and contained horizontal table overflow on small screens.
- **Print safety:** the print stylesheet renders only the challan on a single page.

> LaneLens is a demonstration and intentionally has no authentication or authorization layer. Do not expose it publicly without adding access control.

---

## 9. Folder Structure

```text
vehicle-speed-monitoring/
├── index.html                    # HTML entry, title, theme color, favicon
├── package.json                  # Dependencies and npm scripts
├── package-lock.json             # Locked dependency tree
├── vite.config.js                # Dev server and /api proxy
├── README.md                     # Project documentation
├── server/
│   ├── config.js                 # Port, threshold, unit, project name
│   ├── db.js                     # SQLite schema, migration, indexes
│   ├── index.js                  # Express app and /api/health
│   ├── routes/
│   │   └── readings.js           # Reading, stats, config, and review endpoints
│   └── data/                     # Runtime SQLite files (gitignored)
├── src/
│   ├── main.jsx                  # React DOM entry point
│   ├── App.jsx                   # Layout and route definitions
│   ├── App.css                   # Layout, components, responsive, print styles
│   ├── index.css                 # Global tokens and focus styles
│   ├── config/
│   │   └── project.js            # Shared LaneLens naming
│   ├── components/
│   │   ├── Navbar.jsx            # Wordmark, tabs, pending badge
│   │   ├── SpeedTrendChart.jsx   # SVG trend, threshold, legend
│   │   └── AboutDemo.jsx         # Reference workflow component
│   ├── pages/
│   │   ├── Dashboard.jsx         # Monitoring
│   │   ├── DemoControls.jsx      # Simulator
│   │   └── ReviewQueue.jsx       # Review and challan
│   └── services/
│       └── readingService.js     # Frontend API client
└── dist/                         # Generated production bundle (gitignored)
```

---

## 10. Environment Variables

All variables are optional. No secrets are required for the demo.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Express API port. |
| `SPEED_THRESHOLD_KMH` | `60` | Speeds strictly above this value become `Pending Review`. |
| `DB_PATH` | `server/data/monitoring.db` | SQLite file location. |

Example using an isolated database so the local demo data is untouched:

```bash
DB_PATH=./tmp-demo.db node server/index.js
```

---

## 11. Setup and Execution Instructions

### Prerequisites

- Node.js **22 or newer** (Node 24 recommended for `node:sqlite`).
- npm (bundled with Node).

Check your version:

```bash
node -v
```

### Install

```bash
npm install
```

### Development Mode

```bash
npm run dev
```

This starts the API on `http://localhost:5000` and Vite on `http://localhost:5173`.

On some Windows Git Bash / MSYS setups, `npm run dev` can fail with `spawn cmd.exe ENOENT` because `concurrently` cannot find `cmd.exe`. Use two terminals instead:

**Terminal 1 — API**

```bash
node server/index.js
```

**Terminal 2 — Frontend**

```bash
npx vite
```

### Production Build

```bash
npm run build
npm run preview
```

`npm run build` writes the optimized SPA to `dist/`. Keep the Express API running on port 5000 while using `npm run preview`.

### URLs

- Frontend: <http://localhost:5173>
- API health: <http://localhost:5000/api/health>
- Vite preview: <http://localhost:4173>

---

## 12. Demo Walkthrough

1. Open <http://localhost:5173> and select the **Simulator** tab.
2. Choose `VH-101` and submit **48 km/h** or **60 km/h**. Both appear as `Within limit` on **Monitoring**.
3. Submit **75 km/h**. It exceeds the default threshold and is stored as `Pending Review`.
4. Use the **Review case** link in the pass log, or open **Review Queue** from the navbar.
5. Confirm the measured-speed hero, current threshold label, and reviewer notes field.
6. Click **Approve & issue challan**. A stable ID such as `DEMO-CH-0003` appears in the challan panel.
7. Refresh the page. The challan ID, notes, and decision remain unchanged.
8. Use **Print** on the challan to produce a single-page document.
9. Submit another `75 km/h` reading and reject it. No challan is generated for a rejection.
10. Return to **Monitoring** and verify the status filters, needs-review count, and updated chart legend.

---

## 13. Verification

This repository does not currently include a committed automated test runner. Perform these checks before release:

```bash
npm install
npm run build
```

Functional checklist:

- [ ] A speed at or below the threshold is saved as `Within limit`.
- [ ] A speed above the threshold appears in `Pending Review` and the Needs review card.
- [ ] The exact-case link from Simulator opens the correct review record.
- [ ] Approval creates one challan ID; repeating approval returns the same ID.
- [ ] Rejection creates no challan and cannot be reversed to approval.
- [ ] Refreshing the page preserves decisions and challan IDs.
- [ ] The challan prints on one page.
- [ ] At 390px width, navigation remains usable and table overflow stays inside its panel.
- [ ] Status chips remain readable in both desktop and mobile layouts.

---

## 14. Screenshots / Visual Progression

| View | Description |
| --- | --- |
| Monitoring | Full-width light header, LaneLens wordmark, 70/30 workspace, pass log, Needs review card, and speed trend chart. |
| Simulator | One compact form with vehicle selector, 48/60/75 presets, custom speed input, feedback line, and exact-case link. |
| Review Queue | Pending case list beside the selected detail, measured-speed hero, threshold context, notes, and decision actions. |
| Demo Challan | Printable LaneLens document with deterministic challan ID, reading metadata, reviewer notes, and current threshold. |
| Mobile | Stacked workspace, scrollable navigation tabs, contained table overflow, and readable status chips. |

---

## 15. Future Enhancements

- Per-reading historical threshold snapshots instead of a single global threshold.
- Role-based review access and audit history for decisions.
- Real sensor/device ingestion with signed payloads.
- Exportable PDF or CSV pass-log reports.
- Unit and integration tests using Node's built-in test runner.
- Persistent chart aggregation for large datasets.
- Deployment configuration for a containerized or serverless environment.

---

## 16. Internship Learning Outcomes

- **Full-Stack Development:** connected a React SPA to an Express REST API with a Vite development proxy.
- **REST API Design:** implemented clear resource routes, validation errors, and stable response shapes.
- **Database Management:** designed a SQLite schema, added a backward-compatible migration, and used parameterized queries.
- **State Machines:** modeled reading classification and reviewer decisions with explicit terminal states.
- **Transactional Integrity:** used SQLite transactions to keep decisions and demo challans consistent.
- **Frontend Engineering:** built a responsive component hierarchy with reusable services and shared tokens.
- **Accessibility & Design Systems:** applied high-contrast status colors, visible focus rings, and a single palette across all views.
- **Verification:** validated the production build and exercised the complete ingestion-to-challan workflow at desktop and mobile widths.
