import assert from 'node:assert/strict';
import test from 'node:test';
import { Game, LANES, RING_ROWS, STATUS } from '../src/engine.js';
import { generateLevel, lotBounds } from '../src/generator.js';
import { GROUND } from '../src/gl.js';
import { LotMotion } from '../src/lotmotion.js';
import { wayRound } from '../src/lots.js';

globalThis.window ??= { devicePixelRatio: 1 };
const { Renderer, unitFor } = await import('../src/render.js');

function arrange(size, level) {
  const renderer = new Renderer({});
  renderer.paint = () => {};
  const bottom = size.height - 142 * unitFor(size.width, size.height, size.split ?? 0);
  renderer.layout({ bottom, ...size }, level);
  return renderer;
}

// One of every kind of car park, small and full.
const LEVELS = [1, 6, 8, 12, 16, 19, 25, 29, 27, 30, 32, 34, 41, 47, 49, 60, 100];
const PHONES = [[390, 844], [360, 640], [375, 667], [320, 568], [430, 932], [412, 915], [360, 800], [500, 992]];
const WIDE = [[1440, 900, 780], [1024, 768, 553], [1920, 1080, 1056], [844, 390, 532], [1280, 720, 704]];

test('on every phone the vehicles stay between the road and the buttons, and drive on screen', () => {
  for (const [width, height] of PHONES) {
    for (const number of LEVELS) {
      const level = generateLevel(number);
      const view = arrange({ width, height }, level);
      const { minX, maxX, minY, maxY } = lotBounds(level);
      const label = `level ${number} on ${width}x${height}`;
      assert.ok(view.originX + minX * view.scale >= 0 && view.originX + maxX * view.scale <= width, `${label}: too wide`);
      assert.ok(view.originY + minY * view.scale * GROUND > view.yardBottom && view.originY + maxY * view.scale * GROUND < height - 142 * view.u + 4, `${label}: too tall`);
      for (const car of level.cars) {
        for (const { x, y } of view.driveRoute(view.lotPose(car), 0, 4)) assert.ok(x > 0 && x < width && y > 0 && y < height, `${label}: drives off the screen`);
      }
    }
  }
});

test('a wide screen keeps the buses left and the road right, and every bus drives out through the gate', () => {
  for (const [width, height, split] of WIDE) {
    for (const number of LEVELS) {
      const level = generateLevel(number);
      const view = arrange({ width, height, split, bottom: height }, level);
      const { minX, maxX, minY, maxY } = lotBounds(level);
      const label = `level ${number} on ${width}x${height}`;
      assert.ok(view.originX + minX * view.scale > 0 && view.originX + maxX * view.scale < split, `${label}: wider than the car park`);
      assert.ok(view.originY + minY * view.scale * GROUND > 0 && view.originY + maxY * view.scale * GROUND < height, `${label}: taller than the car park`);
      assert.ok(view.slotCenter(-1, 10).x > split && view.slotCenter(9, 10).x < width);
      assert.ok(view.yardBottom < height);
      for (const car of level.cars) {
        const route = view.driveRoute(view.lotPose(car), 0, 4);
        const inside = route.filter(({ x }) => x < split);
        assert.equal(inside.at(-1).y, view.lane, `${label}: a bus leaves the car park away from the gate`);
        assert.ok(inside.every(({ x, y }) => x > 0 && y > 0 && y < height), `${label}: a bus drives off the screen`);
      }
    }
  }
});

test('the ring turns without a jump and queues reach past the top of the screen', () => {
  const view = arrange({ width: 390, height: 844 }, generateLevel(30));
  const a = view.ringSpot(RING_ROWS, 0);
  const b = view.ringSpot(0, 0);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
  for (const side of ['left', 'right']) {
    let row = 0;
    let last = view.roadSpot(side, 0, 0);
    while (last && last.y > -20) last = view.roadSpot(side, ++row, LANES - 1);
    assert.ok(last, `${side} queue ends on the screen after ${row} rows`);
  }
});

test('a bus keeps to its place on the belt and is only reachable outside the tunnels', () => {
  const level = generateLevel(30);
  const view = arrange({ width: 390, height: 844 }, level);
  const rider = level.cars.find((car) => car.belt);
  let seen = 0;
  for (let time = 0; time < 20000; time += 100) {
    const { x, inside } = view.beltPlace(rider, time);
    if (!inside) seen++;
    assert.equal(inside, Math.abs(x) > level.belt.reach - 2.64);
  }
  assert.ok(seen > 50 && seen < 200);
});

test('the way round the flower bed goes round to the left and never over the flowers', () => {
  const { middle } = generateLevel(16).lot.round;
  const starts = [[-9, -25, 90], [4, -25, 90], [9, 25, 270], [-25, 9, 0], [25, -9, 180], [25, 4, 180]];
  for (const [x, y, angle] of starts) {
    for (const out of [0, 1, 2, 3]) {
      const way = wayRound({ x, y, angle }, [out]);
      assert.equal(way.angle, out * 90);
      assert.ok(way.points.every(([a, b]) => Math.abs(Math.hypot(a, b) - middle) < 0.01));
      const heading = (angle * Math.PI) / 180;
      const [a, b] = way.points[0];
      assert.ok(Math.abs((a - x) * Math.sin(heading) - (b - y) * Math.cos(heading)) < 0.01, 'the road is straight ahead');
      const last = way.points.at(-1);
      assert.ok(Math.abs(last[0] + Math.sin((out * Math.PI) / 2) * middle) < 0.01 && Math.abs(last[1] - Math.cos((out * Math.PI) / 2) * middle) < 0.01);
    }
    assert.equal(wayRound({ x, y, angle }, [0, 1, 2, 3]).points.length, Math.min(...[0, 1, 2, 3].map((out) => wayRound({ x, y, angle }, [out]).points.length)));
  }
});

test('buses that rolled forward in their lanes still answer at their new places after a resize or a new theme', () => {
  const level = generateLevel(22);
  const game = new Game(level);
  const size = { width: 390, height: 844 };
  const view = arrange(size, level);
  view.motion = new LotMotion(game, view);
  for (let i = 0; i < 2; i++) {
    game.dispatch(level.cars.findIndex((car, id) => car.lane === 2 && game.status[id] === STATUS.LOT));
    for (let time = 0; time < 3000; time += 16) view.motion.update(16);
  }
  const rolled = level.cars.flatMap((car, id) => (game.status[id] === STATUS.LOT ? [id] : []));
  assert.ok(rolled.some((id) => Math.abs(view.motion.placeOf(id).y - level.cars[id].y) > 5), 'nobody rolled forward');
  // The same size again is what a change of theme does.
  for (const next of [size, { width: 844, height: 390, split: 532 }, { width: 360, height: 640 }, size]) {
    view.layout({ bottom: next.split ? next.height : next.height - 142 * unitFor(next.width, next.height, 0), ...next }, level);
    for (const id of rolled) {
      const { x, y } = view.motion.placeOf(id);
      assert.equal(view.carAt(game, view.originX + x * view.scale, view.originY + y * view.scale * GROUND - 1.9 * view.scale, 0), id, `bus ${id} on ${next.width}x${next.height}`);
    }
  }
});
