import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, LANES } from '../src/engine.js';
import { generateLevel } from '../src/generator.js';
import { HIP, STAND, walkPoint } from '../src/gl.js';

globalThis.window ??= { devicePixelRatio: 1 };
const { Crowd, WALK_ROWS } = await import('../src/crowd.js');
const { Renderer } = await import('../src/render.js');

const FRAME = 1000 / 60;

function openCrowd(number = 30) {
  const level = generateLevel(number);
  const game = new Game(level);
  game.fillRing();
  const renderer = new Renderer({});
  renderer.paint = () => {};
  renderer.layout({ width: 390, height: 844, bottom: 750 }, level);
  const crowd = new Crowd(game, renderer);
  let phase = 0;
  const run = (seconds, rowsPerSecond) => {
    for (let t = 0; t < seconds * 1000; t += FRAME) {
      const turned = (rowsPerSecond * FRAME) / 1000;
      phase += turned;
      while (phase >= 1) {
        phase -= 1;
        const { head } = game;
        crowd.enter(game.turnRing().entered, head);
      }
      crowd.update(FRAME, phase, turned);
    }
  };
  return { game, renderer, crowd, run };
}

test('a foot on the ground stays where it is while the ring carries its owner on', () => {
  const { renderer } = openCrowd();
  for (let lane = 0; lane < LANES; lane++) {
    const stride = renderer.ringStride(lane, WALK_ROWS);
    assert.ok(stride < HIP, `lane ${lane} reaches ${stride}`);
    const spots = [0.01, 0.1, 0.2, 0.3, STAND - 0.01].map((step) => walkPoint([0, 3, 0], 2, step, stride)[0] * 1.32 * renderer.u + step * WALK_ROWS * renderer.ringStep(lane));
    assert.ok(Math.max(...spots) - Math.min(...spots) < 0.05, `lane ${lane} slides`);
  }
});

test('people on a turning ring walk, each at their own point of the step, and a queue that waits stands still', () => {
  const { crowd, run } = openCrowd();
  run(2, 4);
  const before = new Map([...crowd.queue.values()].map((person) => [person, person.step]));
  const onRing = [...crowd.ring.values()];
  assert.ok(onRing.length > 80 && onRing.every((person) => person.stride > 4));
  assert.ok(new Set(onRing.map((person) => Math.round(person.step * 10))).size > 6);
  run(0.5, 4);
  for (const [person, step] of before) assert.ok(person.stride < 0.01 && person.step === step);
  run(1, 0);
  assert.ok([...crowd.ring.values()].every((person) => person.stride < 0.01), 'nobody walks on the spot');
});

test('nobody falls behind their place on a ring that is hurried along', () => {
  const { crowd, run } = openCrowd();
  run(2, 4);
  run(6, 16);
  for (const person of crowd.ring.values()) assert.ok(Math.hypot(person.dx, person.dy) < 1);
});
