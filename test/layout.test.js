import assert from 'node:assert/strict';
import test from 'node:test';
import { generateLevel, lotBounds } from '../src/generator.js';

globalThis.window ??= { devicePixelRatio: 1 };
const { Renderer } = await import('../src/render.js');

function arrange(size, level) {
  const renderer = new Renderer({ getContext: () => ({}) });
  renderer.paintLayer = () => ({});
  renderer.layout(size, level);
  return renderer;
}

const wide = { width: 1067, height: 600, top: 68, bottom: 496, zoom: 1.2, split: 600 };

test('a wide screen keeps the buses left and the road right, and every bus drives out through the gate', () => {
  for (const number of [1, 12, 25, 60, 100]) {
    const level = generateLevel(number);
    const view = arrange(wide, level);
    const { minX, maxX, minY, maxY } = lotBounds(level);
    assert.ok(view.originX + minX * view.scale > 0 && view.originX + maxX * view.scale < wide.split, `level ${number} is wider than the car park`);
    assert.ok(view.originY + minY * view.scale > 0 && view.originY + maxY * view.scale < wide.height, `level ${number} is taller than the car park`);
    assert.ok(view.slotCenter(0, 10).x > wide.split && view.slotCenter(9, 10).x < wide.width);
    assert.ok(view.yardBottom < wide.bottom);
    for (const car of level.cars) {
      const route = view.driveRoute(view.lotPose(car), 0, 4);
      const inside = route.filter(({ x }) => x < wide.split);
      assert.equal(inside.at(-1).y, view.lane, `level ${number}: a bus leaves the car park away from the gate`);
      assert.ok(inside.every(({ x, y }) => x > 0 && y > 0 && y < wide.height), `level ${number}: a bus drives off the screen`);
    }
  }
});

test('buses are drawn much bigger on a computer than the phone layout would draw them there', () => {
  const level = generateLevel(25);
  const tall = arrange({ width: 1280, height: 720, top: 68, bottom: 616 }, level);
  const view = arrange(wide, level);
  assert.ok(view.scale * view.zoom > tall.scale * 1.8, `${view.scale * view.zoom} against ${tall.scale}`);
});
