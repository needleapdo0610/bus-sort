import {
  CAR_TYPES, GARAGE_SIZE, carBox, exitCorridor, garageBox, overlaps,
} from './geometry.js';
import { Game } from './engine.js';
import { winRate } from './bots.js';
import { createRng, mixSeed } from './rng.js';

export const FEATURE_LEVELS = { mystery: 10, garage: 18, lock: 31 };
export const TIERS = ['簡單', '普通', '困難', '超難'];

const HALF_WIDTH = 49;
const HALF_HEIGHT = 51;
const GAP = 0.8;
const CANDIDATES = 16;

const TIER_TUNING = [
  { windows: [1, 2, 2], runs: [6, 12] },
  { windows: [2, 3], runs: [4, 10] },
  { windows: [3, 4], runs: [3, 8] },
  { windows: [3, 4], runs: [2, 6] },
];

const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));

function baseCarCount(level) {
  if (level <= 5) return lerp(6, 12, (level - 1) / 4);
  if (level <= 15) return lerp(12, 20, (level - 6) / 9);
  if (level <= 30) return lerp(20, 30, (level - 16) / 14);
  if (level <= 60) return lerp(28, 40, (level - 31) / 29);
  return lerp(38, 50, (level - 61) / 140);
}

function colorCount(level) {
  if (level <= 2) return 3;
  if (level <= 8) return 4;
  if (level <= 22) return 5;
  if (level <= 45) return 6;
  if (level <= 80) return 7;
  return 8;
}

function tierOf(level) {
  if (level <= 4) return 0;
  if (level % 10 === 0) return 3;
  if (level % 5 === 0) return 2;
  return level <= 12 || level % 10 === 1 ? 0 : 1;
}

export function levelSpec(level) {
  const tier = tierOf(level);
  const progress = 1 - Math.exp(-(level - 1) / 60);
  const cars = Math.round(baseCarCount(level) * [0.9, 1, 1.05, 1.1][tier]);
  const has = (feature) => level >= FEATURE_LEVELS[feature];
  const introduces = (feature) => level === FEATURE_LEVELS[feature];
  return {
    level,
    tier,
    cars: Math.min(50, Math.max(6, cars)),
    colors: colorCount(level),
    target: [lerp(1, 0.75, progress), lerp(0.8, 0.45, progress), lerp(0.5, 0.2, progress), lerp(0.3, 0.05, progress)][tier],
    mystery: has('mystery') ? { chance: introduces('mystery') ? 1 : 0.5, share: 0.12 + 0.15 * progress } : null,
    garage: has('garage') ? { chance: introduces('garage') ? 1 : 0.5, max: level < 40 ? 1 : 2 } : null,
    lock: has('lock') ? { chance: introduces('lock') ? 1 : 0.5, max: level < 50 ? 1 : 3 } : null,
    typeWeights: level <= 2 ? [0.8, 0.2, 0] : level <= 10 ? [0.6, 0.32, 0.08] : [0.52, 0.32, 0.16],
  };
}

function pickType(rng, [small, medium]) {
  const roll = rng.next();
  return roll < small ? 's' : roll < small + medium ? 'm' : 'l';
}

