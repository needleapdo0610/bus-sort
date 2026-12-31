import {
  CAR_TYPES, GARAGE_SIZE, box, carBox, exitCorridor, garageBox, overlaps,
} from './geometry.js';
import { Game, LANES } from './engine.js';
import { playOut } from './bots.js';
import { createRng, mixSeed } from './rng.js';
import { isFirst, kindOf, pictureOf } from './schedule.js';
import { OUTLINES, planBelts, planCarousel, planLanes, planLift, planOutline, planStreets, planTrain, trainBoxes, trainPoses } from './lots.js';

export const FEATURE_LEVELS = { belt: 8, mystery: 7, garage: 10, ice: 13, masks: 16, lock: 19, link: 23 };
export const TIERS = ['簡單', '普通', '困難', '超難'];

// Set aside for a calmer car park, the way the comfortable version looks: no hidden colors, locks or garages.
// Empty this list to bring them back.
export const SET_ASIDE = ['mystery', 'lock', 'garage', 'masks', 'ice'];

const HALF_WIDTH = 59;
const LOT_ASPECT = 0.76;
const DENSITY = 0.58;
const SLACK = 1.25;
const GAP = 0.45;
// Seen from the camera a vehicle hides what stands right behind it, so rows keep enough distance to show their sides.
const ROW_GAP = 2.9;
const CAR_WIDTH = CAR_TYPES.s.width;
// The conveyor belt. The tunnels hide the ends of its loop.
export const BELT = { pitch: 10.7, height: 19, tunnel: 26, hidden: 9 };
const LAYOUTS_TRIED = [4, 12, 16, 14];
const PRESSURE_STEPS = 5;
const MIN_RUN = 2;
const MAX_RUN = 6;
const JITTER = 5;
const CLOSE_ENOUGH = 0.05;
const PLAYOUTS = 24;
const CLOSER_LOOK = 36;
const LINK_REACH = 17;

const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));

function baseCarCount(level) {
  if (level <= 4) return lerp(6, 15, (level - 1) / 3);
  if (level <= 15) return lerp(20, 32, (level - 5) / 10);
  if (level <= 30) return lerp(32, 40, (level - 16) / 14);
  if (level <= 50) return lerp(40, 46, (level - 31) / 19);
  return lerp(46, 50, (level - 51) / 30);
}

function colorCount(level) {
  if (level === 1) return 3;
  if (level <= 3) return 4;
  if (level <= 5) return 5;
  if (level <= 9) return 6;
  if (level <= 14) return 7;
  if (level <= 20) return 8;
  if (level <= 30) return 9;
  if (level <= 50) return 10;
  return 12;
}

export function tierOf(level) {
  if (isFirst(level)) return 0;
  if (level <= 3) return 0;
  if (level % 10 === 0) return 3;
  if (level % 5 === 0 || (level > 15 && level % 5 === 3) || (level > 50 && level % 10 === 7)) return 2;
  return level <= 11 && level % 10 === 1 ? 0 : 1;
}

// Besides the kind of car park, the tricks that are not set aside are mixed in loosely.
const MIXABLE = ['mystery', 'garage', 'ice', 'masks', 'lock'].filter((name) => !SET_ASIDE.includes(name));

function spotlightOf(level, tier) {
  const unlocked = MIXABLE.filter((name) => level > FEATURE_LEVELS[name]);
  if (level < 8 || !unlocked.length) return [];
  const count = Math.min(unlocked.length, level < 25 ? 1 : level < 60 ? 2 : tier >= 2 ? 3 : 2);
  return createRng(mixSeed(level, 0x5f0)).shuffle(unlocked).slice(0, count);
}

// From level 20 every super-hard level, and every hard level ending in 5 from level 25, packs a bigger pile:
// about a third more vehicles, so exit paths cross and dig deeper.
export function isMessy(level) {
  const tier = tierOf(level);
  if (!['block', 'belt', 'belts'].includes(kindOf(level))) return false;
  return (tier === 3 && level >= 20) || (tier === 2 && level >= 25 && level % 10 === 5);
}

// These two are laid out below; all others come from lots.js.
const PLAIN_KINDS = ['block', 'belt'];

