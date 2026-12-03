# Backend direction

- The Google Apps Script backend is dropped. `backend/apps-script` and `src/services/api` have been deleted (still in git history). Live mode throws "not implemented" until the Python client is added.
- A teammate is building a Python backend. All data is stored in a database, not only in Google Sheets.
- The teammate will share the endpoints. Until then, the app keeps using the existing service layer (`src/services`) and the mock repository.
- When the endpoints arrive, point the app at them by changing the service/repository layer only. Keep screens and hooks unchanged where possible.

## Demo (tomorrow)

- Goal: show the end-to-end flow to the manager. It is a demo, not a production release.
- The Python backend is not hosted. It runs on a local IP, so the phone and the computer must be on the same Wi-Fi.
- Demo-only shortcuts (plain HTTP to a LAN IP, a URL set in `EXPO_PUBLIC_API_URL`) are acceptable. Remove them once the backend is hosted over HTTPS.
- Fallback if the backend is not ready: mock mode (`EXPO_PUBLIC_DATA_MODE=mock`) shows the full flow with dummy data.

## Python backend API (from teammate)

- Base URL: `https://192.168.100.194` (self-signed cert likely). HTTPS is required for sign-in; plain HTTP returns 403.
- Auth is a cookie session, not a token. `POST /auth/local` with JSON `{"email","password"}` and header `X-Cell-App: local-pilot` returns `{"email","role"}` and sets cookie `cell_app_session`. Extra body fields return 422.
- `GET /api/auth/me` returns email, role, permissions, pages. `POST /auth/logout` needs `X-Cell-App: local-pilot`.
- Writes need `X-Cell-App: local-pilot`. Do not set an `Origin` header.
- The server rejects hosts not in `allowed_hosts` (400). Failed login limit: 5 per 15 minutes per IP and email (429).
- Data routes need `?make=<make>`: `/api/dashboard`, `/api/packs`, `/api/cells`, `/api/history`. Also `/api/packs/{pack_id}`, `/api/makes`.
- `/api/makes` returned makes `GREATPOWER100` and `GREATPOWER96`. `preferred_make` (`EVE230`) is not in the DB. The app's `MANUFACTURERS` list (`GREAT POWER 100`, `EVE 230`) does not match.
- Still unknown: create/update/delete cell endpoints, barcode lookup, response shapes for `/api/cells` and `/api/packs`, role values.
