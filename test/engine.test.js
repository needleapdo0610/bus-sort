import test from 'node:test';
import assert from 'node:assert/strict';
import { BASE_SLOTS, ENTRY_ROW, GATE_ROWS, Game, LANES, LEFT_ENTRY_ROW, MAX_SLOTS, RING_ROWS, STATUS, VIP_SLOT, adoptOldBoard, isUntouched } from '../src/engine.js';
import { CAR_TYPES } from '../src/geometry.js';
import { shuffleCarColors } from '../src/bots.js';
import { generateLevel } from '../src/generator.js';
import { createRng } from '../src/rng.js';

const car = (color, extra = {}) => ({ x: 0, y: 0, angle: 0, type: 's', color, blockers: [], ...extra });
const people = (...runs) => runs.flatMap(([color, n]) => Array(n).fill(color));
const SEATS = CAR_TYPES.s.capacity;
// More passengers than the ring holds, in whole buses.
const FULL_RING = Math.ceil((RING_ROWS * LANES) / SEATS) * SEATS;
const makeLevel = (cars, queue, garages = []) => ({ cars, queue, garages });
const drive = (game, id, options) => {
  const result = game.dispatch(id, options);
  if (result.ok) {
    game.settleTransit();
    game.boardAll();
  }
  return result;
};

test('blocked car stays until its blocker leaves', () => {
  const game = new Game(makeLevel([car(0), car(1, { blockers: [0] })], people([0, SEATS], [1, SEATS])));
  assert.equal(drive(game, 1).reason, 'blocked');
  assert.ok(drive(game, 0).ok);
  assert.ok(drive(game, 1).ok);
  assert.ok(game.isWon());
});

test('the first arrival of a color fills first, wherever its passengers are on the ring', () => {
  const game = new Game(makeLevel([car(0), car(0), car(1)], people([1, SEATS], [0, SEATS * 2])));
  game.dispatch(0); game.dispatch(1);
  game.arrive(1);
  game.boardAll();
  assert.equal(game.status[1], STATUS.GONE);
  assert.equal(game.waiting(), SEATS * 2);
  game.arrive(0);
  game.boardAll();
  drive(game, 2);
  assert.ok(game.isWon());
});

test('a passenger beyond a full ring cannot board', () => {
  const cars = FULL_RING / SEATS;
  const game = new Game(makeLevel([...Array(cars).fill(1), 0].map((c) => car(c)), people([1, FULL_RING], [0, SEATS])));
  drive(game, cars);
  assert.equal(game.waiting(), FULL_RING + SEATS);
  drive(game, 0);
  assert.equal(game.waiting(), FULL_RING - SEATS);
});

test('turning the ring row by row ends in the same state as boarding at once', () => {
  for (const n of [3, 6, 21, 31, 60]) {
    const level = generateLevel(n);
    const stepped = new Game(level);
    const instant = new Game(level);
    for (const id of level.solution) {
      for (const game of [stepped, instant]) {
        assert.ok(game.dispatch(id).ok);
        game.settleTransit();
      }
      instant.boardAll();
      for (let turn = 0; stepped.canBoard() || stepped.canEnter(); turn++) {
        assert.ok(turn < 2000, `level ${n} ring never settles`);
        stepped.turnRing();
      }
      assert.equal(stepped.waiting(), instant.waiting());
      assert.deepEqual(stepped.slots, instant.slots);
    }
    assert.ok(stepped.isWon());
  }
});

test('full slots with nobody to board is stuck, and each remedy unsticks it', () => {
  const level = makeLevel([...Array(BASE_SLOTS).fill(1), ...Array(FULL_RING / SEATS).fill(0)].map((c) => car(c)), people([0, FULL_RING], [1, SEATS * BASE_SLOTS]));
  const stuck = () => {
    const game = new Game(level);
    for (let id = 0; id < BASE_SLOTS; id++) drive(game, id);
    assert.ok(game.isStuck());
    assert.equal(game.dispatch(BASE_SLOTS).reason, 'full');
    return game;
  };
  const withSlot = stuck();
  withSlot.addSlot();
  for (let id = BASE_SLOTS; id < level.cars.length; id++) drive(withSlot, id);
  assert.ok(withSlot.isWon());
  const sorted = stuck();
  sorted.sortPassengers();
  sorted.boardAll();
  assert.ok(!sorted.isStuck());
  for (let id = BASE_SLOTS; id < level.cars.length; id++) drive(sorted, id);
  assert.ok(sorted.isWon());
});

