# Phase 9 — Phone fleet groups and controlled bulk operations

- Added owner-scoped persistent device groups with unique per-user names.
- Group membership is explicit; creating a phone later does not silently add it to an existing group.
- Added create/list/read/update/delete group APIs and a group operation endpoint for start, stop, and restart.
- Group operations reuse the existing bounded bulk-operation path, enforce phone ownership, and return individual failures rather than treating a partial result as total success.
- Added a Groups page to the web UI for creating groups, selecting/replacing members, starting/stopping/restarting exact group members, and deleting a group without deleting its phones.
- Added matching SQLite and PostgreSQL migration `008_device_groups.sql`.
- Added unit and HTTP tests for membership validation, cross-user isolation, duplicate names, group operation limits, and membership replacement.

## API

- `GET /groups` — list the signed-in user's groups and active members.
- `POST /groups` — `{ "name": "QA", "phoneIds": ["..."] }`.
- `GET /groups/:id` — read one group.
- `PATCH /groups/:id` — optionally replace `name` and/or the complete `phoneIds` membership list.
- `DELETE /groups/:id` — delete the group only; does not delete phones.
- `POST /groups/:id/run` — `{ "op": "start" | "stop" | "restart" }` for the group's active members.

## Safety and limitations

Group membership does not grant access to phones owned by another user. Operations are explicit and restricted to start/stop/restart; delete/reset are intentionally not group operations. Empty groups cannot be run. The page lists up to 200 phones for membership selection; larger fleets can use the API with explicit IDs (maximum 1,000 members per group). This phase does not increase the configured device/concurrency limits or prove capacity for 1,000 live Android instances.

## Verification

- `node --check ext.mjs`, `node --check server.mjs`, and `node --check public/app.js` passed.
- Targeted DB, Hub, HTTP, and group suite: 77 passed, 0 failed.
- No real Android provider, 1,000-device deployment, or production PostgreSQL server was tested.
