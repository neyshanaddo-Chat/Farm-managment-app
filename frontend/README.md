# Farm management frontend

React + TypeScript + Vite frontend for the Farm Management API.

## Run locally

```bash
npm install
cp .env.example .env
# Set VITE_API_BASE_URL to the backend API base, e.g. http://localhost:3000/api
npm run dev
```

Production build: `npm run build`.

## Implemented frontend workflows

- Responsive desktop sidebar and phone bottom navigation.
- Login using `POST /auth/login`, authenticated API requests and farm scope selector.
- Overview, farms, livestock, births, deaths, crops, jobs and team screens.
- Create forms for farms, tagged animals (including mother/father), litter/birth records (including parent selection and optional newborn tags), individual or group death records, fields, plantings and jobs.
- Birth register and deaths-by-parent performance table using `/litters` and `/stats/deaths-by-parent`.
- Job status updates through `/tasks/:id/status`.
- Offline create queue stored in local storage, using a `clientId` UUID for idempotent sync when connectivity returns.

## API assumptions / review points

- API responses are expected to match `backend/docs/API.md` (arrays for list routes and `{ items, total }` for animals).
- This frontend intentionally does not alter backend routes, schema, permissions or server behavior.
- Offline queue currently covers create requests; edits and job status transitions require a live connection.
- Existing crop types are selected for planting. Create/manage crop types in the backend until a dedicated crop-type management screen is added.
- Role and permission enforcement remains on the backend. The People screen is read-only in this pass.

## Build status and tests

`npm run build` passes. `node e2e/smoke.mjs` clicks through the built app as an owner and a farm hand, on phone and desktop sizes. GitHub runs it on every pull request against the real backend and a MySQL database with the demo data.


## Experience design

The desktop and phone interfaces are intentionally different, following the supplied Farm Management Platform design brief.

- Desktop: professional management workspace with sidebar navigation, dashboard metrics, searchable records and operational tables.
- Phone: simplified visual home screen with large cards, illustrated animal and crop selection, clear farm scope, and a fixed Home / Farms / Animals / Crops / Tasks navigation bar.
- The All Farms view is available without first selecting a farm. A selected farm can be switched back to All Farms from the mobile animal scope control.
- The pitchfork SVG in `public/pitchfork-icon.svg` is reused for the favicon and installed app icon.

## Backend integration

The frontend uses the REST API documented in `../backend/docs/API.md`. Set `VITE_API_BASE_URL` to the backend API base (for example `http://localhost:3000/api`). Data sections are loaded independently so a permission-restricted optional endpoint does not prevent other permitted sections from loading.

The API currently documents farms, people, species, animals, litters, deaths, poultry batches, crops, tasks and dashboard statistics. Inventory, equipment, attendance, finance and full report endpoints are not documented in the current API reference; the frontend does not invent live data for those modules.