test('a new game starts with four slots and a free VIP bay', () => {
  const game = new Game(generateLevel(1));
  assert.equal(game.slots.length, 4);
  assert.equal(game.vip, -1);
});

test('everyone standing in the opening gets off at once, and nobody else', () => {
  const crowd = RING_ROWS * LANES;
  const game = new Game(makeLevel([car(0, { type: 'l' })], Array(crowd).fill(0)));
  game.fillRing();
  assert.equal(game.head, crowd);
  game.dispatch(0);
  assert.equal(game.boardAtGate().length, 0);
  game.arrive(0);
  const boarded = game.boardAtGate();
  assert.equal(boarded.length, (GATE_ROWS * 2 + 1) * LANES);
  assert.deepEqual([boarded[0].row, boarded[0].lane], [-GATE_ROWS, LANES - 1]);
  assert.ok(boarded.every(({ row }) => Math.abs(row) <= GATE_ROWS));
});

test('the VIP bay takes one vehicle, however full the slots are, and is free again once it leaves', () => {
  const cars = [car(1), car(1), car(1), car(1), car(0, { blockers: [5] }), car(2)];
  const game = new Game(makeLevel(cars, people([0, SEATS], [2, SEATS], [3, FULL_RING], [1, SEATS * 4])));
  for (const id of [0, 1, 2, 3]) drive(game, id);
  assert.equal(game.freeSlots(), 0);
  assert.equal(game.dispatch(4).reason, 'blocked');
  assert.equal(game.dispatch(4, { airlift: true }).slot, VIP_SLOT);
  assert.equal(game.vip, 4);
  assert.equal(game.dispatch(5, { airlift: true }).reason, 'vip');
  const copy = new Game(game.level, JSON.parse(JSON.stringify(game.snapshot())));
  assert.equal(copy.vip, 4);
  game.settleTransit();
  game.boardAll();
  assert.equal(game.status[4], STATUS.GONE);
  assert.equal(game.vip, -1);
  assert.equal(game.freeSlots(), 0);
});

test('a bus on the belt leaves once any one column is clear', () => {
  const cars = [car(0), car(1), car(2, { belt: true, blockers: [0] })];
  const level = { ...makeLevel(cars, people([0, SEATS], [1, SEATS], [2, SEATS])), belt: { columns: [[0], [1]] } };
  const game = new Game(level);
  assert.equal(drive(game, 2).reason, 'blocked');
  drive(game, 1);
  assert.ok(drive(game, 2).ok);
});

test('a bus on the turning table leaves once any one way out is clear, a belt of two only by its own', () => {
  const riders = [car(0, { carousel: true }), car(1), car(2)];
  const game = new Game({ ...makeLevel(riders, people([0, SEATS], [1, SEATS], [2, SEATS])), lot: { kind: 'carousel', columns: [[1, 2], [2]] } });
  assert.equal(drive(game, 0).reason, 'blocked');
  assert.ok(drive(game, 1).ok);
  assert.equal(drive(game, 0).reason, 'blocked');
  assert.ok(drive(game, 2).ok && drive(game, 0).ok && game.isWon());
  const belts = [{ columns: [[2]] }, { columns: [[3]] }];
  const pair = new Game({ ...makeLevel([car(0, { belt: true, line: 0 }), car(1, { belt: true, line: 1 }), car(2), car(3)], people([0, SEATS], [1, SEATS], [2, SEATS], [3, SEATS])), lot: { kind: 'belts', belts } });
  assert.ok(drive(pair, 3).ok);
  assert.equal(drive(pair, 0).reason, 'blocked');
  assert.ok(drive(pair, 1).ok && drive(pair, 2).ok && drive(pair, 0).ok && pair.isWon());
});

test('a bus that faces the flower bed needs one way out, and never waits for itself', () => {
  const ways = [[0, 1], [2], [1, 2], [1, 2]];
  const game = new Game({ ...makeLevel([car(0, { round: true }), car(1), car(2), car(3, { round: true, blockers: [0] })], people([0, SEATS], [1, SEATS], [2, SEATS], [3, SEATS])), lot: { kind: 'outline', round: { ways } } });
  assert.equal(drive(game, 0).reason, 'blocked');
  assert.ok(drive(game, 1).ok);
  assert.deepEqual(game.waysRound(0), [0]);
  assert.equal(drive(game, 3).reason, 'blocked');
  assert.ok(drive(game, 0).ok && drive(game, 3).ok && drive(game, 2).ok && game.isWon());
});

