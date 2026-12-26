import {
  CAR_TYPES, GARAGE_SIZE, carBox, exitCorridor, garageBox, overlaps,
} from './geometry.js';
import { Game, LANES } from './engine.js';
import { playOut } from './bots.js';
import { createRng, mixSeed } from './rng.js';

export const FEATURE_LEVELS = { twoRoads: 5, mystery: 7, garage: 10, ice: 13, masks: 16, lock: 19, link: 23 };
export const TIERS = ['簡單', '普通', '困難', '超難'];

const HALF_WIDTH = 49;
const HALF_HEIGHT = 51;
const GAP = 0.8;
const LAYOUTS_TRIED = [4, 6, 12, 14];
const PRESSURE_STEPS = 5;
const MIN_RUN = 2;
const MAX_RUN = 6;
const JITTER = 5;
const CLOSE_ENOUGH = 0.04;
const PLAYOUTS = 24;
const LINK_REACH = 17;

const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));

function baseCarCount(level) {
  if (level <= 4) return lerp(6, 15, (level - 1) / 3);
  if (level <= 15) return lerp(18, 30, (level - 5) / 10);
  if (level <= 30) return lerp(30, 40, (level - 16) / 14);
  if (level <= 50) return lerp(40, 46, (level - 31) / 19);
  return lerp(46, 50, (level - 51) / 30);
}

function colorCount(level) {
  if (level === 1) return 3;
  if (level <= 3) return 4;
  if (level <= 5) return 5;
  if (level <= 9) return 6;
  if (level <= 14) return 7;
  return 8;
}

export function tierOf(level) {
  if (level <= 3) return 0;
  if (level % 10 === 0) return 3;
  if (level % 5 === 0 || (level > 15 && level % 5 === 3) || (level > 50 && level % 10 === 7)) return 2;
  return level <= 11 && level % 10 === 1 ? 0 : 1;
}

// Every level past the tutorials puts one or more unlocked mechanics in the spotlight: they are sure to appear and come
// in bigger doses, so neighbouring levels lean on different tricks instead of all sharing the same loose mix.
const MIXABLE = ['mystery', 'garage', 'ice', 'masks', 'lock', 'link', 'twoRoads'];

function spotlightOf(level, tier) {
  const unlocked = MIXABLE.filter((name) => level > FEATURE_LEVELS[name]);
  if (level < 8 || !unlocked.length) return [];
  const count = Math.min(unlocked.length, level < 25 ? 1 : level < 60 ? 2 : tier >= 2 ? 3 : 2);
  return createRng(mixSeed(level, 0x5f0)).shuffle(unlocked).slice(0, count);
}

// From level 20 every super-hard level, and every hard level ending in 5 from level 25, packs a bigger and messier pile:
// about a third more vehicles, parked at every angle, so exit paths cross and dig deeper.
export function isMessy(level) {
  const tier = tierOf(level);
  return (tier === 3 && level >= 20) || (tier === 2 && level >= 25 && level % 10 === 5);
}

