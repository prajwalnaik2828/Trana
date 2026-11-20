# TRANA Field App

Offline-first field client for TRANA (Offline-First, Trust-Aware Disaster Relief Allocation Engine).
Owner: Person B. Scope: `/web/field`.

## Requirements
- Node.js v20 or newer
- npm v10 or newer

## Commands (PowerShell)

### Install dependencies
```powershell
npm install
```

### Run development server
```powershell
npm run dev
```
Starts the Vite dev server on port `5173`. Relative `/api` requests are proxied to `TRANA_API_TARGET` (default: `http://127.0.0.1:8000`).

### Run development stub server
```powershell
npm run stub
```
Starts the local simulated stub server on `http://localhost:8010`.

### Production build
```powershell
npm run build
```

## HTTPS Local Setup Notes (to be filled in Phase 0/1)
Service Workers and PWA capabilities require a secure context (`https://` or `localhost`).
For testing on Android phones over local Wi-Fi:
1. Install `mkcert` (manual dev tool, not a project dependency).
2. Generate certificates for local IP / hostname:
   ```powershell
   mkcert -install
   mkcert localhost 127.0.0.1 <your-lan-ip>
   ```
3. Create `.env.local` in `/web/field/` (git-ignored):
   ```env
   TRANA_CERT_FILE=C:/path/to/cert.pem
   TRANA_KEY_FILE=C:/path/to/key.pem
   ```
4. Start Vite dev server (`npm run dev`). Vite will serve over HTTPS using these certificates.
