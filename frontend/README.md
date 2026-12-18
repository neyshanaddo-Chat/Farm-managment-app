# Farm management frontend

React + TypeScript + Vite front end for the Farm Management API (`../backend/docs/API.md`).

## Run locally

```bash
npm install
cp .env.example .env
# Set VITE_API_BASE_URL to the backend API base, e.g. http://localhost:3000/api
npm run dev
```

Production build: `npm run build`.

## Where things are

- `src/App.tsx`: pages, navigation, loading and what each role can do.
- `src/forms.tsx`: every form that adds or changes a record.
- `src/ui.tsx`: tables, cards, charts, empty states.
- `src/Art.tsx`: the drawings (SVG). Types without their own drawing get a paw or a sprout.
- `src/store.ts`: records waiting to be sent, and the last records loaded, for use without signal.

## Rules this front end follows

- **No made-up farm details.** A new business starts empty and the owner fills it in through the guided setup. Unknown answers say "Not set" or "Not recorded". Charts only count real records. Demo data lives in the separate "DEMO Farms" business and carries a "Practice data only" banner.
- Phone and desktop are different on purpose: large illustrated tiles on the phone, a management workspace with a sidebar from 900px.
- The server decides who may do what. The app only hides buttons a person cannot use.
- Without signal, farms, animals, births, deaths, groups, fields, plantings, jobs and job steps are kept on the device and sent later with a `clientId`, so nothing is saved twice. New people are never kept, because that would store a password.
- `public/icon-512.png` is the one logo and app icon, used everywhere (home screen, tab, in-app logo). Do not redraw it or add other icon files.

## Not available yet (no backend)

Inventory, equipment, finances and attendance. The menu shows the first three as not available.

## Tests

`node e2e/smoke.mjs` clicks through the built app on phone and desktop sizes. It starts an empty business, fills it in, works a job as a farm hand, and checks the app without signal. It needs the demo data and a system administrator (`ADMIN_USERNAME`, `ADMIN_PASSWORD`). GitHub runs it against the real backend and a MySQL database.
