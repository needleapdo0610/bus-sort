import { generateLevel, levelSpec, measureDifficulty, TIERS } from '../src/generator.js';
import { createRng } from '../src/rng.js';

const last = Number(process.argv[2] ?? 200);
const FEATURES = {
  twoRoads: (l) => l.leftCount, mystery: (l) => l.cars.some((c) => c.mystery), garage: (l) => l.garages.length, ice: (l) => l.cars.some((c) => c.ice),
  masks: (l) => l.masks?.length, lock: (l) => l.cars.some((c) => c.keyFor !== undefined), link: (l) => l.cars.some((c) => c.linkedTo !== undefined),
};
const bands = {};
const times = [];
for (let n = 1; n <= last; n++) {
  const start = performance.now();
  const level = generateLevel(n);
  times.push(performance.now() - start);
  const band = n <= 5 ? '1-5' : n <= 15 ? '6-15' : n <= 30 ? '16-30' : n <= 60 ? '31-60' : '61+';
  const b = ((bands[band] ??= {})[TIERS[level.tier]] ??= { n: 0, wins: 0, target: 0, cars: 0, people: 0, features: Object.keys(FEATURES).map(() => 0) });
  b.n++;
  b.wins += measureDifficulty(level, createRng(n), 60).winRate;
  b.target += levelSpec(n).target;
  b.cars += level.cars.length;
  b.people += level.queue.length;
  Object.values(FEATURES).forEach((has, i) => (b.features[i] += Boolean(has(level))));
}
const rows = Object.entries(bands).flatMap(([band, tiers]) =>
  Object.entries(tiers).map(([tier, b]) => ({
    band, tier, n: b.n, cars: +(b.cars / b.n).toFixed(1), people: Math.round(b.people / b.n),
    target: +(b.target / b.n).toFixed(2), 'win rate': +(b.wins / b.n).toFixed(2), [Object.keys(FEATURES).join('/')]: b.features.join('/'),
  })),
);
console.table(rows);
times.sort((a, b) => a - b);
console.log(`generation ms: median ${times[times.length >> 1].toFixed(0)}, p95 ${times[Math.floor(times.length * 0.95)].toFixed(0)}, max ${times.at(-1).toFixed(0)}`);
