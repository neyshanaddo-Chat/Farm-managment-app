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

## Build status

The production build has not been verified in this environment because dependency installation did not complete. Run `npm install` followed by `npm run build` before merging.
