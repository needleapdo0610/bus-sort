import { generateLevel, levelSpec, TIERS } from '../src/generator.js';

const last = Number(process.argv[2] ?? 200);
const bands = {};
const times = [];
for (let n = 1; n <= last; n++) {
  const start = performance.now();
  const level = generateLevel(n);
  times.push(performance.now() - start);
  const band = n <= 5 ? '1-5' : n <= 15 ? '6-15' : n <= 30 ? '16-30' : n <= 60 ? '31-60' : '61+';
  const b = ((bands[band] ??= {})[TIERS[level.tier]] ??= { n: 0, greedy: 0, random: 0, target: 0, cars: 0, people: 0, features: [0, 0, 0] });
  b.n++;
  b.greedy += level.measured.greedy;
  b.random += level.measured.random;
  b.target += levelSpec(n).target;
  b.cars += level.cars.length;
  b.people += level.queue.length;
  b.features[0] += level.cars.some((c) => c.mystery);
  b.features[1] += level.garages.length > 0;
  b.features[2] += level.cars.some((c) => c.keyFor !== undefined);
}
const rows = Object.entries(bands).flatMap(([band, tiers]) =>
  Object.entries(tiers).map(([tier, b]) => ({
    band, tier, n: b.n, cars: +(b.cars / b.n).toFixed(1), people: Math.round(b.people / b.n),
    target: +(b.target / b.n).toFixed(2), greedy: +(b.greedy / b.n).toFixed(2), random: +(b.random / b.n).toFixed(2),
    'mystery/garage/lock': b.features.join('/'),
  })),
);
console.table(rows);
times.sort((a, b) => a - b);
console.log(`generation ms: median ${times[times.length >> 1].toFixed(0)}, p95 ${times[Math.floor(times.length * 0.95)].toFixed(0)}, max ${times.at(-1).toFixed(0)}`);
