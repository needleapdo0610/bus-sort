import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { BELT, FEATURE_LEVELS, SET_ASIDE, generateLevel, isMessy, levelSpec, replaySolution } from '../src/generator.js';
import { COMING, FIRST_SEEN, kindIn, kindOf, metAs, needsGentle } from '../src/schedule.js';
import { trainBoxes } from '../src/lots.js';
import { CAR_TYPES, box, carBox, exitCorridor, garageBox, overlaps } from '../src/geometry.js';

const COUNT = 1000;
const WORKERS = 6;
const generated = await Promise.all(Array.from({ length: WORKERS }, (_, offset) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./generate-worker.js', import.meta.url), { workerData: { offset, step: WORKERS, count: COUNT } });
  worker.once('message', resolve);
  worker.once('error', reject);
})));
const levels = generated.flat().sort((a, b) => a.number - b.number);

test('levels 1-1000 are solved by their recorded solution', () => {
  for (const level of levels) assert.ok(replaySolution(level), `level ${level.number}`);
});

test('no vehicles or garages overlap', () => {
  for (const level of levels) {
    const boxes = level.cars.map((c) => carBox(c));
    const garages = level.garages.map((g) => garageBox(g));
    for (let i = 0; i < boxes.length; i++) {
      assert.ok(!garages.some((g) => overlaps(g, boxes[i])), `level ${level.number} car ${i} in garage`);
      for (let j = i + 1; j < boxes.length; j++) {
        const sameGarage = level.cars[i].garage !== undefined && level.cars[i].garage === level.cars[j].garage;
        // Loads of a lift take turns, and what is carried round has places of its own, checked below.
        const apart = level.cars[i].layer !== level.cars[j].layer && level.cars[i].layer !== undefined && level.cars[j].layer !== undefined;
        if (!sameGarage && !apart) assert.ok(!overlaps(boxes[i], boxes[j]), `level ${level.number}: ${i} and ${j}`);
      }
    }
  }
});

test('no car has a garage in its exit path', () => {
  for (const level of levels) {
    for (const car of level.cars) {
      if (car.belt) continue;
      assert.ok(!level.garages.some((g) => overlaps(exitCorridor(car), garageBox(g))), `level ${level.number}`);
    }
  }
});

test('the belt runs clear of every other vehicle, and every bus on it can get away in the end', () => {
  let open = 0;
  let closed = 0;
  for (const level of levels.filter((l) => l.belt)) {
    const { belt } = level;
    const strip = box(0, belt.y, 0, belt.outer * 2, BELT.height);
    const riders = level.cars.filter((car) => car.belt);
    assert.ok(riders.length >= 3, `level ${level.number}: ${riders.length} buses on the belt`);
    assert.equal(new Set(riders.map((car) => car.slot)).size, riders.length);
    // The hidden part of the loop is long enough for a bus to turn round out of sight.
    assert.ok(belt.slots * BELT.pitch >= belt.reach * 2 + CAR_TYPES.l.width * 2, `level ${level.number}: loop too short`);
    for (const car of level.cars) if (!car.belt) assert.ok(!overlaps(carBox(car), strip) && !overlaps(exitCorridor(car), strip), `level ${level.number}`);
    assert.ok(belt.columns.length > 0 && belt.columns.every((column) => column.every((id) => !level.cars[id].belt)));
    if (belt.columns[0].length) closed++;
    else open++;
  }
  assert.ok(open > 15 && closed > 30, `${open} open, ${closed} closed`);
});

test('every vehicle that stands still stands straight, and passengers wait on both sides', () => {
  for (const level of levels) {
    assert.ok(level.cars.every((car) => car.carousel || car.train || car.angle % 90 === 0), `level ${level.number}`);
    assert.ok(level.leftCount > 0 && level.leftCount < level.queue.length, `level ${level.number}`);
  }
});

test('every color has exactly as many passengers as seats', () => {
  for (const level of levels) {
    const balance = {};
    for (const car of level.cars) balance[car.color] = (balance[car.color] ?? 0) + CAR_TYPES[car.type].capacity;
    for (const color of level.queue) balance[color]--;
    assert.ok(Object.values(balance).every((n) => n === 0), `level ${level.number}`);
  }
});

test('generation is deterministic', () => {
  for (const n of [1, 6, 9, 13, 17, 21, 26, 31, 77, 500, 1000]) assert.deepEqual(generateLevel(n), levels[n - 1]);
});

test('car counts stay near the difficulty curve', () => {
  for (const level of levels) {
    const { cars } = levelSpec(level.number);
    assert.ok(level.cars.length >= cars * 0.8 && level.cars.length <= cars, `level ${level.number}: ${level.cars.length}/${cars}`);
  }
});

