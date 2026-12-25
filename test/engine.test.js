import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_SLOTS, Game, MAX_SLOTS, STATUS } from '../src/engine.js';
import { shuffleCarColors } from '../src/bots.js';
import { generateLevel } from '../src/generator.js';
import { createRng } from '../src/rng.js';

const car = (color, extra = {}) => ({ x: 0, y: 0, angle: 0, type: 's', color, blockers: [], ...extra });
const people = (...runs) => runs.flatMap(([color, n]) => Array(n).fill(color));
const makeLevel = (cars, queue, garages = []) => ({ cars, queue, garages });
const drive = (game, id, options) => {
  const result = game.dispatch(id, options);
  if (result.ok) {
    game.arrive(id);
    game.boardAll();
  }
  return result;
};

test('blocked car stays until its blocker leaves', () => {
  const game = new Game(makeLevel([car(0), car(1, { blockers: [0] })], people([0, 4], [1, 4])));
  assert.equal(drive(game, 1).reason, 'blocked');
  assert.ok(drive(game, 0).ok);
  assert.ok(drive(game, 1).ok);
  assert.ok(game.isWon());
});

test('only the front of the queue boards and the first arrival fills first', () => {
  const game = new Game(makeLevel([car(0), car(0), car(1)], people([0, 5], [1, 4], [0, 3])));
  game.dispatch(0); game.dispatch(1);
  game.arrive(1); game.arrive(0);
  game.boardAll();
  assert.equal(game.status[1], STATUS.GONE);
  assert.equal(game.filled[0], 1);
  drive(game, 2);
  assert.ok(game.isWon());
});

test('full slots with nobody to board is stuck, and each remedy unsticks it', () => {
  const level = makeLevel([...Array(BASE_SLOTS).fill(1), 0].map((c) => car(c)), people([0, 4], [1, 4 * BASE_SLOTS]));
  const stuck = () => {
    const game = new Game(level);
    for (let id = 0; id < BASE_SLOTS; id++) drive(game, id);
    assert.ok(game.isStuck());
    assert.equal(game.dispatch(BASE_SLOTS).reason, 'full');
    return game;
  };
  const withSlot = stuck();
  withSlot.addSlot();
  drive(withSlot, BASE_SLOTS);
  assert.ok(withSlot.isWon());
  const sorted = stuck();
  sorted.sortPassengers();
  sorted.boardAll();
  assert.ok(!sorted.isStuck());
  drive(sorted, BASE_SLOTS);
  assert.ok(sorted.isWon());
});

test('a new game starts with four slots', () => {
  assert.equal(new Game(generateLevel(1)).slots.length, 4);
});

test('mystery color is revealed once unblocked', () => {
  const game = new Game(makeLevel([car(0), car(1, { mystery: true, blockers: [0] })], people([0, 4], [1, 4])));
  assert.equal(game.revealed[1], false);
  drive(game, 0);
  assert.equal(game.revealed[1], true);
});

test('garage releases its cars one at a time', () => {
  const cars = [car(0, { garage: 0 }), car(1, { garage: 0 })];
  const game = new Game(makeLevel(cars, people([0, 4], [1, 4]), [{ cars: [0, 1] }]));
  assert.equal(drive(game, 1).reason, 'unavailable');
  assert.equal(game.garageRemaining(0), 1);
  assert.equal(drive(game, 0).emerged, 1);
  assert.ok(drive(game, 1).ok);
});

test('locked car needs the key car to leave, airlift ignores locks and blockers', () => {
  const level = makeLevel([car(0, { keyFor: 1 }), car(1, { lockedBy: 0, blockers: [0] })], people([0, 4], [1, 4]));
  assert.equal(new Game(level).dispatch(1).reason, 'locked');
  assert.ok(new Game(level).dispatch(1, { airlift: true }).ok);
  const game = new Game(level);
  drive(game, 0);
  assert.ok(drive(game, 1).ok);
});

function assertConsistent(game, label) {
  const balance = {};
  game.status.forEach((_, id) => (balance[game.colors[id]] = (balance[game.colors[id]] ?? 0) + game.seatsLeft(id)));
  game.queue.slice(game.head).forEach((c) => balance[c]--);
  assert.ok(Object.values(balance).every((n) => n === 0), `${label}: passengers do not match seats`);
  const inSlots = game.slots.filter((id) => id >= 0).sort((a, b) => a - b);
  const expected = game.status.flatMap((s, id) => (s === STATUS.TRANSIT || s === STATUS.PARKED ? [id] : []));
  assert.deepEqual(inSlots, expected, `${label}: slots do not match statuses`);
}

test('random play with boosters stays consistent and can always be finished', () => {
  const rng = createRng(7);
  let stuckCount = 0;
  let shuffles = 0;
  for (let n = 1; n <= 150; n++) {
    const game = new Game(generateLevel(n));
    let guard = 0;
    while (!game.isWon()) {
      assert.ok(guard++ < 2000, `level ${n} did not finish`);
      const roll = rng.next();
      if (game.isStuck()) {
        stuckCount++;
        if (roll < 0.3 && game.slots.length < MAX_SLOTS) game.addSlot();
        else assert.ok(game.sortPassengers());
      } else if (roll < 0.05 && game.hasFreeSlot()) {
        const lot = game.status.flatMap((s, id) => (s === STATUS.LOT ? [id] : []));
        if (lot.length) assert.ok(game.dispatch(rng.pick(lot), { airlift: true }).ok);
      } else if (roll < 0.08) {
        if (shuffleCarColors(game, rng)) shuffles++;
      } else if (roll < 0.1) {
        game.sortPassengers();
      } else if (game.hasFreeSlot()) {
        const movable = game.movableCars();
        if (movable.length) game.dispatch(rng.pick(movable));
      }
      if (rng.chance(0.6)) game.settleTransit();
      if (rng.chance(0.1)) Object.assign(game, new Game(game.level, JSON.parse(JSON.stringify(game.snapshot()))));
      game.boardAll();
      assertConsistent(game, `level ${n}`);
    }
  }
  assert.ok(stuckCount > 50 && shuffles > 20, `weak coverage: ${stuckCount} stuck, ${shuffles} shuffles`);
});
