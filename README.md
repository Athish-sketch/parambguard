# ParambGuard

An offline-first **Land & Tree Locator PWA** for landowners to map their property boundaries and track, photograph, and protect valuable trees (Teak, Jackfruit, Rosewood, Wild Jack, etc.) even without mobile internet.

---

## Features

- **Landowner Accounts**: Gmail + password login/signup and optional Google Sign-In.
- **3 Ways to Set Land Boundary**: Draw on a Hybrid Satellite map (with village/road search), auto-walk corners with phone GPS, or skip and draw later.
- **Offline-First Storage**: Saves all land outlines, tree coordinates, and compressed photos locally in IndexedDB (`Dexie.js`) and syncs automatically when online.
- **Live Tree Guidance**: Shows distance and compass direction to any marked tree on your land.
- **Digital Lock & PDF Export**: Locks your tree list with a SHA-256 hash and downloads a printable multi-page PDF with photos.

---

## Tech Stack

- **Frontend**: React 18, Vite, Tailwind CSS, Leaflet (`react-leaflet`), Dexie.js, `vite-plugin-pwa`, `jsPDF`
- **Backend**: Python 3.11+, FastAPI, Async SQLAlchemy, SQLite (`aiosqlite`)
- **Hosting**: Render (Backend) + Vercel (Frontend PWA)

---

## Local Setup

### 1. Backend
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`.

---

## Deployment

- **Backend (Render)**: Root directory `backend`, build `pip install -r requirements.txt`, start `uvicorn main:app --host 0.0.0.0 --port $PORT`.
- **Frontend (Vercel)**: Root directory `frontend`, framework `Vite`, env var `VITE_API_BASE_URL=<your-render-url>`.