test('features appear on their introduction level and never before', () => {
  const present = {
    belt: (l) => Boolean(l.belt),
    ice: (l) => l.cars.some((c) => c.ice),
    masks: (l) => l.masks?.length > 0,
    link: (l) => l.cars.some((c) => c.linkedTo !== undefined),
    mystery: (l) => l.cars.some((c) => c.mystery),
    garage: (l) => l.garages.length > 0,
    lock: (l) => l.cars.some((c) => c.lockedBy !== undefined),
  };
  for (const [feature, check] of Object.entries(present)) {
    if (SET_ASIDE.includes(feature)) {
      assert.ok(!levels.some(check), `${feature} is set aside`);
      continue;
    }
    const first = FEATURE_LEVELS[feature];
    assert.ok(check(levels[first - 1]), `${feature} missing on ${first}`);
    assert.ok(!levels.slice(0, first - 1).some(check), `${feature} appears before ${first}`);
  }
});

test('an attentive bot loses more often on harder tiers', () => {
  const rates = [[], [], [], []];
  for (const level of levels.slice(20, 220)) rates[level.tier].push(level.winRate);
  const [, normal, hard, extreme] = rates.map((r) => r.reduce((sum, rate) => sum + rate, 0) / r.length);
  assert.ok(normal < 0.75 && hard < normal - 0.1 && extreme < hard, `${normal} ${hard} ${extreme}`);
});

test('neighbouring levels never share a kind of car park, and every kind is as planned', () => {
  for (const level of levels) assert.equal(kindIn(level), kindOf(level.number), `level ${level.number}`);
  for (const level of levels.slice(6)) assert.notEqual(kindOf(level.number), kindOf(level.number + 1), `levels ${level.number} and ${level.number + 1}`);
  for (const [kind, first] of Object.entries(FIRST_SEEN)) {
    const seen = levels.filter((level) => kindOf(level.number) === kind).map((level) => level.number);
    if (COMING.includes(kind)) assert.equal(seen.length, 0, kind);
    else assert.ok(seen[0] === first && seen.length > 60, `${kind} first on ${seen[0]}, ${seen.length} times`);
  }
  // A plain pile always has chains once they are known.
  for (const level of levels.slice(23)) if (kindOf(level.number) === 'block') assert.ok(level.cars.some((car) => car.linkedTo !== undefined), `level ${level.number} is plain`);
});

test('a new kind starts with an easy level, and later for whoever is already past it', () => {
  for (const [kind, first] of Object.entries(FIRST_SEEN)) {
    if (COMING.includes(kind) || ['belt', 'outline'].includes(kind)) continue;
    assert.ok(levels[first - 1].winRate >= 0.75, `${kind}: ${levels[first - 1].winRate}`);
    const later = levels.find((level) => level.number > 60 && kindOf(level.number) === kind).number;
    assert.ok(needsGentle(later, {}) && !needsGentle(later, { [metAs(kind)]: true }) && !needsGentle(first, {}));
    const gentle = generateLevel(later, levelSpec(later, { gentle: true }));
    assert.ok(gentle.gentle && gentle.winRate >= 0.75 && replaySolution(gentle), `${kind} on ${later}: ${gentle.winRate}`);
    assert.ok(gentle.cars.length < levels[later - 1].cars.length);
  }
});

test('vehicles stay inside the painted ground of their car park', () => {
  for (const level of levels.filter((l) => l.lot)) {
    for (const car of level.cars) {
      const { x, y, hl, hw, ux } = carBox(car);
      const [w, h] = Math.abs(ux) > 0.5 ? [hl, hw] : [hw, hl];
      if (level.lot.pads) assert.ok(level.lot.pads.some(([l, t, r, b]) => x - w >= l - 0.1 && x + w <= r + 0.1 && y - h >= t - 0.1 && y + h <= b + 0.1), `level ${level.number}`);
      if (level.lot.kind === 'lanes') assert.ok(y - h >= -0.1 && y + h <= level.lot.depth, `level ${level.number}`);
    }
  }
});

test('buses that are carried round run clear of everything else and always find a way out', () => {
  const open = { carousel: 0, belts: 0 };
  for (const level of levels.filter((l) => l.lot?.kind in open)) {
    const { lot } = level;
    const label = `level ${level.number}`;
    const parts = lot.belts ?? [lot];
    parts.forEach((part, line) => {
      const riders = level.cars.filter((car) => (lot.belts ? car.belt && car.line === line : car.carousel));
      assert.ok(riders.length >= 4, `${label}: ${riders.length} buses`);
      assert.equal(new Set(riders.map((car) => car.slot ?? car.seat)).size, riders.length, label);
      assert.ok(part.columns.length > 0 && part.columns.every((column) => column.every((id) => !level.cars[id].belt && !level.cars[id].carousel)), label);
      if (!part.columns[0].length) open[lot.kind]++;
      if (lot.belts) {
        assert.ok(part.slots * BELT.pitch >= part.reach * 2 + CAR_TYPES.l.width * 2, `${label}: loop too short`);
        const strip = box(0, part.y, 0, part.outer * 2, BELT.height);
        for (const car of level.cars) if (!car.belt) assert.ok(!overlaps(carBox(car), strip) && !overlaps(exitCorridor(car), strip), label);
      }
    });
    if (lot.kind !== 'carousel') continue;
    for (const car of level.cars.filter((one) => !one.carousel)) {
      for (let degrees = 0; degrees < 180; degrees += 15) {
        const table = box(0, 0, degrees, lot.radius * 2, lot.radius * 2 * Math.tan(Math.PI / 24));
        assert.ok(!overlaps(carBox(car), table) && !overlaps(exitCorridor(car), table), `${label}: on the table`);
      }
    }
  }
  // Now and then a way out is open from the start.
  assert.ok(open.carousel > 0 && open.belts > 0, JSON.stringify(open));
});

