# 巴士疏運

Tap parked vehicles so they drive out along their arrow, park, and pick up passengers of the same color as they pass the exit of a rotating ring. Levels are generated from the level number, get harder as you go, and never run out. Boosters are unlimited.

Plain HTML, Canvas and ES modules. No dependencies and no build step.

- `npm test`: engine rules, booster safety and levels 1-1000
- `npm run stats -- 200`: bot win rates and generation time per difficulty band
- `npm run serve`, then `node tools/e2e.mjs`: playthroughs in headless Chrome (macOS)
- `?level=60` opens any level without touching saved progress

iOS keeps the progress of a home screen icon inside that icon and deletes both together. `src/backup.js` turns progress into a short link the player can keep and paste back.

Bump `CACHE` in `sw.js` with every release, otherwise installed copies keep the old files.
