# ParambGuard — Offline-First Spatial Tree Inventory & Timber Audit PWA

> **B.Sc. Computer Science Final-Semester Project Documentation & Deployment Manual**

**ParambGuard** is an offline-first Progressive Web App (PWA) and FastAPI backend engineered to protect high-value standing timber trees—specifically **Teak (*Thekk*)**, **Jackfruit (*Plavu*)**, **Wild Jack (*Anjili*)**, and **Rosewood (*Eetti*)**—inside mixed homestead plantations (*paramb*) during softwood clear-felling operations (Rubber, *Vatta*, *Pongilyam*).

---

## 1. Abstract & Problem Statement

During softwood logging contracts in Kerala's midland mixed plantations, high-value protected hardwoods standing alongside old rubber trees are vulnerable to accidental felling or unauthorized extraction. Existing paper lists lack tamper-evident spatial proof, while cloud-only mapping apps fail under dense tree canopy and poor rural cellular connectivity.

**ParambGuard** solves this through:
1. **Offline-First Edge Persistence**: Immediate IndexedDB writes (`Dexie.js`) backed by a `syncQueue` and Last-Write-Wins (LWW) batch reconciliation (`POST /api/sync`).
2. **Pure Hardware Spatial Sensor Fusion**: Real `navigator.geolocation.watchPosition` (`enableHighAccuracy: true`) with live accuracy rings, 5-second weighted centroid averaging (`1 / accuracy^2`, discarding fixes worse than `12m`), live `DeviceOrientationEvent` magnetometer sightlines, HTTPS origin checks, and pace-bearing anchor tree offsets (`anchor_tree_id`) for trees 2–5 meters apart.
3. **Cryptographic Pre-Cut Sealing**: Deterministic SHA-256 baseline hashing (`POST /api/plots/{id}/lock`) prior to contractor entry.
4. **Proximity-Triggered Field Audit & PDF Evidence**: Interactive Esri satellite/OSM map with a live 8-meter proximity radar and multi-page `jsPDF` audit reports embedding baseline and post-logging verification thumbnails.

---

## 2. System Architecture & SDLC Overview

### 2.1 Layered Architecture

```mermaid
flowchart TD
    UI["Mobile-First React 18 + Tailwind PWA UI"] --> SENSORS["Hardware Sensor Hooks (GPS Centroid + Magnetometer + HTTPS Check)"]
    UI --> MAP["React-Leaflet Map (Esri Satellite / OSM + Accuracy Ring + 8m Radar)"]
    UI --> PDF["jsPDF + AutoTable Tamper-Evident PDF Generator"]
    UI --> DEXIE["Dexie.js IndexedDB (plots, trees, syncQueue)"]
    DEXIE -->|"POST /api/sync (LWW batch)"| API["FastAPI REST + Sync Engine"]
    UI -->|"POST /api/plots/{id}/lock"| API
    API --> ORM["Async SQLAlchemy 2.0 ORM"]
    ORM --> DB["SQLite (aiosqlite + WAL + Foreign Keys)"]
```

### 2.2 Software Development Life Cycle (Agile-Iterative SDLC)

1. **Requirement Analysis**: Field analysis of Kerala *paramb* timber-logging disputes, dense-canopy GPS drift (`> 12m`), HTTPS mobile sensor constraints, and zero-connectivity operation.
2. **System & Database Design**: Relational schema (`Plot` and `ProtectedTree` with self-referential anchor FK), deterministic SHA-256 canonical JSON hashing, and IndexedDB mirror schema.
3. **Backend Implementation**: Asynchronous FastAPI API (`SQLAlchemy[asyncio]`, `aiosqlite`, `Pydantic v2`) with idempotent seeding, LWW conflict resolution, and locked-baseline immutability.
4. **Frontend PWA & Spatial Engine**: Vite PWA service worker precaching (`vite-plugin-pwa`), HTML5 Canvas JPEG compression (`900px`, quality `0.72`), real hardware GPS/compass status diagnostics, and high-contrast `#064E3B` forest-emerald touch UI (`min-h-12`).
5. **Verification & Integration Testing**: Automated `pytest` async endpoint tests, `Vitest` + `fake-indexeddb` spatial/sync/sensor/PDF unit tests, ESLint static checks, and production Vite bundle verification.