const rotate = (x, y, degrees) => {
  const r = (degrees * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
};

function columnTypes(rng, rowType) {
  if (rowType === 's' || rng.chance(0.6)) return [rowType];
  return rowType === 'l' ? ['s', 's'] : ['s'];
}

function* stripes(rng, spec, tilt) {
  for (let y = -75; y < 75; ) {
    const rowType = pickType(rng, spec.typeWeights);
    for (let x = -75 + rng.next() * 7; x < 75; ) {
      const types = columnTypes(rng, rowType);
      const { width } = CAR_TYPES[types[0]];
      let top = y;
      for (const type of types) {
        const { length } = CAR_TYPES[type];
        const [px, py] = rotate(x + width / 2, top + length / 2, tilt);
        yield { x: px, y: py, angle: 90 + tilt, type };
        top += length + GAP;
      }
      x += width + GAP;
    }
    y += CAR_TYPES[rowType].length + GAP;
  }
}

function* rings(rng, spec, radial) {
  for (let r = radial ? 11 : 5; r < 70; ) {
    const type = pickType(rng, spec.typeWeights);
    const { length, width } = CAR_TYPES[type];
    const depth = radial ? length : width;
    const center = r + depth / 2;
    const offset = rng.next() * 360;
    for (let degrees = 0; degrees < 360; degrees += 2) {
      const [x, y] = rotate(center, 0, offset + degrees);
      yield { x, y, angle: offset + degrees + (radial ? 0 : 90), type };
    }
    r += depth + GAP + 1.2;
  }
}

function* scatter(rng, spec, count) {
  for (let i = 0; i < count; i++) {
    yield {
      x: (rng.next() * 2 - 1) * HALF_WIDTH,
      y: (rng.next() * 2 - 1) * HALF_HEIGHT,
      angle: rng.int(0, 3) * 45,
      type: pickType(rng, spec.typeWeights),
    };
  }
}

function* blend(rng, spec) {
  const split = 22 + rng.next() * 8;
  const inner = rng.chance(0.5) ? rings(rng, spec, true) : stripes(rng, spec, 45);
  for (const pose of inner) if (Math.hypot(pose.x, pose.y) < split) yield pose;
  yield* stripes(rng, spec, rng.pick([0, 90]));
}

const LAYOUTS = [
  (rng, spec) => stripes(rng, spec, 0),
  (rng, spec) => stripes(rng, spec, 90),
  (rng, spec) => stripes(rng, spec, rng.pick([45, -45])),
  (rng, spec) => rings(rng, spec, false),
  (rng, spec) => rings(rng, spec, true),
  (rng, spec) => scatter(rng, spec, 900),
  blend,
];

const round = (v) => Math.round(v * 100) / 100;

function insideLot(b) {
  const ex = b.hl * Math.abs(b.ux) + b.hw * Math.abs(b.uy);
  const ey = b.hl * Math.abs(b.uy) + b.hw * Math.abs(b.ux);
  return Math.abs(b.x) + ex <= HALF_WIDTH && Math.abs(b.y) + ey <= HALF_HEIGHT;
}

function placeGarages(rng, spec) {
  if (!spec.garage || !rng.chance(spec.garage.chance)) return [];
  const count = rng.int(1, spec.garage.max);
  const spread = Math.sqrt(spec.cars) * 3;
  const garages = [];
  for (let tries = 0; tries < 60 && garages.length < count; tries++) {
    const angle = rng.int(0, 3) * 90;
    const type = rng.chance(0.7) ? 's' : 'm';
    const x = round((rng.next() * 2 - 1) * spread);
    const y = round((rng.next() * 2 - 1) * spread);
    const [dx, dy] = rotate(GARAGE_SIZE / 2 + CAR_TYPES[type].length / 2 + 0.5, 0, angle);
    const garage = { x, y, angle, stack: rng.int(2, 4), exit: { x: round(x + dx), y: round(y + dy), angle, type } };
    const footprint = [garageBox(garage, GAP), carBox(garage.exit, GAP)];
    const clash = garages.some((other) => {
      const theirs = [garageBox(other), carBox(other.exit)];
      return (
        footprint.some((f) => theirs.some((t) => overlaps(f, t))) ||
        overlaps(exitCorridor(garage.exit), theirs[0]) ||
        overlaps(exitCorridor(other.exit), footprint[0])
      );
    });
    if (!clash && footprint.every(insideLot)) garages.push(garage);
  }
  return garages;
}

function placeCars(rng, spec, garages, count) {
  const fixed = garages.flatMap((g) => [garageBox(g), carBox(g.exit)]);
  const placed = [];
  const tryPlace = (pose) => {
    const car = { x: round(pose.x), y: round(pose.y), angle: round(((pose.angle % 360) + 360) % 360), type: pose.type };
    const bounds = carBox(car, GAP * 0.9);
    if (!insideLot(bounds)) return;
    if (fixed.some((f) => overlaps(bounds, f)) || placed.some((p) => overlaps(bounds, p.bounds))) return;
    placed.push({ car, bounds: carBox(car), distance: Math.hypot(car.x, car.y) + rng.next() * 6 });
  };
  for (const pose of rng.pick(LAYOUTS)(rng, spec)) tryPlace(pose);
  if (placed.length < count) for (const pose of scatter(rng, spec, 500)) tryPlace(pose);
  return placed.sort((a, b) => a.distance - b.distance).slice(0, count).map((p) => p.car);
}

function orientCars(rng, cars, garages) {
  const bodies = garages.map((g) => garageBox(g));
  let remaining = cars.map((car) => ({
    bounds: carBox(car),
    headings: [car, { ...car, angle: (car.angle + 180) % 360 }].map((pose) => ({ pose, corridor: exitCorridor(pose) })),
  }));
  garages.forEach((g, index) => {
    remaining.push({
      garage: index,
      left: g.stack,
      bounds: carBox(g.exit),
      headings: [{ pose: g.exit, corridor: exitCorridor(g.exit) }],
    });
  });
  const removed = [];
  const order = [];
  while (remaining.length) {
    const open = [];
    for (const item of remaining) {
      const clear = item.headings.filter(
        ({ corridor }) =>
          !bodies.some((b) => overlaps(corridor, b)) &&
          !remaining.some((o) => o !== item && overlaps(corridor, o.bounds)),
      );
      if (clear.length) open.push({ item, clear });
    }
    if (!open.length) {
      const droppable = remaining.filter((r) => r.garage === undefined);
      if (!droppable.length) return null;
      const victim = rng.pick(droppable);
      remaining = remaining.filter((r) => r !== victim);
      continue;
    }
    const { item, clear } = rng.pick(open);
    const dependencies = ({ corridor }) => removed.filter((b) => overlaps(corridor, b)).length;
    const heading = clear.length === 2 && dependencies(clear[1]) > dependencies(clear[0]) ? clear[1] : clear[0];
    order.push({ ...heading.pose, garage: item.garage });
    if (item.garage !== undefined && --item.left > 0) continue;
    removed.push(item.bounds);
    remaining = remaining.filter((r) => r !== item);
  }
  return order;
}

function findBlockers(cars) {
  const bounds = cars.map((car) => carBox(car));
  cars.forEach((car, id) => {
    const corridor = exitCorridor(car);
    car.blockers = cars.flatMap((other, otherId) => {
      if (otherId === id || (car.garage !== undefined && car.garage === other.garage)) return [];
      return overlaps(corridor, bounds[otherId]) ? [otherId] : [];
    });
  });
}

function assignColors(rng, cars, colors) {
  const bag = cars.map((_, i) => i % colors);
  rng.shuffle(bag);
  cars.forEach((car, i) => (car.color = bag[i]));
}

function addMysteryCars(rng, spec, cars) {
  if (!spec.mystery || !rng.chance(spec.mystery.chance)) return;
  const eligible = cars.filter((car) => car.blockers.length && car.garage === undefined);
  const count = Math.max(1, Math.round(cars.length * spec.mystery.share));
  rng.shuffle(eligible).slice(0, count).forEach((car) => (car.mystery = true));
}

function addLocks(rng, spec, cars) {
  if (!spec.lock || !rng.chance(spec.lock.chance)) return;
  const pairs = rng.int(1, spec.lock.max);
  const eligible = cars.flatMap((car, id) => (car.garage === undefined && !car.mystery ? [id] : []));
  rng.shuffle(eligible);
  for (let pair = 0; pair < pairs && eligible.length >= 2; pair++) {
    const [key, locked] = [eligible.pop(), eligible.pop()].sort((a, b) => a - b);
    cars[key].keyFor = locked;
    cars[locked].lockedBy = key;
    cars[key].pair = cars[locked].pair = pair;
  }
}

function buildQueue(rng, cars, windowSize, [minRun, maxRun]) {
  const queue = [];
  const open = [];
  let next = 0;
  while (next < cars.length || open.length) {
    while (open.length < windowSize && next < cars.length) {
      open.push({ color: cars[next].color, left: CAR_TYPES[cars[next].type].capacity });
      next++;
    }
    const color = rng.pick(open).color;
    const target = open.find((car) => car.color === color);
    const run = Math.min(target.left, rng.int(minRun, maxRun));
    for (let i = 0; i < run; i++) queue.push(color);
    target.left -= run;
    if (target.left === 0) open.splice(open.indexOf(target), 1);
  }
  return queue;
}

export function replaySolution(level) {
  const game = new Game(level);
  for (const id of level.solution) {
    if (game.parked.length >= level.window) return false;
    if (!game.dispatch(id).ok) return false;
    game.arrive(id);
    game.boardAll();
  }
  return game.isWon();
}

function buildCandidate(spec, rng) {
  const garages = placeGarages(rng, spec);
  if (spec.garage?.chance === 1 && !garages.length) return null;
  const stacked = garages.reduce((sum, g) => sum + g.stack, 0);
  const poses = placeCars(rng, spec, garages, Math.max(3, spec.cars - stacked));
  const cars = orientCars(rng, poses, garages);
  if (!cars || cars.length < spec.cars * 0.8) return null;

  for (const car of cars) if (car.garage === undefined) delete car.garage;
  findBlockers(cars);
  assignColors(rng, cars, spec.colors);
  addMysteryCars(rng, spec, cars);
  addLocks(rng, spec, cars);

  const tuning = TIER_TUNING[spec.tier];
  const window = rng.pick(tuning.windows);
  const level = {
    number: spec.level,
    tier: spec.tier,
    window,
    cars,
    garages: garages.map(({ x, y, angle }, index) => ({
      x, y, angle, cars: cars.flatMap((car, id) => (car.garage === index ? [id] : [])),
    })),
    queue: buildQueue(rng, cars, window, tuning.runs),
    solution: cars.map((_, id) => id),
  };
  return replaySolution(level) ? level : null;
}

export function measureDifficulty(level, rng) {
  const game = new Game(level);
  return { random: winRate(game, rng, 12, false), greedy: winRate(game, rng, 24, true) };
}

export function generateLevel(number) {
  const spec = levelSpec(number);
  let best = null;
  let bestGap = Infinity;
  let accepted = 0;
  for (let attempt = 0; accepted < CANDIDATES && attempt < 200; attempt++) {
    const rng = createRng(mixSeed(number, attempt));
    const level = buildCandidate(spec, rng);
    if (!level) continue;
    accepted++;
    level.measured = measureDifficulty(level, rng);
    const gap = Math.abs(level.measured.greedy - spec.target);
    if (gap < bestGap) {
      bestGap = gap;
      best = level;
    }
  }
  if (!best) throw new Error(`No solvable layout found for level ${number}`);
  return best;
}

export function lotBounds(level) {
  const boxes = [...level.cars.map((c) => carBox(c)), ...level.garages.map((g) => garageBox(g))];
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const b of boxes) {
    const ex = b.hl * Math.abs(b.ux) + b.hw * Math.abs(b.uy);
    const ey = b.hl * Math.abs(b.uy) + b.hw * Math.abs(b.ux);
    bounds.minX = Math.min(bounds.minX, b.x - ex);
    bounds.maxX = Math.max(bounds.maxX, b.x + ex);
    bounds.minY = Math.min(bounds.minY, b.y - ey);
    bounds.maxY = Math.max(bounds.maxY, b.y + ey);
  }
  return bounds;
}