test('the long line fits on its lane, and its first bus can always leave', () => {
  for (const level of levels.filter((l) => l.lot?.kind === 'train')) {
    const { lane, gap } = level.lot;
    const label = `level ${level.number}`;
    const line = level.cars.filter((car) => car.train).sort((a, b) => a.place - b.place);
    const long = lane.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - lane[i][0], y - lane[i][1]), 0);
    assert.ok(line.reduce((sum, car) => sum + CAR_TYPES[car.type].length + gap, -gap) <= long + 0.1, `${label}: longer than its lane`);
    line.forEach((car, place) => assert.deepEqual([car.place, car.blockers.length], [place, place], label));
    // Whoever is told how short the line has to be can leave exactly then.
    const types = line.map((car) => car.type);
    assert.ok(level.cars.some((car) => car.behind !== undefined), `${label}: nobody waits for the line`);
    for (const car of level.cars.filter((one) => one.behind !== undefined)) {
      const left = types.findIndex((_, k) => types.slice(k).reduce((sum, type) => sum + CAR_TYPES[type].length + gap, 0) <= car.behind + 0.01);
      const rest = left < 0 ? [] : types.slice(left);
      assert.ok(!trainBoxes(level.lot, rest).some((b) => overlaps(b, exitCorridor(car))), `${label}: drives through the line`);
    }
  }
});

test('round the flower bed some buses always wait for a way out, and nobody drives over the flowers', () => {
  for (const level of levels.filter((l) => l.lot?.round)) {
    const { ways, bed, edge } = level.lot.round;
    const label = `level ${level.number}`;
    const inwards = level.cars.filter((car) => car.round);
    assert.ok(inwards.length >= 2, `${label}: ${inwards.length} face the bed`);
    assert.ok(ways.length === 4 && ways.every((way) => way.length), `${label}: a way out is open from the start`);
    const flowers = [0, 45, 90, 135].map((angle) => box(0, 0, angle, bed * 1.8, bed));
    for (const car of level.cars) {
      assert.ok(Math.hypot(Math.max(0, Math.abs(car.x) - CAR_TYPES.s.width / 2), Math.max(0, Math.abs(car.y) - CAR_TYPES.s.width / 2)) > edge - 8, `${label}: parked on the road`);
      if (!car.round) assert.ok(!flowers.some((part) => overlaps(exitCorridor(car), part)), `${label}: over the flowers`);
    }
  }
});

test('a lift brings two or three loads, each of them fitting on the platform', () => {
  for (const level of levels.filter((l) => l.lot?.kind === 'lift')) {
    const { w, h, layers } = level.lot;
    const loads = Array.from({ length: layers }, (_, layer) => level.cars.filter((car) => car.layer === layer));
    assert.ok(layers >= 2 && layers <= 3 && loads.every((load) => load.length >= 3), `level ${level.number}: ${loads.map((load) => load.length)}`);
    for (const car of loads.flat()) {
      const { x, y, hl, hw, ux } = carBox(car);
      const [a, b] = Math.abs(ux) > 0.5 ? [hl, hw] : [hw, hl];
      assert.ok(Math.abs(x) + a <= w + 0.1 && Math.abs(y) + b <= h + 0.1, `level ${level.number}: over the edge`);
      assert.ok(car.blockers.every((id) => level.cars[id].layer === undefined || level.cars[id].layer === car.layer), `level ${level.number}: waits for another load`);
    }
  }
});

test('on the streets a bus only waits for those between it and the next street', () => {
  for (const level of levels.filter((l) => l.lot?.kind === 'streets')) {
    assert.ok(level.cars.some((car) => car.street), `level ${level.number}`);
    for (const car of level.cars) {
      const pad = level.lot.pads.findIndex(([l, t, r, b]) => car.x > l && car.x < r && car.y > t && car.y < b);
      for (const id of car.blockers) {
        const other = level.cars[id];
        const [l, t, r, b] = level.lot.pads[pad];
        if (car.street) assert.ok(other.x > l && other.x < r && other.y > t && other.y < b, `level ${level.number}: ${id} on another island`);
      }
    }
  }
});

test('big piles from level 40 on pack more vehicles than plain levels', () => {
  const messy = levels.slice(39).filter((level) => isMessy(level.number));
  const average = messy.reduce((sum, level) => sum + level.cars.length, 0) / messy.length;
  assert.ok(average >= 54, `average ${average}`);
  for (const level of messy) assert.ok(level.cars.length >= 48, `level ${level.number}: ${level.cars.length}`);
});