// `gentle` is for somebody who meets a kind for the first time on a level far beyond the one that introduces it.
export function levelSpec(level, { gentle = false } = {}) {
  const tier = tierOf(level);
  const kind = kindOf(level);
  const easy = gentle || isFirst(level);
  const messy = isMessy(level) && !gentle;
  const progress = 1 - Math.exp(-(level - 1) / 10);
  const cars = Math.round(baseCarCount(level) * [0.85, 1, 1.05, 1.1][tier]);
  const spotlight = spotlightOf(level, tier);
  const mix = lerp(0.4, 0.6, progress);
  const feature = (name, options, heavy) => {
    if (level < FEATURE_LEVELS[name] || SET_ASIDE.includes(name)) return null;
    if (level === FEATURE_LEVELS[name]) return { chance: 1, ...options };
    return spotlight.includes(name) ? { chance: 1, ...options, ...heavy } : { chance: mix, ...options };
  };
  return {
    level,
    tier,
    ...(!PLAIN_KINDS.includes(kind) && { kind: kind === 'outline' ? pictureOf(level) : kind }),
    ...(gentle && { gentle }),
    spotlight,
    messy,
    cars: easy ? Math.round(Math.max(14, Math.min(34, cars * 0.8))) : messy ? Math.round(Math.min(64, cars * 1.3) + 22 * Math.min(1, Math.max(0, (level - 40) / 120))) : Math.min(50, Math.max(6, cars)),
    colors: easy ? Math.min(8, colorCount(level) - 1) : colorCount(level),
    target: easy ? 0.9 : [lerp(0.95, 0.75, progress), lerp(0.8, 0.35, progress), lerp(0.5, 0.15, progress), lerp(0.3, 0.06, progress)][tier],
    belt: kind === 'belt' ? { chance: 1 } : null,
    mystery: feature('mystery', { share: 0.08 + 0.08 * progress }, { share: 0.16 + 0.1 * progress }),
    garage: feature('garage', { max: level < 35 ? 1 : 2, stack: 4 }, { max: level < 35 ? 2 : 3, stack: 5 }),
    ice: feature('ice', { max: level < 35 ? 2 : 4 }, { max: level < 35 ? 4 : 6 }),
    masks: feature('masks', { share: 0.12 + 0.12 * progress }, { share: 0.25 + 0.2 * progress }),
    lock: feature('lock', { max: level < 35 ? 1 : 3 }, { max: level < 35 ? 2 : 3 }),
    // A plain pile always has chains, the belt only now and then.
    link: level < FEATURE_LEVELS.link || !PLAIN_KINDS.includes(kind) || easy ? null : { chance: kind === 'block' ? 1 : mix, max: level < 40 ? 2 : 3 },
    typeWeights: level <= 3 ? [0.8, 0.2, 0] : tier >= 2 ? [0.3, 0.38, 0.32] : [0.42, 0.36, 0.22],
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

const round = (v) => Math.round(v * 100) / 100;

function insideArea(b, area) {
  const ex = b.hl * Math.abs(b.ux) + b.hw * Math.abs(b.uy);
  const ey = b.hl * Math.abs(b.uy) + b.hw * Math.abs(b.ux);
  return b.x - ex >= area.left && b.x + ex <= area.right && b.y - ey >= area.top && b.y + ey <= area.bottom;
}

// The car park is one block of vehicles, or two with the conveyor belt running between them.
function planLot(rng, spec) {
  const space = [0, 1, 2].reduce((sum, i) => sum + spec.typeWeights[i] * CAR_TYPES['sml'[i]].length, 0) * (CAR_WIDTH + ROW_GAP * 0.7);
  const sizeFor = (cars) => (cars * space) / DENSITY;
  const withBelt = Boolean(spec.belt) && rng.chance(spec.belt.chance);
  if (!withBelt) {
    const width = Math.min(HALF_WIDTH, Math.max(17, Math.sqrt(sizeFor(spec.cars) * LOT_ASPECT) / 2));
    const height = Math.max(17, (sizeFor(spec.cars) / width / 4) * SLACK);
    return { belt: null, areas: [{ left: -width, right: width, top: -height, bottom: height, share: 1, home: 0 }] };
  }
  // Work out how wide the lot gets when it fills the space between the road and the buttons.
  const guess = Math.round(spec.cars * 0.18);
  const filled = sizeFor(spec.cars - guess);
  const outer = Math.min(64, Math.max(38, (46.8 + Math.sqrt(2190 + 18.96 * filled)) / 9.48));
  const reach = outer - BELT.tunnel;
  const slots = Math.ceil((reach * 2 + BELT.hidden * 2) / BELT.pitch);
  const count = Math.min(slots - (slots > 6 && rng.chance(0.6) ? 1 : 0), Math.floor(spec.cars * 0.4));
  const rest = spec.cars - count;
  const width = Math.min(HALF_WIDTH, outer * 0.92);
  const share = 0.36 + rng.next() * 0.12;
  const tall = (part) => Math.max(22, (sizeFor(rest * part) / width / 2) * SLACK);
  const near = BELT.height / 2 + 4.5;
  // A closed belt has the upper block spread out over its whole length, so the first bus on it has to be dug free.
  const closed = rng.chance(spec.level < 16 ? 0.85 : 0.6);
  const upper = closed ? Math.max(width, reach) : width;
  const belt = { y: 0, reach: round(reach), outer: round(outer), slots, count, closed };
  return {
    belt,
    areas: [
      { left: -upper, right: upper, top: -near - tall(share), bottom: -near, share, home: -near, flat: closed ? 0.3 : 0.45 },
      { left: -width, right: width, top: near, bottom: near + tall(1 - share), share: 1 - share, home: near, flat: 0.3 },
    ],
  };
}

const beltBody = (belt) => box(0, belt.y, 0, belt.outer * 2, BELT.height);

function placeGarages(rng, spec, { areas, belt }) {
  if (!spec.garage || !rng.chance(spec.garage.chance)) return [];
  const count = rng.int(1, spec.garage.max);
  const walls = belt ? [beltBody(belt)] : [];
  const garages = [];
  for (let tries = 0; tries < 90 && garages.length < count; tries++) {
    const area = rng.pick(areas);
    const angle = rng.int(0, 3) * 90;
    const type = rng.chance(0.7) ? 's' : 'm';
    const x = round(lerp(area.left, area.right, 0.12 + 0.76 * rng.next()));
    const y = round(lerp(area.top, area.bottom, 0.12 + 0.76 * rng.next()));
    const [dx, dy] = rotate(GARAGE_SIZE / 2 + CAR_TYPES[type].length / 2 + 0.5, 0, angle);
    const garage = { x, y, angle, stack: rng.int(2, spec.garage.stack), exit: { x: round(x + dx), y: round(y + dy), angle, type } };
    const footprint = [garageBox(garage, GAP), carBox(garage.exit, GAP)];
    const path = exitCorridor(garage.exit);
    const clash = walls.some((wall) => overlaps(path, wall)) || garages.some((other) => {
      const theirs = [garageBox(other), carBox(other.exit)];
      return (
        footprint.some((f) => theirs.some((t) => overlaps(f, t))) ||
        overlaps(path, theirs[0]) ||
        overlaps(exitCorridor(other.exit), footprint[0])
      );
    });
    if (!clash && footprint.every((f) => insideArea(f, area))) garages.push(garage);
  }
  return garages;
}

// Vehicles stand straight up or across and are packed against each other like bricks, growing out from the middle of
// their block (or from the belt), with a little chance in the order so the outline comes out uneven.
function placeCars(rng, spec, { areas, belt }, garages, count) {
  const fixed = garages.flatMap((g) => [garageBox(g), carBox(g.exit)]).map(({ x, y, hl, hw, uy }) => {
    const [w, h] = Math.abs(uy) > 0.5 ? [hw, hl] : [hl, hw];
    return { left: x - w, right: x + w, top: y - h, bottom: y + h };
  });
  // An open belt can be used from the start: one column of the upper block stays empty.
  const lane = belt && !belt.closed ? round((rng.next() * 2 - 1) * (belt.reach - CAR_WIDTH)) : null;
  const cars = [];
  areas.forEach((area, index) => {
    const taken = fixed.slice();
    if (index === 0 && lane !== null) taken.push({ left: lane - CAR_WIDTH / 2 - 1, right: lane + CAR_WIDTH / 2 + 1, top: -999, bottom: 999 });
    // The tunnels stand up tall and would hide the lower part of a bus right behind them.
    if (index === 0 && belt) for (const side of [-1, 1]) taken.push({ left: side < 0 ? -99 : belt.reach - 6, right: side < 0 ? 6 - belt.reach : 99, top: area.bottom - 9, bottom: 999 });
    if (index === 1 && belt) for (const side of [-1, 1]) taken.push({ left: side < 0 ? -99 : belt.reach - 5, right: side < 0 ? 5 - belt.reach : 99, top: -999, bottom: area.top + 1.5 });
    const target = index === areas.length - 1 ? count - cars.length : Math.round(count * area.share);
    const spanX = (area.right - area.left) / 2;
    const spanY = area.home ? area.bottom - area.top : (area.bottom - area.top) / 2;
    // A block that fills an outline grows from the middle of that outline, wherever it is.
    const [midX, midY] = area.fill ? [(area.left + area.right) / 2, area.anchor ? area.home : (area.top + area.bottom) / 2] : [0, area.home];
    const seedX = [0, rng.next() * 6 - 3, (rng.next() * 2 - 1) * spanX * 0.7];
    const seeds = area.fill ? Array.from({ length: 40 }, () => [midX + (rng.next() * 2 - 1) * spanX * 0.8, midY + (rng.next() * 2 - 1) * spanY * 0.8]) : [];
    // A block that leans on something starts right at that edge.
    const seedAt = (y, h) => (area.anchor ? area.home - (area.anchor * h) / 2 : y);
    const placed = [];
    // Vehicles that have a place of their own come first, and the others fill up round them.
    for (const { x, y, angle, type } of area.first ?? []) {
      const { hl, hw, ux } = carBox({ x, y, angle, type });
      const [w, h] = Math.abs(ux) > 0.5 ? [hl, hw] : [hw, hl];
      taken.push({ left: x - w, right: x + w, top: y - h, bottom: y + h });
      placed.push({ x: round(x), y: round(y), angle, type });
    }
    for (let i = placed.length; i < target; i++) {
      const wanted = pickType(rng, spec.typeWeights);
      let best = null;
      for (const type of area.fill ? [wanted, ...['m', 's', 'l'].filter((other) => other !== wanted)] : [wanted]) {
      if (best) break;
      const { length } = CAR_TYPES[type];
      const consider = (left, top, w, h, upright) => {
        const right = left + w;
        const bottom = top + h;
        if (left < area.left - 0.01 || right > area.right + 0.01 || top < area.top - 0.01 || bottom > area.bottom + 0.01) return;
        const x = (left + right) / 2;
        const y = (top + bottom) / 2;
        const score = ((area.flat ?? 1) * ((x - midX) / spanX) ** 2 + ((y - midY) / spanY) ** 2) * (0.72 + 0.56 * rng.next());
        if (best && score >= best.score) return;
        for (const t of taken) if (left < t.right + GAP - 0.01 && right > t.left - GAP + 0.01 && top < t.bottom + ROW_GAP - 0.01 && bottom > t.top - ROW_GAP + 0.01) return;
        if (area.fits && !area.fits(left, top, right, bottom)) return;
        best = { score, x, y, upright, left, right, top, bottom, type };
      };
      const first = rng.chance(0.5);
      for (const upright of [first, !first]) {
        const [w, h] = upright ? [CAR_WIDTH, length] : [length, CAR_WIDTH];
        const start = area.home > 0 ? area.home : area.home < 0 ? area.home - h : -h / 2;
        if (!area.fill) for (const x of seedX) consider(x - w / 2, start, w, h, upright);
        else if (!placed.length) for (const [x, y] of seeds) consider(x - w / 2, seedAt(y, h) - h / 2, w, h, upright);
        if (lane !== null && index === 0) {
          consider(lane - CAR_WIDTH / 2 - 1.5 - w, start, w, h, upright);
          consider(lane + CAR_WIDTH / 2 + 1.5, start, w, h, upright);
        }
        for (const t of taken) {
          if (t.bottom > 900) {
            if (t.top > -900) for (const x of [t.left, t.right - w]) consider(x, t.top - ROW_GAP - h, w, h, upright);
            continue;
          }
          for (const top of [t.top, t.bottom - h, (t.top + t.bottom - h) / 2]) {
            consider(t.right + GAP, top, w, h, upright);
            consider(t.left - GAP - w, top, w, h, upright);
          }
          for (const left of [t.left, t.right - w]) {
            consider(left, t.bottom + ROW_GAP, w, h, upright);
            consider(left, t.top - ROW_GAP - h, w, h, upright);
          }
        }
      }
      }
      if (!best) continue;
      taken.push(best);
      placed.push({ x: round(best.x), y: round(best.y), angle: best.upright ? 90 : 0, type: best.type });
    }
    cars.push(...placed);
  });
  return cars;
}

function placeBeltCars(rng, spec, belt) {
  if (!belt) return [];
  const slots = rng.shuffle(Array.from({ length: belt.slots }, (_, i) => i)).slice(0, belt.count).sort((a, b) => a - b);
  return slots.map((slot) => ({ x: round((slot - (belt.slots - 1) / 2) * BELT.pitch), y: belt.y, angle: 270, type: rng.pick(['m', 'm', 'l']), belt: true, slot }));
}

// Every spot along the open part of the belt, as the strip a bus would drive up from there.
function beltColumns(belt) {
  const columns = [];
  const edge = belt.reach - CAR_WIDTH / 2;
  for (let x = -edge; x <= edge + 0.01; x += 0.5) columns.push(exitCorridor({ x, y: belt.y, angle: 270, type: 'm' }));
  return columns;
}

function orientCars(rng, cars, garages, belt, beltCars) {
  const bodies = garages.map((g) => garageBox(g));
  if (belt) bodies.push(beltBody(belt));
  const columns = belt ? beltColumns(belt).filter((column) => !garages.some((g) => overlaps(column, garageBox(g)))) : [];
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
  for (const car of beltCars) remaining.push({ beltCar: car });
  const removed = [];
  const order = [];
  while (remaining.length) {
    const open = [];
    const beltOpen = columns.some((column) => !remaining.some((o) => o.bounds && overlaps(column, o.bounds)));
    for (const item of remaining) {
      if (item.beltCar) {
        if (beltOpen) open.push({ item });
        continue;
      }
      const clear = item.headings.filter(
        ({ corridor }) =>
          !bodies.some((b) => overlaps(corridor, b)) &&
          !remaining.some((o) => o !== item && o.bounds && overlaps(corridor, o.bounds)),
      );
      if (clear.length) open.push({ item, clear });
    }
    if (!open.length) {
      const droppable = remaining.filter((r) => r.garage === undefined && !r.beltCar);
      if (!droppable.length) return null;
      const victim = rng.pick(droppable);
      remaining = remaining.filter((r) => r !== victim);
      continue;
    }
    const { item, clear } = rng.pick(open);
    if (item.beltCar) {
      order.push(item.beltCar);
      remaining = remaining.filter((r) => r !== item);
      continue;
    }
    const dependencies = ({ corridor }) => removed.filter((b) => overlaps(corridor, b)).length;
    const heading = clear.length === 2 && dependencies(clear[1]) > dependencies(clear[0]) ? clear[1] : clear[0];
    order.push({ ...heading.pose, garage: item.garage });
    if (item.garage !== undefined && --item.left > 0) continue;
    removed.push(item.bounds);
    remaining = remaining.filter((r) => r !== item);
  }
  return order;
}

function findBlockers(cars, belt) {
  const bounds = cars.map((car) => (car.belt ? null : carBox(car)));
  const inTheWay = (corridor, skip) => cars.flatMap((other, id) => (bounds[id] && !skip?.(other, id) && overlaps(corridor, bounds[id]) ? [id] : []));
  if (belt) {
    // Keep the easiest columns only: one that needs more vehicles gone than another never matters.
    const sets = beltColumns(belt).map((column) => inTheWay(column)).sort((a, b) => a.length - b.length);
    belt.columns = sets.filter((set, i) => !sets.slice(0, i).some((other) => other.every((id) => set.includes(id))));
  }
  cars.forEach((car, id) => {
    car.blockers = car.belt ? belt.columns[0].slice() : inTheWay(exitCorridor(car), (other, otherId) => (
      otherId === id || (car.garage !== undefined && car.garage === other.garage)));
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

const isPlain = (car) => !car.belt && car.garage === undefined && !car.mystery && car.linkedTo === undefined && car.lockedBy === undefined && car.keyFor === undefined;

// Linked cars leave together, so the second one moves up to right behind the first in the solution.
function addLinks(rng, spec, cars, belt) {
  if (!spec.link || !rng.chance(spec.link.chance)) return cars;
  let ordered = cars;
  const pairs = rng.int(1, spec.link.max);
  for (let pair = 0; pair < pairs; pair++) {
    findBlockers(ordered, belt);
    const options = ordered.flatMap((first, i) => ordered.flatMap((second, j) => (
      j > i && !first.linked && !second.linked && isPlain(first) && isPlain(second) &&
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

// Half of the passengers wait on each side of the ring. The left road empties first.
function splitRoads(rng, groups) {
  const count = Math.round(groups.length * (0.42 + rng.next() * 0.16));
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

const KIND_PLANS = {
  streets: planStreets, lanes: planLanes, carousel: planCarousel, lift: planLift, train: planTrain, belts: planBelts,
};

// The special car parks. Their vehicles leave one by one here too, so the order in which they do is a way to solve the level.
function buildKind(spec, rng) {
  const space = [0, 1, 2].reduce((sum, i) => sum + spec.typeWeights[i] * CAR_TYPES['sml'[i]].length, 0) * (CAR_WIDTH + ROW_GAP * 0.7);
  const sizeFor = (cars) => cars * space;
  const plan = OUTLINES[spec.kind] ? planOutline(rng, spec, sizeFor, spec.kind) : KIND_PLANS[spec.kind](rng, spec, sizeFor, spec.option, BELT);
  const { lot, areas, walls = [], riders = [], streetAhead, roadAhead, exits = [], deck, lanes } = plan;
  // One list of ways out for every belt or table that carries buses round.
  const columns = !plan.columns ? [] : lot.belts ? plan.columns : [plan.columns];
  const plainSpec = { ...spec, level: spec.level };
  const items = [];
  const plainCount = spec.cars - riders.length - (plan.count ?? 0) - (plan.loads ?? []).reduce((sum, load) => sum + load, 0);
  if (areas.length) items.push(...placeCars(rng, plainSpec, { areas, belt: null }, [], plainCount).map((car) => ({ car })));
  const layers = deck ? plan.loads.map((load, layer) => placeCars(rng, spec, { areas: [deck], belt: null }, [], load).map((car) => ({ car: { ...car, layer } }))) : [];
  if (lanes) for (let i = 0; i < spec.cars; i++) lanes[i % lanes.length].push(pickType(rng, spec.typeWeights));
  const train = [];
  for (let i = 0, room = plan.room; i < (plan.count ?? 0); i++) {
    const type = pickType(rng, spec.typeWeights);
    if ((room -= CAR_TYPES[type].length + lot.gap) < 0) break;
    train.push(type);
  }

  const headingsOf = (car) => [car, { ...car, angle: (car.angle + 180) % 360 }].flatMap((pose) => {
    const street = streetAhead?.(pose);
    const corridor = street ? exitCorridor(pose, street.distance) : exitCorridor(pose);
    if (pose.layer === undefined && walls.some((wall) => overlaps(corridor, wall))) {
      const far = roadAhead?.(pose);
      return far ? [{ pose: { ...pose, round: true }, corridor: exitCorridor(pose, far) }] : [];
    }
    return [{ pose: street ? { ...pose, street: { along: street.along, at: street.at } } : pose, corridor }];
  });
  const prepare = (item) => Object.assign(item, { bounds: carBox(item.car), headings: headingsOf(item.car) });
  let standing = [...items, ...(layers[0] ?? [])].map(prepare);
  let layer = 0;
  const waiting = riders.slice();
  const order = [];
  const gone = [];
  let trainGone = 0;
  let round = 0;
  const ahead = (boxes, corridor, skip) => boxes.filter((o) => o !== skip && overlaps(corridor, o.bounds)).length;
  for (;;) {
    if (deck && layer + 1 < layers.length && !standing.some((o) => o.car.layer === layer)) standing.push(...layers[++layer].map(prepare));
    const trainNow = train.length > trainGone ? trainBoxes(lot, train.slice(trainGone)) : [];
    const open = [];
    for (const item of standing) {
      const clear = item.headings.filter(({ pose, corridor }) => !ahead(standing, corridor, item) && !trainNow.some((b) => overlaps(corridor, b)) && (!pose.round || exits.some((exit) => !ahead(standing, exit, item))));
      // Loads of a platform are easy to get at, so that it soon goes down for the next one.
      if (clear.length) open.push(...Array(item.car.layer === undefined ? 1 : 5).fill({ item, clear }));
    }
    columns.forEach((ways, line) => {
      const here = waiting.filter((rider) => (rider.line ?? 0) === line);
      if (here.length && ways.some((column) => !ahead(standing, column))) open.push(...here.map((rider) => ({ rider })));
    });
    if (trainNow.length) open.push(...Array(Math.max(1, Math.round(open.length / 6))).fill({ train: true }));
    if (lanes) lanes.forEach((lane, i) => lane.length && open.push({ lane: i }));
    if (!open.length) {
      if (!standing.length && !waiting.length) break;
      if (!standing.length) return null;
      // Nobody can leave: take one out of the way for good.
      const victim = rng.pick(standing);
      standing = standing.filter((o) => o !== victim);
      continue;
    }
    const { item, clear, rider, lane } = rng.pick(open);
    if (rider) {
      waiting.splice(waiting.indexOf(rider), 1);
      order.push({ ...rider, type: rng.pick(rider.belt ? ['m', 'm', 'l'] : ['m', 'm', 's']) });
    } else if (item) {
      const weight = ({ corridor }) => gone.filter((b) => overlaps(corridor, b)).length;
      // Up to a third of them go round the flower bed, if there is one.
      const inwards = round < spec.cars * 0.34 ? clear.find(({ pose }) => pose.round) : undefined;
      const heading = inwards ?? (clear.length === 2 && weight(clear[1]) > weight(clear[0]) ? clear[1] : clear[0]);
      if (heading.pose.round) round++;
      order.push(heading.pose);
      gone.push(item.bounds);
      standing = standing.filter((o) => o !== item);
    } else if (lane !== undefined) {
      order.push({ type: lanes[lane].shift(), lane, angle: 270 });
    } else order.push({ type: train[trainGone++], train: true });
  }
  if (order.length < spec.cars * 0.8) return null;
  blockKind(order, lot, columns, streetAhead, train, { roadAhead, exits });
  return { number: spec.level, tier: spec.tier, ...(spec.gentle && { gentle: true }), cars: order, lot, garages: [] };
}

// Who stands in whose way in a special car park.
function blockKind(cars, lot, columns, streetAhead, train, { roadAhead, exits }) {
  const bounds = cars.map((car) => (car.train || car.belt || car.carousel || car.lane !== undefined ? null : carBox(car)));
  const inTheWay = (corridor, id) => cars.flatMap((other, i) => (
    bounds[i] && i !== id && (id === undefined || other.layer === undefined || other.layer === cars[id].layer) && overlaps(corridor, bounds[i]) ? [i] : []));
  columns.forEach((ways, line) => {
    const sets = ways.map((column) => inTheWay(column)).sort((a, b) => a.length - b.length);
    (lot.belts?.[line] ?? lot).columns = sets.filter((set, i) => !sets.slice(0, i).some((other) => other.every((id) => set.includes(id))));
  });
  if (exits.length) lot.round.ways = exits.map((exit) => inTheWay(exit));
  const bodies = train.map((_, k) => trainBoxes(lot, train.slice(k)));
  if (train.length) {
    const poses = trainPoses(lot, train);
    let i = 0;
    for (const car of cars) if (car.train) Object.assign(car, { x: poses[i].x, y: poses[i].y, angle: poses[i].angle, place: i++ });
  }
  if (lot.kind === 'lanes') {
    const tail = lot.xs.map(() => 0);
    const seen = lot.xs.map(() => []);
    cars.forEach((car, id) => {
      const { length } = CAR_TYPES[car.type];
      Object.assign(car, { x: lot.xs[car.lane], y: round(tail[car.lane] + length / 2) });
      tail[car.lane] += length + lot.gap;
      car.blockers = seen[car.lane].slice();
      seen[car.lane].push(id);
    });
    lot.depth = Math.max(...tail);
    return;
  }
  cars.forEach((car, id) => {
    if (car.carousel || car.belt) return (car.blockers = (lot.belts?.[car.line] ?? lot).columns[0].slice());
    if (car.train) return (car.blockers = cars.flatMap((other, i) => (other.train && other.place < car.place ? [i] : [])));
    const street = streetAhead?.(car);
    const corridor = exitCorridor(car, car.round ? roadAhead(car) : street?.distance);
    car.blockers = inTheWay(corridor, id);
    // The length the line of buses may still have when this one can pass behind its end.
    const free = bodies.findIndex((boxes) => !boxes.some((b) => overlaps(corridor, b)));
    if (train.length && free !== 0) {
      const last = free < 0 ? train.length : free;
      const lengths = train.map((type) => CAR_TYPES[type].length + lot.gap);
      car.behind = round(lengths.slice(last).reduce((a, b) => a + b, 0));
    }
  });
}

function buildLayout(spec, rng, floor = 0.8) {
  if (spec.kind) return buildKind(spec, rng);
  const lot = planLot(rng, spec);
  const { belt } = lot;
  const garages = placeGarages(rng, spec, lot);
  if (spec.garage?.chance === 1 && !garages.length) return null;
  const stacked = garages.reduce((sum, g) => sum + g.stack, 0);
  const beltCars = placeBeltCars(rng, spec, belt);
  const poses = placeCars(rng, spec, lot, garages, Math.max(3, spec.cars - stacked - beltCars.length));
  const oriented = orientCars(rng, poses, garages, belt, beltCars);
  if (!oriented || oriented.length < spec.cars * floor) return null;

  for (const car of oriented) if (car.garage === undefined) delete car.garage;
  const cars = addLinks(rng, spec, oriented, belt);
  findBlockers(cars, belt);
  addMysteryCars(rng, spec, cars);
  addLocks(rng, spec, cars);
  addIce(rng, spec, cars);
  const present = { mystery: cars.some((c) => c.mystery), lock: cars.some((c) => c.keyFor !== undefined), link: cars.some((c) => c.linkedTo !== undefined), ice: cars.some((c) => c.ice) };
  if (Object.entries(present).some(([name, found]) => !found && spec[name]?.chance === 1)) return null;

  return {
    number: spec.level,
    tier: spec.tier,
    ...(spec.gentle && { gentle: true }),
    cars,
    ...(belt && { belt: { y: belt.y, reach: belt.reach, outer: belt.outer, slots: belt.slots, columns: belt.columns } }),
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
  level.leftCount = splitRoads(rng, groups);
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
  // The longer it takes, the less exact the difficulty has to be, so that nobody waits long for a level.
  // The first levels are what everybody plays, so they are kept exact.
  const early = number <= 20;
  const closeEnough = (layouts) => (early ? 0.03 + layouts * 0.004 : CLOSE_ENOUGH + layouts * 0.012);
  const closer = early ? CLOSER_LOOK * 2 : CLOSER_LOOK;
  for (let attempt = 0, layouts = 0; layouts < LAYOUTS_TRIED[spec.tier] && attempt < 200 && bestGap > closeEnough(layouts); attempt++) {
    const rng = createRng(mixSeed(number, attempt));
    const layout = buildLayout(spec, rng, spec.messy && attempt < 120 ? 0.85 : 0.8);
    if (!layout) continue;
    layouts++;
    let [low, high] = [0, 1];
    for (let step = 0; step < PRESSURE_STEPS && bestGap > closeEnough(layouts); step++) {
      const pressure = (low + high) / 2;
      const level = fillQueue(rng, spec, layout, pressure);
      let { winRate, solution } = measureDifficulty(level, rng);
      if (Math.abs(winRate - spec.target) < bestGap) {
        // A promising one is looked at more closely, because a few lucky or unlucky runs say little.
        const more = measureDifficulty(level, rng, closer);
        winRate = (winRate * PLAYOUTS + more.winRate * closer) / (PLAYOUTS + closer);
        solution ??= more.solution;
      }
      if (winRate > spec.target) low = pressure;
      else high = pressure;
      const gap = Math.abs(winRate - spec.target);
      if (!solution || gap >= bestGap) continue;
      bestGap = gap;
      best = { ...level, winRate, solution };
    }
  }
  if (!best && spec.messy) return generateLevel(number, { ...spec, messy: false, cars: Math.min(50, spec.cars) });
  if (!best) throw new Error(`No solvable layout found for level ${number}`);
  return best;
}

export function lotBounds(level) {
  const { belt, lot } = level;
  if (lot) return kindBounds(level);
  const boxes = [...level.cars.filter((c) => !c.belt).map((c) => carBox(c)), ...level.garages.map((g) => garageBox(g))];
  if (belt) boxes.push(box(0, belt.y, 0, belt.outer * 2, BELT.height + 8));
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

function kindBounds({ lot, cars }) {
  const spans = [];
  for (const car of cars) {
    if (car.carousel || car.belt || (car.train && lot.kind === 'train')) continue;
    const { hl, hw, ux, uy } = carBox(car);
    const [w, h] = [hl * Math.abs(ux) + hw * Math.abs(uy), hl * Math.abs(uy) + hw * Math.abs(ux)];
    spans.push([car.x - w, car.y - h, car.x + w, car.y + h]);
  }
  for (const [x, y] of lot.lines?.[0] ?? []) spans.push([x - 3, y - 3, x + 3, y + 3]);
  for (const [l, t, r, b] of lot.pads ?? []) spans.push([l - 2, t - 2, r + 2, b + 2]);
  for (const [x, y] of lot.lane ?? []) spans.push([x - 6, y - 2, x + 6, y + 5]);
  for (const b of lot.belts ?? []) spans.push([-b.outer, b.y - BELT.height / 2 - 4, b.outer, b.y + BELT.height / 2 + 4]);
  if (lot.radius) spans.push([-lot.radius, -lot.radius, lot.radius, lot.radius]);
  if (lot.w) spans.push([-lot.w, -lot.h, lot.w, lot.h]);
  if (lot.kind === 'lanes') spans.push([lot.xs[0] - 7, -3, lot.xs.at(-1) + 7, lot.depth + 2]);
  return { minX: Math.min(...spans.map((s) => s[0])), minY: Math.min(...spans.map((s) => s[1])), maxX: Math.max(...spans.map((s) => s[2])), maxY: Math.max(...spans.map((s) => s[3])) };
}
