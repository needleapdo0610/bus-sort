# 巴士疏運

Tap parked vehicles so they drive out along their arrow, park, and pick up passengers of the same color as they pass the gate of a ring that never stops turning. Two queues refill the ring, some buses wait on a conveyor belt, and the VIP button lifts any bus into its own bay. Levels are generated from the level number, get harder as you go, and never run out. Boosters are unlimited.

Plain HTML, WebGL and ES modules. No dependencies and no build step. `src/soft.js` draws the same scene on a 2D canvas where WebGL is missing.

The pace constants at the top of `src/main.js` were measured from a recording: one turn of the ring takes 6.4 seconds. `SET_ASIDE` in `src/generator.js` lists the tricks that are switched off for a calmer car park; empty it to bring them back.

`src/schedule.js` says which kind of car park every level gets, `src/lots.js` lays the special ones out, `src/lotart.js` paints their ground and `src/lotmotion.js` moves what rolls up. A car park is drawn on its own, over one background that is the same on every level: `renderer.prepareLot(level)` gets the next one ready ahead of time and `renderer.drawCarPark(scene, { lot, x, y, alpha })` draws it anywhere.

- `npm test`: engine rules, booster safety and levels 1-1000
- `npm run stats -- 200`: bot win rates and generation time per difficulty band
- `npm run serve`, then `node tools/e2e.mjs`: playthroughs in headless Chrome (macOS). It still expects the buttons from before the 3D rework and has to be brought up to date first
- `tools/sizes.html?sizes=390x844,320x568&q=level=30`: the game at several screen sizes side by side, with taps and a saved game if you like
- `node tools/tryout.mjs out.html 30`: the whole game in one file that keeps its own separate progress
- `?level=60` opens any level without touching saved progress

iOS keeps the progress of a home screen icon inside that icon and deletes both together. `src/backup.js` turns progress into a short link the player can keep and paste back.

Bump `CACHE` in `sw.js` with every release, otherwise installed copies keep the old files.
