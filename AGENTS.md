# Agent instructions

A static PWA with no build step. UI copy is in Ukrainian; code and docs are in English. Use the terms in `GLOSSARY.md`.

## Layout

- `src/plan.js`: the fixed week and the starting exercises, bands and settings. Starting data is written only when the database is first created, so changing it does not affect installed apps.
- `src/logic.js`: pure rules (queue, progression, sessions, backup validation). Covered by `tests/logic.test.js`.
- `src/db.js`: IndexedDB. Schema changes need a migration, and `readBackup` must keep accepting older copies.
- `src/app.js`: screens and events. `src/charts.js`: SVG charts. `src/objects.js`: the drawn plates, rings and bands.
- `service-worker.js`: the offline cache.

## Rules

- Raise `VERSION` in `service-worker.js` with every release that changes an app file, and list new files in `ASSETS`. Otherwise installed apps keep the old version.
- All `vgrugor.github.io` apps share one origin. Keep the `training-2` prefix on the database, caches and localStorage keys, and never delete anything without it.
- Escape every stored or imported value with `esc()` before putting it into HTML.
- A Session keeps its own copy of the exercise, so plan edits must not rewrite history.
- Run `pnpm test` before committing. Pushing to `main` publishes the app, so push only when the user asks.
- Do not commit personal records or exported copies.
