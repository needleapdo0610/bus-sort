import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_LEVELS, generateLevel, levelSpec, replaySolution } from '../src/generator.js';
import { CAR_TYPES, carBox, exitCorridor, garageBox, overlaps } from '../src/geometry.js';

const levels = Array.from({ length: 1000 }, (_, i) => generateLevel(i + 1));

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
      assert.ok(!level.garages.some((g) => overlaps(exitCorridor(car), garageBox(g))), `level ${level.number}`);
    }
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
  for (const n of [1, 10, 18, 31, 77, 500, 1000]) assert.deepEqual(generateLevel(n), levels[n - 1]);
});

test('car counts stay near the difficulty curve', () => {
  for (const level of levels) {
    const { cars } = levelSpec(level.number);
    assert.ok(level.cars.length >= cars * 0.8 && level.cars.length <= cars, `level ${level.number}: ${level.cars.length}/${cars}`);
  }
});

test('features appear on their introduction level and never before', () => {
  const present = {
    mystery: (l) => l.cars.some((c) => c.mystery),
    garage: (l) => l.garages.length > 0,
    lock: (l) => l.cars.some((c) => c.lockedBy !== undefined),
  };
  for (const [feature, check] of Object.entries(present)) {
    const first = FEATURE_LEVELS[feature];
    assert.ok(check(levels[first - 1]), `${feature} missing on ${first}`);
    assert.ok(!levels.slice(0, first - 1).some(check), `${feature} appears before ${first}`);
  }
});
