# Training 2

A phone-first PWA that logs one weekly plan: strength workouts A, B and C, two exercise-bike rides, and walking. The interface is in Ukrainian. It works offline and keeps all records in the browser on the phone.

App: https://vgrugor.github.io/training-2/

## What it does

- Suggests the next strength workout in an endless A → B → C queue that continues after the latest one done and warns when the previous day already had one.
- Logs each set with one tap, saves it immediately, and shows how long to rest. There is no timer: a locked phone cannot run one reliably.
- Suggests a heavier dumbbell, a weaker band, or a harder variant once every set reaches the top of its range.
- Logs rides (time, distance, resistance 1–16, type; average speed is calculated) and walks against a weekly target of 140–180 minutes.
- Shows history and progress charts, and lets you change exercises, sets, ranges, rest times and bands.
- Exports and imports a full copy of the data as a file.

The terms are defined in [GLOSSARY.md](GLOSSARY.md).

## Install on Android

Open the app link in Chrome, then choose "Add to Home screen" → "Install" in the menu.

## Backups

Records exist only on the phone. Clearing browser data for `vgrugor.github.io` deletes them. Use План → Поділитися копією to save a copy, for example to Google Drive. Importing a copy replaces all current data.

## Development

No build step. You need Node.js 20+, pnpm and Google Chrome.

```bash
pnpm install
pnpm start   # http://127.0.0.1:8080/training-2/
pnpm test
```

GitHub Pages serves the root of the `main` branch, so a push to `main` publishes the app.
