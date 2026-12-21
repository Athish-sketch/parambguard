# ParambGuard — Offline-First Land & Spatial Tree Locator PWA

> **B.Sc. Computer Science Final-Semester Project & Technical Manual**

**ParambGuard** is an offline-first Progressive Web App (PWA) and FastAPI backend built for **landowners** to map their property boundaries and locate, photograph, and protect high-value standing trees—such as **Teak (*Thekk*)**, **Jackfruit (*Plavu*)**, **Wild Jack (*Anjili*)**, and **Rosewood (*Eetti*)**—on mixed plantations (*paramb*), even in zero-connectivity rural areas.

---

## 1. Key Features

- **Landowner-First Accounts & Gmail Verification**:
  - Gmail + password **Log In / Sign Up** (`scrypt` salted password hashing + HMAC-SHA256 bearer tokens) plus optional **Continue with Google** OAuth 2.0 (`VITE_GOOGLE_CLIENT_ID`).
  - Automatic Gmail format validation, disposable/temporary domain blocking, and DNS MX verification (`POST /api/auth/verify-email`).
  - Per-landowner plot isolation via `owner_email`.
- **Flexible Land Boundary Mapping (3 `OR` Modes)**:
  1. **Draw on Hybrid Satellite Map**: Esri Satellite imagery overlaid with transparent road & place-name labels + OpenStreetMap Nominatim place search bar (ideal for large plots).
  2. **Walk Corners (Auto-GPS Perimeter)**: Uses `navigator.geolocation.watchPosition` (`enableHighAccuracy: true`) to automatically capture corners every `6m` (discarding fixes `> 15m`), or manual corner capture with live area calculation in **acres** and **cents**.
  3. **Skip for Now**: Save the land immediately and outline or walk the boundary later from **My Map**.
- **Pure Real-World Hardware Spatial Tracking**:
  - 5-second weighted GPS centroid averaging (`1 / accuracy^2`, discarding fixes worse than `12m`).
  - Live `DeviceOrientationEvent` magnetometer heading, HTTPS secure-context indicator, and GPS lock quality status (`GPS Ready`, `Finding your location...`, etc.).
  - **Measure From Nearby Tree** (step count + compass direction) for closely spaced trees under dense canopy.
- **Offline-First Storage & Backup Sync**:
  - Immediate local persistence in IndexedDB (`Dexie.js`) with a `syncQueue` and Last-Write-Wins (LWW) batch reconciliation (`POST /api/sync`).
  - Automatic HTML5 Canvas photo compression (`maxWidth: 900px`, JPEG quality `0.72`).
- **Cryptographic Lock & Printable PDF Reports**:
  - Deterministic SHA-256 baseline lock (`POST /api/plots/{id}/lock`) so original tree records cannot be altered.
  - Multi-page `jsPDF` + `jspdf-autotable` PDF report (`ParambGuard_<LandName>_Trees.pdf`) with area, SHA-256 proof hash, coordinates, and embedded tree photos.

---

## 2. System Architecture & SDLC Overview

### 2.1 Layered Architecture

```mermaid
flowchart TD
    UI["Mobile-First React 18 + Tailwind PWA (Plus Jakarta Sans)"] --> AUTH["Gmail / Google OAuth Login"]
    UI --> SENSORS["Hardware Sensor Hooks (5s GPS Centroid + Magnetometer)"]
    UI --> MAP["React-Leaflet Map (Hybrid Satellite + Place Search + 8m Radar)"]
    UI --> PDF["jsPDF + AutoTable PDF Report Generator"]
    UI --> DEXIE["Dexie.js IndexedDB (plots, trees, syncQueue)"]
    DEXIE -->|"POST /api/sync (LWW batch)"| API["FastAPI REST + Auth & Sync Engine"]
    AUTH -->|"POST /api/auth/*"| API
    UI -->|"POST /api/plots/{id}/lock"| API
    API --> ORM["Async SQLAlchemy 2.0 ORM"]
    ORM --> DB["SQLite (aiosqlite + WAL + Foreign Keys)"]
```

### 2.2 Software Development Life Cycle (Agile-Iterative SDLC)