test('a bus behind the long line waits until the line is short enough', () => {
  const step = CAR_TYPES.s.length + 3;
  const cars = [car(0, { train: true, place: 0 }), car(1, { train: true, place: 1, blockers: [0] }), car(2, { behind: step })];
  const game = new Game({ ...makeLevel(cars, people([0, SEATS], [1, SEATS], [2, SEATS])), lot: { kind: 'train', gap: 3 } });
  assert.equal(drive(game, 2).reason, 'blocked');
  assert.equal(drive(game, 1).reason, 'blocked');
  assert.ok(drive(game, 0).ok && drive(game, 2).ok && drive(game, 1).ok && game.isWon());
});

test('an empty platform brings up the next load, also on a board that was saved in between', () => {
  const cars = [car(0, { layer: 0 }), car(1, { layer: 1 }), car(2, { layer: 1 }), car(3, { layer: 2 }), car(4)];
  const level = { ...makeLevel(cars, people([0, SEATS], [1, SEATS], [2, SEATS], [3, SEATS], [4, SEATS])), lot: { kind: 'lift', layers: 3 } };
  let game = new Game(level);
  assert.deepEqual(game.status, [STATUS.LOT, STATUS.HIDDEN, STATUS.HIDDEN, STATUS.HIDDEN, STATUS.LOT]);
  assert.ok(!drive(game, 1).ok && drive(game, 0).ok);
  assert.deepEqual(game.status.slice(1), [STATUS.LOT, STATUS.LOT, STATUS.HIDDEN, STATUS.LOT]);
  assert.ok(drive(game, 2).ok);
  game = new Game(level, game.snapshot());
  assert.equal(game.status[3], STATUS.HIDDEN);
  assert.ok(drive(game, 1).ok);
  assert.equal(game.status[3], STATUS.LOT);
  assert.ok(drive(game, 3).ok && drive(game, 4).ok && game.isWon());
});

test('a board saved with the bigger ring keeps every passenger in order', () => {
  const OLD = 30 * LANES;
  const queue = Array.from({ length: 200 }, (_, i) => (i * 7) % 5);
  const ring = Array.from({ length: OLD }, (_, i) => 10 + (i % 3));
  ring[5] = -1;
  const state = { ring, exitRow: 4, head: 40, leftEnd: 60, queue, masked: true, slots: [-1, -1, -1, -1], parked: [], status: [1], colors: [0], filled: [0], revealed: [true] };
  const { level, state: adopted } = adoptOldBoard({ cars: [car(0)], garages: [], queue, masks: [[0, 8], [44, 52]] }, state);
  const game = new Game(level, adopted);
  assert.equal(game.waiting(), OLD - 1 + 160);
  assert.equal(game.ring.length, RING_ROWS * LANES);
  const kept = OLD - 1 - RING_ROWS * LANES;
  assert.deepEqual(game.queue.slice(kept), queue.slice(40));
  assert.equal(game.leftEnd, kept + 20);
  assert.ok(!game.isMasked(0) && game.isMasked(kept + 4) && !game.isMasked(kept + 12));
  assert.equal(game.vip, -1);
});

test('a saved board counts as untouched only until the first bus, passenger or booster', () => {
  const level = makeLevel([car(0), car(1), car(2, { garage: 0 }), car(3, { garage: 0 })], people([0, SEATS], [1, SEATS], [2, SEATS], [3, SEATS]), [{ cars: [2, 3] }]);
  const board = (change) => {
    const game = new Game(level);
    change?.(game);
    return game.snapshot();
  };
  assert.ok(isUntouched(level, board()));
  assert.ok(isUntouched(level, board((game) => game.fillRing())));
  assert.ok(!isUntouched(level, board((game) => game.dispatch(0))));
  assert.ok(!isUntouched(level, board((game) => drive(game, 0))));
  assert.ok(!isUntouched(level, board((game) => game.addSlot())));
  assert.ok(!isUntouched(level, board((game) => game.colors.reverse())));
  assert.ok(!isUntouched(level, board(), 1));
});

test('mystery color is revealed once unblocked', () => {
  const game = new Game(makeLevel([car(0), car(1, { mystery: true, blockers: [0] })], people([0, SEATS], [1, SEATS])));
  assert.equal(game.revealed[1], false);
  drive(game, 0);
  assert.equal(game.revealed[1], true);
});

test('garage releases its cars one at a time', () => {
  const cars = [car(0, { garage: 0 }), car(1, { garage: 0 })];
  const game = new Game(makeLevel(cars, people([0, SEATS], [1, SEATS]), [{ cars: [0, 1] }]));
  assert.equal(drive(game, 1).reason, 'unavailable');
  assert.equal(game.garageRemaining(0), 1);
  assert.equal(drive(game, 0).emerged, 1);
  assert.ok(drive(game, 1).ok);
});