export function levelSpec(level) {
  const tier = tierOf(level);
  const messy = isMessy(level);
  const progress = 1 - Math.exp(-(level - 1) / 20);
  const cars = Math.round(baseCarCount(level) * [0.85, 1, 1.05, 1.1][tier]);
  const spotlight = spotlightOf(level, tier);
  const mix = lerp(0.4, 0.6, progress);
  const feature = (name, options, heavy) => {
    if (level < FEATURE_LEVELS[name]) return null;
    if (level === FEATURE_LEVELS[name]) return { chance: 1, ...options };
    return spotlight.includes(name) ? { chance: 1, ...options, ...heavy } : { chance: mix, ...options };
  };
  return {
    level,
    tier,
    spotlight,
    messy,
    cars: messy ? Math.min(64, Math.round(cars * 1.3)) : Math.min(50, Math.max(6, cars)),
    colors: colorCount(level),
    target: [lerp(0.95, 0.75, progress), lerp(0.8, 0.4, progress), lerp(0.55, 0.18, progress), lerp(0.35, 0.07, progress)][tier],
    twoRoads: feature('twoRoads'),
    mystery: feature('mystery', { share: 0.15 + 0.15 * progress }, { share: 0.3 + 0.15 * progress }),
    garage: feature('garage', { max: level < 35 ? 1 : 2, stack: 4 }, { max: level < 35 ? 2 : 3, stack: 5 }),
    ice: feature('ice', { max: level < 35 ? 2 : 4 }, { max: level < 35 ? 4 : 6 }),
    masks: feature('masks', { share: 0.25 + 0.3 * progress }, { share: 0.5 + 0.3 * progress }),
    lock: feature('lock', { max: level < 35 ? 1 : 3 }, { max: level < 35 ? 2 : 3 }),
    link: feature('link', { max: level < 40 ? 1 : 2 }, { max: level < 40 ? 2 : 3 }),
    typeWeights: level <= 3 ? [0.8, 0.2, 0] : tier >= 2 ? [0.3, 0.4, 0.3] : [0.5, 0.34, 0.16],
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

// Vehicles dropped at random spots and at any of twelve headings, so their exit paths cross each other.
function* tangle(rng, spec) {
  for (let i = 0; i < 1600; i++) {
    yield {
      x: (rng.next() * 2 - 1) * HALF_WIDTH,
      y: (rng.next() * 2 - 1) * HALF_HEIGHT,
      angle: rng.int(0, 11) * 30,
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
const MESSY_LAYOUTS = [tangle, tangle, (rng, spec) => scatter(rng, spec, 1500)];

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
    const garage = { x, y, angle, stack: rng.int(2, spec.garage.stack), exit: { x: round(x + dx), y: round(y + dy), angle, type } };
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
  for (const pose of rng.pick(spec.messy ? MESSY_LAYOUTS : LAYOUTS)(rng, spec)) tryPlace(pose);
  if (placed.length < count) for (const pose of (spec.messy ? tangle : (r, sp) => scatter(r, sp, 500))(rng, spec)) tryPlace(pose);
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
  const bag = rng.shuffle(cars.map((_, i) => i % colors));
  cars.forEach((car, i) => (car.color = bag[i]));
}

function addMysteryCars(rng, spec, cars) {
  if (!spec.mystery || !rng.chance(spec.mystery.chance)) return;
  const eligible = cars.filter((car) => car.blockers.length && isPlain(car));
  const count = Math.max(1, Math.round(cars.length * spec.mystery.share));
  rng.shuffle(eligible).slice(0, count).forEach((car) => (car.mystery = true));
}

const isPlain = (car) => car.garage === undefined && !car.mystery && car.linkedTo === undefined && car.lockedBy === undefined && car.keyFor === undefined;

// Linked cars leave together, so the second one moves up to right behind the first in the solution.
function addLinks(rng, spec, cars) {
  if (!spec.link || !rng.chance(spec.link.chance)) return cars;
  let ordered = cars;
  const pairs = rng.int(1, spec.link.max);
  for (let pair = 0; pair < pairs; pair++) {
    findBlockers(ordered);
    const options = ordered.flatMap((first, i) => ordered.flatMap((second, j) => (
      j > i && !first.linked && !second.linked && first.garage === undefined && second.garage === undefined &&
      Math.hypot(first.x - second.x, first.y - second.y) < LINK_REACH && second.blockers.every((b) => b < i) ? [[i, j]] : []
    )));
    if (!options.length) break;
    const [i, j] = rng.pick(options);
    const second = ordered[j];
    ordered = ordered.filter((car) => car !== second);
    ordered.splice(i + 1, 0, second);
    ordered[i].linked = second.linked = true;
  }
  ordered.forEach((car, id) => {
    if (!car.linked || car.linkedTo !== undefined) return;
    car.linkedTo = id + 1;
    ordered[id + 1].linkedTo = id;
  });
  ordered.forEach((car) => delete car.linked);
  return ordered;
}

function addIce(rng, spec, cars) {
  if (!spec.ice || !rng.chance(spec.ice.chance)) return;
  const eligible = cars.flatMap((car, id) => (isPlain(car) && id >= 3 ? [id] : []));
  rng.shuffle(eligible).slice(0, rng.int(1, spec.ice.max)).forEach((id) => (cars[id].ice = rng.int(3, Math.min(id, 12))));
}

function addLocks(rng, spec, cars) {
  if (!spec.lock || !rng.chance(spec.lock.chance)) return;
  const pairs = rng.int(1, spec.lock.max);
  const eligible = cars.flatMap((car, id) => (isPlain(car) ? [id] : []));
  rng.shuffle(eligible);
  for (let pair = 0; pair < pairs && eligible.length >= 2; pair++) {
    const [key, locked] = [eligible.pop(), eligible.pop()].sort((a, b) => a - b);
    cars[key].keyFor = locked;
    cars[locked].lockedBy = key;
    cars[key].pair = cars[locked].pair = pair;
  }
}

// Cars are listed in an order in which they can leave. The higher the pressure, the more passengers of deeply blocked
// cars come first and crowd the ring while the cars in their way have to wait in the slots.
function buildQueue(rng, cars, pressure) {
  const groups = cars.flatMap((car, id) => {
    const split = [];
    const wanted = rng.chance(pressure) ? cars.length - 1 - id : id;
    for (let left = CAR_TYPES[car.type].capacity; left > 0; ) {
      const size = Math.min(left, rng.int(MIN_RUN, MAX_RUN) * LANES);
      split.push({ color: car.color, size, turn: wanted + (rng.next() - 0.5) * JITTER });
      left -= size;
    }
    return split;
  });
  return groups.sort((a, b) => a.turn - b.turn);
}

function addMasks(rng, spec, groups) {
  if (!spec.masks || !rng.chance(spec.masks.chance)) return undefined;
  const masks = [];
  let from = 0;
  groups.forEach(({ size }, i) => {
    if (i > 1 && (rng.chance(spec.masks.share) || i === groups.length - 1)) masks.push([from, from + size]);
    from += size;
  });
  return masks;
}

function splitRoads(rng, spec, groups) {
  if (!spec.twoRoads || !rng.chance(spec.twoRoads.chance)) return undefined;
  const count = Math.round(groups.length * (0.4 + rng.next() * 0.2));
  return groups.slice(0, count).reduce((sum, { size }) => sum + size, 0);
}

export function replaySolution(level) {
  const game = new Game(level);
  for (const id of level.solution) {
    if (!game.dispatch(id).ok) return false;
    game.settleTransit();
    game.boardAll();
  }
  return game.isWon();
}

function buildLayout(spec, rng, floor = 0.8) {
  const garages = placeGarages(rng, spec);
  if (spec.garage?.chance === 1 && !garages.length) return null;
  const stacked = garages.reduce((sum, g) => sum + g.stack, 0);
  const poses = placeCars(rng, spec, garages, Math.max(3, spec.cars - stacked));
  const oriented = orientCars(rng, poses, garages);
  if (!oriented || oriented.length < spec.cars * floor) return null;

  for (const car of oriented) if (car.garage === undefined) delete car.garage;
  const cars = addLinks(rng, spec, oriented);
  findBlockers(cars);
  addMysteryCars(rng, spec, cars);
  addLocks(rng, spec, cars);
  addIce(rng, spec, cars);
  const present = { mystery: cars.some((c) => c.mystery), lock: cars.some((c) => c.keyFor !== undefined), link: cars.some((c) => c.linkedTo !== undefined), ice: cars.some((c) => c.ice) };
  if (Object.entries(present).some(([name, found]) => !found && spec[name]?.chance === 1)) return null;

  return {
    number: spec.level,
    tier: spec.tier,
    cars,
    garages: garages.map(({ x, y, angle }, index) => ({
      x, y, angle, cars: cars.flatMap((car, id) => (car.garage === index ? [id] : [])),
    })),
  };
}

function fillQueue(rng, spec, layout, pressure) {
  const level = { ...layout, cars: layout.cars.map((car) => ({ ...car })) };
  assignColors(rng, level.cars, spec.colors);
  const groups = buildQueue(rng, level.cars, pressure);
  level.queue = groups.flatMap(({ color, size }) => Array(size).fill(color));
  level.leftCount = splitRoads(rng, spec, groups);
  level.masks = addMasks(rng, spec, groups);
  return level;
}

export function measureDifficulty(level, rng, runs = PLAYOUTS) {
  const game = new Game(level);
  const wins = Array.from({ length: runs }, () => playOut(game, rng, true)).filter(Boolean);
  return { winRate: wins.length / runs, solution: wins[0] };
}

export function generateLevel(number, spec = levelSpec(number)) {
  let best = null;
  let bestGap = Infinity;
  for (let attempt = 0, layouts = 0; layouts < LAYOUTS_TRIED[spec.tier] && attempt < 200 && bestGap > CLOSE_ENOUGH; attempt++) {
    const rng = createRng(mixSeed(number, attempt));
    const layout = buildLayout(spec, rng, spec.messy && attempt < 120 ? 0.85 : 0.8);
    if (!layout) continue;
    layouts++;
    let [low, high] = [0, 1];
    for (let step = 0; step < PRESSURE_STEPS && bestGap > CLOSE_ENOUGH; step++) {
      const pressure = (low + high) / 2;
      const level = fillQueue(rng, spec, layout, pressure);
      const { winRate, solution } = measureDifficulty(level, rng);
      if (winRate > spec.target) low = pressure;
      else high = pressure;
      const gap = Math.abs(winRate - spec.target);
      if (!solution || gap >= bestGap) continue;
      bestGap = gap;
      best = { ...level, winRate, solution };
    }
  }
  if (!best && spec.messy) return generateLevel(number, { ...levelSpec(number), messy: false, cars: Math.min(50, spec.cars) });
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
