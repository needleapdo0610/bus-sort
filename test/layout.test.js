import assert from 'node:assert/strict';
import test from 'node:test';
import { LANES, RING_ROWS } from '../src/engine.js';
import { generateLevel, lotBounds } from '../src/generator.js';
import { GROUND } from '../src/gl.js';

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