test('locked car needs the key car to leave, the VIP pick ignores locks and blockers', () => {
  const level = makeLevel([car(0, { keyFor: 1 }), car(1, { lockedBy: 0, blockers: [0] })], people([0, SEATS], [1, SEATS]));
  assert.equal(new Game(level).dispatch(1).reason, 'locked');
  assert.ok(new Game(level).dispatch(1, { airlift: true }).ok);
  const game = new Game(level);
  drive(game, 0);
  assert.ok(drive(game, 1).ok);
});

test('ice melts by one with every vehicle that leaves', () => {
  const game = new Game(makeLevel([car(0), car(1), car(2, { ice: 2 })], people([0, SEATS], [1, SEATS], [2, SEATS])));
  assert.equal(drive(game, 2).reason, 'frozen');
  drive(game, 0);
  assert.equal(game.iceLeft(2), 1);
  drive(game, 1);
  assert.ok(drive(game, 2).ok);
  assert.ok(game.isWon());
});

test('linked cars leave together and need two free slots', () => {
  const cars = [car(1), car(1), car(1), car(0, { linkedTo: 4 }), car(2, { linkedTo: 3 })];
  const game = new Game(makeLevel(cars, people([0, SEATS * 10], [2, SEATS], [1, SEATS * 3])));
  for (const id of [0, 1, 2]) drive(game, id);
  assert.equal(game.freeSlots(), 1);
  assert.equal(drive(game, 3).reason, 'pair');
  assert.ok(game.isStuck());
  game.addSlot();
  assert.ok(!game.isStuck());
  assert.equal(drive(game, 4).follower.id, 3);
  assert.equal(game.status[3], STATUS.GONE);
});

test('a linked car waits for its blocked partner, and the VIP pick breaks the link', () => {
  const cars = [car(0), car(1, { linkedTo: 2 }), car(2, { linkedTo: 1, blockers: [0] })];
  const level = makeLevel(cars, people([0, SEATS], [1, SEATS], [2, SEATS]));
  assert.equal(new Game(level).dispatch(1).reason, 'linked');
  const game = new Game(level);
  assert.equal(drive(game, 2, { airlift: true }).follower, null);
  assert.ok(drive(game, 1).ok);
  assert.equal(game.status[0], STATUS.LOT);
});

test('nobody enters from the right before the left road is empty', () => {
  const crowd = RING_ROWS * LANES;
  const queue = people([0, crowd], [1, SEATS], [2, SEATS * 2]);
  const game = new Game({ ...makeLevel([], queue), leftCount: crowd + SEATS });
  let right = false;
  for (let turn = 0; turn < 200; turn++) {
    const before = game.head;
    const { entered, left } = game.turnRing();
    if (entered.length) {
      assert.equal(left, before < crowd + SEATS);
      right ||= !left;
      const row = (Math.floor(entered[0] / LANES) - game.exitRow + RING_ROWS) % RING_ROWS;
      assert.equal(row, left ? LEFT_ENTRY_ROW : ENTRY_ROW);
    }
    if (turn > 60) game.ring[game.exitRow * LANES + (turn % LANES)] = -1;
  }
  assert.ok(right);
});

test('sorting keeps the left road first and shows hidden passengers', () => {
  const crowd = RING_ROWS * LANES;
  const queue = people([1, crowd], [0, SEATS], [1, SEATS * 2]);
  const game = new Game({ ...makeLevel([car(0)], queue), leftCount: crowd + 8, masks: [[crowd, crowd + SEATS]] });
  assert.ok(game.isMasked(crowd) && !game.isMasked(crowd + SEATS));
  drive(game, 0);
  assert.equal(game.leftEnd - game.head, 8);
  game.sortPassengers();
  assert.equal(game.leftEnd - game.head, 8);
  assert.ok(!game.isMasked(crowd));
});

function assertConsistent(game, label) {
  const balance = {};
  game.status.forEach((_, id) => (balance[game.colors[id]] = (balance[game.colors[id]] ?? 0) + game.seatsLeft(id)));
  [...game.queue.slice(game.head), ...game.ring.filter((c) => c >= 0)].forEach((c) => balance[c]--);
  assert.ok(Object.values(balance).every((n) => n === 0), `${label}: passengers do not match seats`);
  const inSlots = [game.vip, ...game.slots].filter((id) => id >= 0).sort((a, b) => a - b);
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
      } else if (roll < 0.05 && game.vip < 0) {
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
