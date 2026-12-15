# Farm API (backend)

The server for the multi-farm management platform: logins, permissions, farms, animals with family trees, births, deaths, crops and daily jobs. There's no front end in this folder. The front end calls this API (see [docs/API.md](docs/API.md)).

**Stack:** Node.js 20+, TypeScript, Express, Prisma, MySQL. MySQL was picked because Hostinger web and cloud hosting include it.

## Run it on your computer

```bash
cd backend
cp .env.example .env            # then fill in DATABASE_URL and JWT_SECRET
npm install
npx prisma migrate deploy       # creates the tables
npm run db:seed                 # optional: demo farms and logins (see below)
npm run dev                     # API on http://localhost:3000/api
```

Demo logins from the seed, kept in a separate organisation called **DEMO Farms**: `demo-owner`, `demo-manager` and `demo-hand`, all with the password `demo-password`. To create the system administrator, set `ADMIN_USERNAME` and `ADMIN_PASSWORD` when you run the seed.

## Tests

The tests need an empty MySQL database that they're allowed to wipe:

```bash
TEST_DATABASE_URL="mysql://user:pass@localhost:3306/farm_test" npx prisma migrate deploy
TEST_DATABASE_URL="mysql://user:pass@localhost:3306/farm_test" npm test
```

They cover sign-in, per-farm access (including guessing another farm's ids), keeping businesses apart, births with parents, deaths from a litter or batch, deaths by parent, animal counts, crops, the job lifecycle with approval, sub-jobs, repeating jobs, and offline retries not saving twice.

## Deploy on Hostinger

1. In hPanel, create a MySQL database and user. Your `DATABASE_URL` is `mysql://USER:PASSWORD@HOST:3306/DBNAME`.
2. Create a Node.js app (on plans that support Node.js apps, or on a VPS), pointed at this repository with `backend` as the app folder.
   - Build command: `npm install && npm run build && npx prisma migrate deploy`
   - Start command: `npm start`
3. Add environment variables: `DATABASE_URL`, `JWT_SECRET` (a long random string), and `CORS_ORIGINS` (the front end's web address).
4. Check `https://YOUR-DOMAIN/api/health` returns `{"ok":true}`.

Plan names and menu labels change over time, so check Hostinger's current Node.js guide before you start.

## How it's built

- **Every record belongs to an organisation and a farm.** Every query is filtered by the signed-in person's organisation and the farms they can see (`src/access.ts`). Another business's ids return "not found". A farm the person isn't on returns "forbidden". Hiding buttons in the front end is never the security control.
- **Roles:** `SYSTEM_ADMIN` (platform), `OWNER` (all farms), `MANAGER` (assigned farms), `FARM_HAND` (assigned farms, own jobs only). The owner can switch on extras per person: `canRecordBirths`, `canRecordDeaths`, `canEditAnimals` and `canManageTasks`.
- **Nothing is silently deleted.** Farms, animal types, crop types, fields, animals and people are archived. Changes are written to `AuditLog`.
- **Family trees:** each animal has `motherId` and `fatherId`. A birth (`Litter`) records both parents, the date, and the numbers born alive and stillborn. Newborns can be tagged at birth or later, or never (counted as untagged young).
- **Deaths** point at a tagged animal, a litter (with a count, for untagged young) or a batch (for poultry). That's what makes "deaths by parent" possible.
- **Offline phones:** every create call takes an optional `clientId` (a UUID made on the phone). Sending the same `clientId` again returns the record already saved instead of making a copy. Job status changes take `happenedAt` (when it really happened), and the server also stores when it arrived.
- **Animal types and crop types are data,** so new ones (rabbits, yams) need no code change.

## Not built yet

Inventory, equipment, money and approvals for purchases, reports and exports, photo uploads, attendance check-in, and push notifications. The data model leaves room for each of these.