---

## 3. Entity-Relationship (ER) Schema & Data Flow Diagram

### 3.1 Entity-Relationship Diagram

```mermaid
erDiagram
    PLOT ||--o{ PROTECTED_TREE : contains
    PROTECTED_TREE ||--o{ PROTECTED_TREE : anchors

    PLOT {
        int id PK
        string client_uuid UK
        string name
        string location_text
        string contractor_name
        string contract_start
        string contract_end
        text boundary_geojson
        string baseline_hash
        boolean is_locked
        datetime created_at
        datetime updated_at
    }

    PROTECTED_TREE {
        int id PK
        string client_uuid UK
        int plot_id FK
        string tag_code
        string species
        float latitude
        float longitude
        float gps_accuracy_m
        float compass_bearing
        string cardinal_dir
        float girth_cm
        int anchor_tree_id FK
        int relative_steps
        float relative_bearing
        text trunk_photo_b64
        text context_photo_b64
        string audit_status
        text audit_notes
        text audit_photo_b64
        datetime updated_at
    }
```

### 3.2 Data Flow Diagram (DFD)

```mermaid
flowchart LR
    LANDOWNER["Landowner / Auditor"] -->|"1. Capture 5s Hardware GPS + Dual Photos"| CLIENT["ParambGuard PWA Client"]
    CLIENT -->|"2. Write sync_status = pending"| IDB["IndexedDB (Dexie + syncQueue)"]
    IDB -->|"3. Auto-sync or Sync Now"| SYNC["POST /api/sync (LWW Check)"]
    SYNC -->|"4. Persist & Return Plot State"| SQLITE["SQLite Database"]
    LANDOWNER -->|"5. Lock Pre-Cut Inventory"| LOCK["POST /api/plots/{id}/lock"]
    LOCK -->|"6. Compute SHA-256 Digest"| SQLITE
    LANDOWNER -->|"7. Walk Within 8m Hardware Radar"| AUDIT["AuditVerifyModal (Standing / Missing)"]
    AUDIT -->|"8. Export Evidence"| PDFOUT["Multi-Page Audit PDF"]
```

---

## 4. Mathematical Formulations

### 4.1 Inverse-Variance Weighted GPS Centroid Averaging
Over a 5-second `navigator.geolocation.watchPosition()` sampling window (`enableHighAccuracy: true`), let $S = \{(\phi_i, \lambda_i, \sigma_i)\}$ denote collected fixes where $\sigma_i$ is horizontal accuracy (`coords.accuracy`) in meters. Samples with $\sigma_i > 12\text{ m}$ are discarded. For the remaining valid subset $S'$, each sample receives inverse-variance weight:

$$w_i = \frac{1}{\max(\sigma_i, 0.5)^2}$$

The weighted centroid $(\bar{\phi}, \bar{\lambda})$ and combined standard error $\bar{\sigma}$ are:

