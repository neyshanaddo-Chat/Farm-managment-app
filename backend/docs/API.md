# Farm API reference (for the front end)

Base URL: `/api`. JSON in and out. Every route except `/api/health` and `/api/auth/login` needs `Authorization: Bearer <token>`.

Errors come back as `{ "error": "Plain English message" }` with status 400 (bad input, plus `issues`), 401 (sign in), 403 (no access), 404 (not found or another business's record) or 409 (already exists, such as a duplicate tag, or a job someone else changed a moment ago: refresh and try again). `/api/health` returns 503 when the database cannot be reached.

Dates such as `bornOn` are `YYYY-MM-DD`. Times such as `dueAt` and `happenedAt` are ISO 8601 in UTC.

**Offline:** on create calls, send `clientId` (a UUID made on the phone). Retrying with the same `clientId` returns the saved record (status 200) and never makes a duplicate.

**Scope pattern** (the "All Farms" vs "one farm" switch): list and stats routes take an optional `farmId`. Leave it out to get every farm the person can see combined.

## Sign in
| Method | Path | Body / query | Notes |
|---|---|---|---|
| POST | `/auth/login` | `{ username, password }` | Returns `{ token, user }`. The token lasts 30 days. |
| GET | `/auth/me` | | Person, `permissions`, `organization`, `farmIds` |
| POST | `/auth/change-password` | `{ currentPassword, newPassword }` | |
| POST | `/auth/reset-with-code` | `{ username, code, newPassword }` | Uses a one-time code. Returns `{ token, user }` like login. 20 tries per 15 minutes. |

`user.role` is one of `SYSTEM_ADMIN`, `OWNER`, `MANAGER` or `FARM_HAND`. Use it and `permissions` to decide what to show. The server enforces the same rules either way.

## People (owner and managers)
| Method | Path | Body | Who |
|---|---|---|---|
| GET | `/users` | `?includeArchived=1` | Owner sees everyone. A manager sees people on their farms. |
| POST | `/users` | `{ name, username, password, role: MANAGER or FARM_HAND, farmIds, phone?, canRecordBirths?, canRecordDeaths?, canEditAnimals?, canManageTasks? }` | Owner. A manager can add farm hands to their own farms only. |
| PATCH | `/users/:id` | any of the above, or `password` | Owner |
| POST | `/users/:id/archive` | | Owner |
| POST | `/users/:id/reset-code` | | Returns `{ code, expiresAt }` once. Owner for their managers and farm hands; system administrator for owners too. Works once, for 24 hours. The old password works until the code is used. |

## Farms
| Method | Path | Body | Who |
|---|---|---|---|
| GET | `/farms` | `?includeArchived=1` | Each farm has `workerCount` and `animalCount` |
| GET | `/farms/:id` | | |
| POST | `/farms` | `{ name, location?, latitude?, longitude?, notes?, clientId? }` | Owner |
| PATCH | `/farms/:id` | same fields | Owner |
| POST | `/farms/:id/archive`, `/farms/:id/restore` | | Owner |

## Animal types
| GET | `/species` | | `trackingMode` is `INDIVIDUAL` (tagged animals) or `BATCH` (counted groups, such as poultry) |
|---|---|---|---|
| POST | `/species` | `{ name, singularName, trackingMode?, youngName? }` | Owner |
| PATCH | `/species/:id` | same | Owner |
| POST | `/species/:id/archive`, `/restore` | | Owner |

## Animals
| Method | Path | Body / query |
|---|---|---|
| GET | `/animals` | `?farmId&speciesId&status=ALIVE&sex&search&limit&offset` returns `{ items, total }`. Each item includes `mother`, `father`, `species { id, name }` and `farm { id, name }` |
| GET | `/animals/:id` | Animal with `mother` and `father` (each with their own parents), `offspring`, `littersAsMother`, `littersAsFather`, `deaths`, `offspringSummary { litters, bornAlive, died, deathRate }` |
| POST | `/animals` | `{ farmId, speciesId, tag, name?, sex?, breed?, birthDate?, motherId?, fatherId?, notes?, clientId? }` |
| PATCH | `/animals/:id` | same (no speciesId), plus `status: ALIVE, SOLD or TRANSFERRED`. Changing `farmId` moves the animal. |
| POST | `/animals/:id/archive` | |

The server checks that a mother isn't male, a father isn't female, both are the same animal type, and an animal isn't its own parent.

## Births (litters)
| Method | Path | Body / query |
|---|---|---|
| GET | `/litters` | `?farmId&speciesId&parentId&from&to` Each litter has `species`, `farm`, `mother`, `father`, `died`, `stillAlive` and `taggedOffspring`. |
| GET | `/litters/:id` | With `offspring` and `deaths` |
| POST | `/litters` | `{ farmId, speciesId, motherId?, fatherId?, bornOn, bornAlive, stillborn?, notes?, offspring?: [{ tag, sex?, name? }], clientId? }` Tagged newborns get their parents and birth date automatically. |

## Deaths
| Method | Path | Body / query |
|---|---|---|
| GET | `/deaths` | `?farmId&speciesId&litterId&from&to` |
| POST | `/deaths` | One of: `{ animalId }` (a tagged animal, which is marked dead), `{ litterId, count }` (untagged young) or `{ batchId, count }` (poultry). Plus `diedOn`, `cause?`, `notes?` and `clientId?`. |

## Batches (poultry)
| GET | `/batches` | `?farmId&speciesId&includeClosed=1` Each batch has `died` and `current`. |
|---|---|---|
| POST | `/batches` | `{ farmId, speciesId, name, startCount, arrivedOn, notes?, clientId? }` |
| POST | `/batches/:id/close` | |

## Crops
| Method | Path | Body / query |
|---|---|---|
| GET/POST | `/crops/types` | `{ name }` (owner) |
| PATCH | `/crops/types/:id` | `{ name }`. Also `POST /crops/types/:id/archive` and `/restore`. |
| GET | `/crops/fields` | `?farmId` Each field has its current (unharvested) `plantings`. |
| POST | `/crops/fields` | `{ farmId, name, sizeHectares?, soil?, clientId? }` Note: `sizeHectares` comes back as a string (for example `"2.5"`), because it is stored as an exact decimal. |
| PATCH | `/crops/fields/:id` | same, plus `archived: true/false` |
| GET | `/crops/plantings` | `?farmId&fieldId&cropTypeId&active=1` |
| POST | `/crops/plantings` | `{ fieldId, cropTypeId, plantedOn, expectedHarvest?, notes?, clientId? }` |
| PATCH | `/crops/plantings/:id` | `{ harvestedOn, harvestQuantity, harvestUnit }` to record a harvest |

## Jobs (tasks)
| Method | Path | Body / query |
|---|---|---|
| GET | `/tasks` | `?farmId&date=YYYY-MM-DD&assigneeId&status&topLevel=1&templates=1` A farm hand only gets their own jobs. Without `date` or `status`, the list (at most 500) holds every job still to do, then the most recent finished ones. Parent jobs have `progress { total, done }`. |
| GET | `/tasks/:id` | With `subtasks` and `events` (the full history: who, what and when) |
| POST | `/tasks` | `{ farmId, title, description?, location?, priority?, needsApproval?, assigneeId?, dueAt?, repeat?, parentId?, clientId? }` |
| PATCH | `/tasks/:id` | same, plus `reason` when reassigning |
| POST | `/tasks/:id/status` | `{ status, note?, happenedAt?, clientId? }`. 409 if someone else moved the job at the same moment. |
| POST | `/tasks/generate` | `{ date }` makes that day's copies of repeating jobs. It's safe to call more than once. |

- **Repeating jobs:** `repeat` is `DAILY` or `WEEKLY:MON,WED,FRI`. The repeating job is a template (list templates with `templates=1`). Call `/tasks/generate` each morning, or when the app opens.
- **Statuses:** `ASSIGNED`, `STARTED`, `PAUSED`, `COMPLETED`, `SUBMITTED_FOR_APPROVAL`, `APPROVED`, `REJECTED` and `CANCELLED`.
- **Farm hands** can go ASSIGNED → STARTED, STARTED → PAUSED or COMPLETED, PAUSED → STARTED or COMPLETED, and REJECTED → STARTED.
- **Approval:** `COMPLETED` turns into `SUBMITTED_FOR_APPROVAL` when `needsApproval` is set. Managers then set `APPROVED` or `REJECTED`.
- **Sub-jobs:** a delegated sub-job is a task with `parentId`.

## Dashboard numbers
| Method | Path | Returns |
|---|---|---|
| GET | `/stats/overview` | `?farmId` returns `{ farms, workers, tasksToday { total, done, inProgress, completionRate, byStatus }, overdueTasks, livestock: [{ name, total, tagged, untaggedYoung, inBatches }] }` |
| GET | `/stats/species/:speciesId` | `?farmId&from&to` (default: this month) returns `{ total, births, deaths, litters, openBatches, ... }` for "Pigs at Ashanti Farm" or "All Pigs" |
| GET | `/stats/deaths-by-parent` | `?speciesId&farmId&months=12` (speciesId optional; leave it out for all species) returns `{ averageDeathRate, parents: [{ species, parent, role, litters, bornAlive, died, deathRate, aboveAverage }] }`, worst first |

## Records with no farm yet
Owners may save animals, batches, births, fields and jobs without `farmId`, and people with no farms. Only owners see those records (a job is also seen by the person it was given to), and managers and farm hands must choose a farm.

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/farms/unassigned` | | `[{ kind, id, name, type? }]`, kind is `animal`, `batch`, `litter`, `field`, `task` or `person`. Empty for anyone but an owner. |
| POST | `/farms/:id/assign` | `{ items: [{ kind, id }] }` | Owner. Puts them on the farm, with an animal's births, young and deaths, and a repeating job's copies. Records already on a farm are left alone. |

## Platform admin (system administrator only)
`GET /admin/organizations` (each with its owners in `users`), `POST /admin/organizations { name, owner: { name, username, password } }`, `POST /admin/organizations/:id/enter`