1. **Requirement Analysis**: Domain study of Kerala *paramb* tree protection, dense-canopy GPS drift (`> 12m`), HTTPS mobile sensor constraints, and zero-connectivity field usage.
2. **System & Database Design**: Multi-user relational schema (`User`, `Plot`, `ProtectedTree` with self-referential `anchor_tree_id`), deterministic SHA-256 canonical JSON hashing, and IndexedDB mirror schema.
3. **Backend Implementation**: Asynchronous FastAPI API (`SQLAlchemy[asyncio]`, `aiosqlite`, `Pydantic v2`, `dnspython`) with Gmail/Google auth, LWW sync, and locked-baseline protection.
4. **Frontend PWA & Spatial Engine**: Vite PWA service worker precaching (`vite-plugin-pwa`), bundled offline `Plus Jakarta Sans` typography, HTML5 Canvas JPEG compression, Hybrid Satellite + Nominatim place search, and a sunlit nature-themed UI (`#1b4332` / `#f4f7f2`, `min-h-12` touch targets).
5. **Verification & Cloud Deployment**: Automated `pytest` async endpoint tests, `Vitest` + `fake-indexeddb` unit tests, ESLint static checks, and production HTTPS deployment on **Render** + **Vercel**.

---

## 3. Entity-Relationship (ER) Schema & Data Flow Diagram

### 3.1 Entity-Relationship Diagram

```mermaid
erDiagram
    USER ||--o{ PLOT : owns
    PLOT ||--o{ PROTECTED_TREE : contains
    PROTECTED_TREE ||--o{ PROTECTED_TREE : anchors

    USER {
        int id PK
        string email UK
        string full_name
        string password_hash
        boolean is_gmail
        datetime created_at
    }

    PLOT {
        int id PK
        string client_uuid UK
        string owner_email FK
        string name
        string location_text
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
    LANDOWNER["Landowner"] -->|"1. Gmail / Google Sign-In"| AUTH["Auth & Session Token"]
    LANDOWNER -->|"2. Draw / Walk / Skip Boundary + Mark Trees"| CLIENT["ParambGuard PWA Client"]
    CLIENT -->|"3. Write sync_status = pending"| IDB["IndexedDB (Dexie + syncQueue)"]
    IDB -->|"4. Auto-sync or Sync Backup"| SYNC["POST /api/sync (LWW Check)"]
    SYNC -->|"5. Persist & Return Plot State"| SQLITE["SQLite Database"]
    LANDOWNER -->|"6. Lock Tree List"| LOCK["POST /api/plots/{id}/lock"]
    LOCK -->|"7. Compute SHA-256 Digest"| SQLITE
    LANDOWNER -->|"8. Walk Within 8m Guidance"| CHECK["Tree Check-In (Safe / Missing)"]
    CHECK -->|"9. Export Printable Record"| PDFOUT["Multi-Page Tree Map PDF"]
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

Walking guidance automatically opens the tree check-in card when $d \le 8.0\text{ m}$ for the nearest unchecked tree.

### 4.3 Forward Initial Azimuth Bearing & Anchor Dead-Reckoning
The compass azimuth $\theta \in [0^\circ, 360^\circ)$ from landowner to target tree is:

$$y = \sin(\lambda_2 - \lambda_1)\cos(\phi_2), \qquad x = \cos(\phi_1)\sin(\phi_2) - \sin(\phi_1)\cos(\phi_2)\cos(\lambda_2 - \lambda_1)$$

$$\theta = \left(\operatorname{deg}(\operatorname{atan2}(y, x)) + 360^\circ\right) \bmod 360^\circ$$

For trees spaced $2\text{–}5\text{ m}$ apart under dense canopy, an anchor tree $(\phi_a, \lambda_a)$ and pace offset $n$ steps (step length $L = 0.75\text{ m}$, angular distance $\delta = nL / R$) at bearing $\theta_r$ project coordinates via spherical destination geometry:

$$\phi_t = \arcsin\!\left(\sin\phi_a\cos\delta + \cos\phi_a\sin\delta\cos\theta_r\right)$$

$$\lambda_t = \lambda_a + \operatorname{atan2}\!\left(\sin\theta_r\sin\delta\cos\phi_a,\; \cos\delta - \sin\phi_a\sin\phi_t\right)$$

### 4.4 Deterministic SHA-256 Baseline Integrity Hashing
When `POST /api/plots/{id}/lock` is invoked, all protected trees in the plot are sorted deterministically by `(tag_code, client_uuid)` and serialized into canonical compact JSON (`sort_keys=True`, `separators=(",", ":")`) over the five baseline attributes:

$$H = \operatorname{SHA256}\!\left(\operatorname{JSON}_{\text{canonical}}\!\left[\{\texttt{tag\_code}, \texttt{species}, \texttt{latitude}, \texttt{longitude}, \texttt{girth\_cm}\}_{i=1}^{N}\right]\right)$$

Once locked (`is_locked = True`), baseline coordinates, species, tag codes, and girths remain immutable while field status checks (`VERIFIED_STANDING` / `FLAGGED_MISSING`) continue updating cleanly.

---

## 5. Repository Structure & API Reference

```text
paramb-guard-pwa/
├── backend/
│   ├── app/
│   │   ├── auth.py            # Gmail validation, scrypt hashing, HMAC tokens
│   │   ├── config.py          # DATABASE_URL, CORS_ORIGINS, GOOGLE_CLIENT_ID
│   │   ├── database.py        # Async SQLAlchemy engine & SQLite PRAGMAs
│   │   ├── main.py            # FastAPI routes & CORS middleware
│   │   ├── models.py          # User, Plot & ProtectedTree ORM models
│   │   ├── schemas.py         # Pydantic v2 schemas & UTC normalization
│   │   └── services.py        # Auth, Google OAuth, SHA-256 lock, LWW sync
│   ├── main.py                # ASGI shim (`uvicorn main:app`)
│   ├── tests/test_api.py      # Async pytest suite
│   ├── pytest.ini
│   └── requirements.txt
└── frontend/
    ├── public/icons/          # PWA icons (192x192 PNG, 512x512 PNG, SVG)
    ├── src/
    │   ├── api/client.js      # FastAPI HTTP client + session & timeouts
    │   ├── db/offlineDb.js    # Dexie.js IndexedDB store & syncQueue
    │   ├── hooks/useFieldSensors.js # Real GPS watch, lock quality, magnetometer
    │   ├── utils/
    │   │   ├── emailVerifier.js
    │   │   ├── geocoding.js
    │   │   ├── leafletSetup.js
    │   │   ├── pdfGenerator.js
    │   │   └── spatialMath.js
    │   ├── components/
    │   │   ├── LoginPage.jsx
    │   │   ├── StatusHeader.jsx
    │   │   ├── HardwareStatusStrip.jsx
    │   │   ├── MapSharedControls.jsx
    │   │   ├── PlotMapView.jsx
    │   │   ├── NewParambModal.jsx
    │   │   ├── TagTreeModal.jsx
    │   │   ├── AuditVerifyModal.jsx
    │   │   ├── AuditReportDashboard.jsx
    │   │   ├── FieldSensorPanel.jsx
    │   │   └── TreeInventoryList.jsx
    │   ├── App.jsx
    │   └── main.jsx
    ├── .env.example
    ├── eslint.config.js
    ├── package.json
    ├── tailwind.config.js
    └── vite.config.js