$$\bar{\phi} = \frac{\sum_{i \in S'} w_i \phi_i}{\sum_{i \in S'} w_i}, \qquad \bar{\lambda} = \frac{\sum_{i \in S'} w_i \lambda_i}{\sum_{i \in S'} w_i}, \qquad \bar{\sigma} = \frac{1}{\sqrt{\sum_{i \in S'} w_i}}$$

### 4.2 Haversine Great-Circle Distance
Given landowner coordinates $(\phi_1, \lambda_1)$ and a tagged tree $(\phi_2, \lambda_2)$ in radians with WGS-84 mean Earth radius $R = 6{,}371{,}000\text{ m}$:

$$a = \sin^2\!\left(\frac{\phi_2 - \phi_1}{2}\right) + \cos(\phi_1)\cos(\phi_2)\sin^2\!\left(\frac{\lambda_2 - \lambda_1}{2}\right)$$

$$d = 2R \cdot \operatorname{atan2}\!\left(\sqrt{a}, \sqrt{1 - a}\right)$$

The Field Audit Mode proximity radar triggers `AuditVerifyModal` automatically when $d \le 8.0\text{ m}$ for the nearest `PENDING` tree.

### 4.3 Forward Initial Azimuth Bearing & Anchor Dead-Reckoning
The compass azimuth $\theta \in [0^\circ, 360^\circ)$ from landowner to target tree is:

$$y = \sin(\lambda_2 - \lambda_1)\cos(\phi_2), \qquad x = \cos(\phi_1)\sin(\phi_2) - \sin(\phi_1)\cos(\phi_2)\cos(\lambda_2 - \lambda_1)$$

$$\theta = \left(\operatorname{deg}(\operatorname{atan2}(y, x)) + 360^\circ\right) \bmod 360^\circ$$

For trees spaced $2\text{–}5\text{ m}$ apart under dense rubber canopy, an anchor tree $(\phi_a, \lambda_a)$ and pace offset $n$ steps (step length $L = 0.75\text{ m}$, angular distance $\delta = nL / R$) at bearing $\theta_r$ project coordinates via spherical destination geometry:

$$\phi_t = \arcsin\!\left(\sin\phi_a\cos\delta + \cos\phi_a\sin\delta\cos\theta_r\right)$$

$$\lambda_t = \lambda_a + \operatorname{atan2}\!\left(\sin\theta_r\sin\delta\cos\phi_a,\; \cos\delta - \sin\phi_a\sin\phi_t\right)$$

### 4.4 Deterministic SHA-256 Baseline Integrity Hashing
When `POST /api/plots/{id}/lock` is invoked, all protected trees in the plot are sorted deterministically by `(tag_code, client_uuid)` and serialized into canonical compact JSON (`sort_keys=True`, `separators=(",", ":")`) over the five baseline attributes:

$$H = \operatorname{SHA256}\!\left(\operatorname{JSON}_{\text{canonical}}\!\left[\{\texttt{tag\_code}, \texttt{species}, \texttt{latitude}, \texttt{longitude}, \texttt{girth\_cm}\}_{i=1}^{N}\right]\right)$$

Once locked (`is_locked = True`), baseline coordinates, species, tag codes, and girths remain immutable while field audit statuses (`VERIFIED_STANDING` / `FLAGGED_MISSING`) continue updating cleanly.

---

## 5. Repository Structure & API Reference

```text
paramb-guard-pwa/
├── backend/
│   ├── app/
│   │   ├── config.py          # DATABASE_URL & CORS settings
│   │   ├── database.py        # Async SQLAlchemy engine & SQLite PRAGMAs
│   │   ├── main.py            # FastAPI routes & CORS middleware
│   │   ├── models.py          # Plot & ProtectedTree ORM models
│   │   ├── schemas.py         # Pydantic v2 schemas & UTC normalization
│   │   ├── seed_data.py       # Vengola North demo plot & SVG base64 assets
│   │   └── services.py        # SHA-256 lock, LWW sync, seeding logic
│   ├── main.py                # ASGI shim (`uvicorn main:app`)
│   ├── tests/test_api.py      # Async pytest suite
│   ├── pytest.ini
│   └── requirements.txt
└── frontend/
    ├── public/icons/          # PWA icons (192x192 PNG, 512x512 PNG, SVG)
    ├── src/
    │   ├── api/client.js      # FastAPI HTTP client with HTTPS/proxy awareness
    │   ├── db/offlineDb.js    # Dexie.js IndexedDB store, syncQueue, offline seed
    │   ├── hooks/useFieldSensors.js # Real GPS watch, lock quality, magnetometer
    │   ├── utils/
    │   │   ├── spatialMath.js
    │   │   ├── pdfGenerator.js
    │   │   ├── leafletSetup.js
    │   │   └── demoSvgs.js
    │   ├── components/
    │   │   ├── HardwareStatusStrip.jsx
    │   │   ├── StatusHeader.jsx
    │   │   ├── PlotMapView.jsx
    │   │   ├── TagTreeModal.jsx
    │   │   ├── AuditVerifyModal.jsx
    │   │   ├── AuditReportDashboard.jsx
    │   │   ├── NewParambModal.jsx
    │   │   ├── FieldSensorPanel.jsx
    │   │   └── TreeInventoryList.jsx
    │   ├── App.jsx
    │   └── main.jsx
    ├── eslint.config.js
    ├── package.json
    ├── tailwind.config.js
    └── vite.config.js
```

### API Endpoints
- `GET /api/health` — Health check (`{"status": "ok"}`)
- `POST /api/plots` — Create a new plot
- `GET /api/plots` — List plots (`?include_trees=true` embeds full tree list)
- `GET /api/plots/{id}` — Retrieve single plot with tagged trees
- `POST /api/plots/{id}/lock` — Seal baseline with SHA-256 hash (`{ "plot_id": id, "baseline_hash": hash }`)
- `POST /api/sync` — Batch-upsert plots & trees by `client_uuid` (LWW via `updated_at`)
- `GET /api/seed` — Idempotently create **Vengola North Rubber & Teak Paramb** (6 trees: 3 `PENDING`, 2 `VERIFIED_STANDING`, 1 `FLAGGED_MISSING`)

---

## 6. Local Startup Instructions

### 6.1 Start Backend (Python 3.11+)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```
*(Defaults to `sqlite+aiosqlite:///./parambguard.db`; override via `DATABASE_URL` environment variable.)*

Run backend tests:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### 6.2 Start Frontend PWA (Node.js 18+)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. Run lint, tests, and production PWA build:
```powershell
cd frontend
npm run lint
npm test
npm run build
```

---

## 7. Mobile HTTPS Field Testing & Cloud Deployment

### 7.1 Why HTTPS Is Required for Outdoor Mobile Hardware
Mobile browsers (Chrome on Android, Safari on iOS) strictly require an **HTTPS secure context** to grant access to `navigator.geolocation.watchPosition()` (`enableHighAccuracy: true`), `DeviceOrientationEvent` magnetometer heading, rear camera capture, and Service Worker PWA installation. ParambGuard's `HardwareStatusStrip` checks `window.isSecureContext` and `navigator.permissions` in real time, prompting landowners if GPS/compass permissions or HTTPS are missing.

For rapid field testing from a local laptop over HTTPS:
```powershell
# Terminal 1: FastAPI backend on port 8000
cd backend
.\.venv\Scripts\uvicorn.exe main:app --host 0.0.0.0 --port 8000

# Terminal 2: Vite dev server (proxies /api/* to :8000 automatically)
cd frontend
npm run dev -- --host

# Terminal 3: HTTPS tunnel
cloudflared tunnel --url http://localhost:5173
```

### 7.2 Production Cloud Deployment

#### A. Deploy Backend (`/backend` on Render, Railway, or Fly.io)
1. **Build Command**: `pip install -r requirements.txt`
2. **Start Command**: `uvicorn main:app --host 0.0.0.0 --port $PORT`
3. **Environment Variables**:
   - `DATABASE_URL=sqlite+aiosqlite:////data/parambguard.db` (attach a persistent volume at `/data` so SQLite persists across restarts)
   - `CORS_ORIGINS=https://your-parambguard-domain.vercel.app` (or `*`)

#### B. Deploy Frontend PWA (`/frontend` on Vercel, Netlify, or Cloudflare Pages)
1. **Root Directory**: `frontend`
2. **Build Command**: `npm run build`
3. **Output Directory**: `dist`
4. **Environment Variable**:
   - `VITE_API_BASE_URL=https://your-parambguard-api.onrender.com`
5. Ensure SPA fallback rewrite (`/* -> /index.html`, HTTP 200) is active so Workbox `navigateFallback` and installed home-screen PWAs boot seamlessly offline.
