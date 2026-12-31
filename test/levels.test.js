import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { BELT, FEATURE_LEVELS, SET_ASIDE, generateLevel, isMessy, levelSpec, replaySolution } from '../src/generator.js';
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
        if (!sameGarage) assert.ok(!overlaps(boxes[i], boxes[j]), `level ${level.number}: ${i} and ${j}`);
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
  assert.ok(open > 40 && closed > 40, `${open} open, ${closed} closed`);
});

test('every vehicle stands straight and passengers wait on both sides', () => {
  for (const level of levels) {
    assert.ok(level.cars.every((car) => car.angle % 90 === 0), `level ${level.number}`);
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

test('neighbouring levels lean on different tricks', () => {
  const mechanics = {
    belt: (l) => Boolean(l.belt),
    ice: (l) => l.cars.some((c) => c.ice),
    masks: (l) => l.masks?.length > 0,
    link: (l) => l.cars.some((c) => c.linkedTo !== undefined),
    mystery: (l) => l.cars.some((c) => c.mystery),
    garage: (l) => l.garages.length > 0,
    lock: (l) => l.cars.some((c) => c.lockedBy !== undefined),
  };
  const mixOf = (l) => Object.keys(mechanics).filter((name) => mechanics[name](l)).join('+');
  for (const level of levels.slice(24)) assert.ok(mixOf(level), `level ${level.number} is plain`);
  const distinct = new Set(levels.slice(24, 124).map(mixOf));
  assert.ok(distinct.size >= (SET_ASIDE.length ? 4 : 30), `only ${distinct.size} combinations in levels 25-124`);
});

test('big piles from level 40 on pack more vehicles than plain levels', () => {
  const messy = levels.slice(39).filter((level) => isMessy(level.number));
  const average = messy.reduce((sum, level) => sum + level.cars.length, 0) / messy.length;
  assert.ok(average >= 54, `average ${average}`);
  for (const level of messy) assert.ok(level.cars.length >= 48, `level ${level.number}: ${level.cars.length}`);
});