```

### API Endpoints
- `GET /api/health` — Health check (`{"status": "ok"}`)
- `POST /api/auth/verify-email` — Validate Gmail syntax, block disposable domains, check MX records & account existence
- `POST /api/auth/register` & `POST /api/auth/login` — Landowner Gmail + password authentication
- `POST /api/auth/google` — Verify Google OAuth token & sign in / register
- `POST /api/plots` — Create a new land plot
- `GET /api/plots` — List authenticated landowner's plots (`?include_trees=true` embeds trees)
- `GET /api/plots/{id}` — Retrieve single plot with tagged trees
- `POST /api/plots/{id}/lock` — Seal tree list with SHA-256 hash
- `POST /api/sync` — Batch-upsert plots & trees by `client_uuid` (LWW via `updated_at`)

---

## 6. Local Startup & Testing

### 6.1 Backend (`/backend`, Python 3.11+)
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```
Run backend tests:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### 6.2 Frontend PWA (`/frontend`, Node.js 18+)
```powershell
cd frontend
npm install
npm run dev
```
Run lint, tests, and production PWA build:
```powershell
cd frontend
npm run lint
npm test
npm run build
```

---

## 7. Production Hosting (Render + Vercel)

1. **Backend on Render**:
   - **Root Directory**: `backend`
   - **Build Command**: `pip install -r requirements.txt`
   - **Start Command**: `uvicorn main:app --host 0.0.0.0 --port $PORT`
   - **Env Vars**: `DATABASE_URL=sqlite+aiosqlite:///./parambguard.db` (or `sqlite+aiosqlite:////data/parambguard.db` with a persistent disk), `PARAMBGUARD_SECRET_KEY=<random-secret>`, `CORS_ORIGINS=https://your-app.vercel.app`.
2. **Frontend PWA on Vercel**:
   - **Root Directory**: `frontend`
   - **Framework Preset**: `Vite` (`npm run build`, output `dist`)
   - **Env Vars**: `VITE_API_BASE_URL=https://your-render-service.onrender.com` *(and optionally `VITE_GOOGLE_CLIENT_ID`)*.
