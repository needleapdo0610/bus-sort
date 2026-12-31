import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS } from '../src/engine.js';
import { FIRST_SEEN, kindOf } from '../src/schedule.js';
import { openPage } from './page.js';

// Plays the level that is open by its recorded solution and stops in the moment it is won.
function win(page, ms = 1000 / 30) {
  const { game: at, renderer, world, view, beltTime, wayIsClear } = page.game;
  const game = at();
  const left = game.level.solution.slice();
  let last = null;
  let wait = 0;
  for (let i = 0; i < 20000 && at() === game; i++) {
    const id = left[0];
    if (id !== undefined && game.status[id] !== STATUS.LOT) left.shift();
    else if (id !== undefined && page.now > wait && world.open && game.freeSlots() && !game.canBoard() && !game.status.includes(STATUS.TRANSIT) && wayIsClear(id)) {
      const { x, y } = renderer.carPose(id, beltTime());
      const { zoom } = view();
      page.tap((last = [x * zoom, (y - 1.9 * renderer.scale) * zoom])[0], last[1]);
      wait = page.now + 300;
    }
    page.tick(ms);
  }
  assert.equal(at().level.number, game.level.number + 1, `level ${game.level.number} was not won`);
  return last;
}

// Plays like somebody in a hurry: whatever helps most on the ring goes next, before the bus in front has gone. At the end
// several buses are driving off at once, which careful play never shows.
function rush(page) {
  const { game: at, renderer, view, beltTime } = page.game;
  const game = at();
  let wait = 0;
  for (let i = 0; i < 30000 && at() === game; i++) {
    const useful = (id) => game.ring.filter((color) => color === game.colors[id]).length;
    if (page.now > wait) {
      const [id] = game.departures().filter((one) => { const pose = renderer.carPose(one, beltTime()); return !pose.hidden && !(pose.depth > 0.35); }).sort((a, b) => useful(b) - useful(a));
      const still = !game.status.includes(STATUS.TRANSIT) && !game.canBoard() && !game.canEnter();
      if (id !== undefined && (game.freeSlots() > 1 || (game.freeSlots() === 1 && still))) {
        const { x, y } = renderer.carPose(id, beltTime());
        page.tap(x * view().zoom, (y - 1.9 * renderer.scale) * view().zoom);
        wait = page.now + 350;
      } else if (still && game.isStuck()) {
        page.$('sort').click();
        wait = page.now + 1000;
      }
    }
    page.tick(1000 / 30);
  }
  assert.equal(at().level.number, game.level.number + 1, `level ${game.level.number} was not won`);
}

// Rides on to the next stop and watches that the picture keeps moving.
function ride(page, each = () => {}) {
  const { world } = page.game;
  const from = page.now;
  while (world.ride && page.now - from < 6000) {
    const { t } = world.ride;
    page.tick();
    assert.ok(!world.ride || world.ride.t > t, 'the way to the next stop has come to a halt');
    each(page.now - from);
  }
  assert.ok(!world.ride, 'the camera never arrived');
}

// Where the next level has fewer vehicles, where one was found to freeze, every kind of car park, and well past the hundredth.
const LEVELS = [10, 17, 20, 26, 33, 36, 48, 50, 51, 63, 77, 101, 110, 123];
test('levels can be won one after the other, whatever kind of car park comes next', async () => {
  const seen = new Set();
  let together = 0;
  for (const first of LEVELS) {
    const page = await openPage(first);
    const { stage } = page.game.renderer;
    const { picture } = stage;
    let missing = 0;
    stage.picture = function (...all) {
      const entry = picture.apply(this, all);
      if (!entry.page && this.sparing === Infinity) missing += 1;
      return entry;
    };
    seen.add(kindOf(first)).add(kindOf(first + 1));
    rush(page);
    if (page.game.world.ride.old.leaving.length) together += 1;
    ride(page);
    for (let i = 0; i < 60; i++) page.tick();
    assert.equal(page.$('level').textContent, `第 ${first + 1} 關`);
    assert.equal(missing, 0, `small pictures ran out of room on level ${first}`);
    assert.ok(page.game.world.open);
  }
  assert.ok(together > 2, `only ${together} times was another bus still driving off`);
  for (const kind of Object.keys(FIRST_SEEN)) assert.ok(seen.has(kind), `${kind} was never part of it`);
});

test('quick taps on the way only mean faster; a calm one sends a bus off at once', async () => {
  for (const [first, gap] of [[5, 120], [5, 250], [8, 250], [12, 250], [16, 400], [21, 250]]) {
    const page = await openPage(first);
    const { game, world } = page.game;
    const [x, y] = win(page);
    const next = game();
    let at = page.now + gap / 2;
    let rest = 0;
    while (!rest || page.now - rest < 250) {
      if (!world.ride) rest ||= page.now;
      if (page.now >= at) {
        page.tap(x + Math.sin(at) * 25, y + Math.cos(at) * 25);
        at += gap;
      }
      page.tick();
    }
    assert.ok(next.status.every((status) => status !== STATUS.TRANSIT && status !== STATUS.PARKED), `tapping every ${gap} ms after level ${first} sent a bus off`);
    // Now somebody looks, and taps once.
    for (let i = 0; i < 45; i++) page.tick();
    const { renderer, view, beltTime, wayIsClear } = page.game;
    const id = next.departures().find((one) => wayIsClear(one));
    const pose = renderer.carPose(id, beltTime());
    page.tap(pose.x * view().zoom, (pose.y - 1.9 * renderer.scale) * view().zoom);
    assert.notEqual(next.status[id], STATUS.LOT, 'a calm tap did nothing');
  }
});

test('the letters of a win stay whole in the picture for more than half a second', async () => {
  for (const size of [{}, { width: 320, height: 568 }, { width: 1280, height: 720 }]) {
    const page = await openPage(9, size);
    const { world, renderer } = page.game;
    let whole = 0;
    const { title } = world;
    world.title = function (cx, y, wide, age, stay) {
      const half = renderer.width / 2 / this.camera.zoom;
      if (age > 400 && stay === 1 && Math.abs(cx - this.camera.x) + 1.38 * wide < half) whole += 1;
      return title.call(this, cx, y, wide, age, stay);
    };
    win(page);
    ride(page);
    assert.ok(whole > 30, `only ${whole} pictures at ${JSON.stringify(size)}`);
  }
});

test('the level before can be played once more from the pause board', async () => {
  const page = await openPage(6);
  const { game, world } = page.game;
  const press = (label) => {
    const button = page.$('dialog-actions').children.find(({ textContent }) => textContent === label);
    assert.ok(button, `no button ${label}`);
    button.click();
  };
  for (let i = 0; i < 60; i++) page.tick();
  page.$('menu').click();
  press('再玩上一關');
  for (let i = 0; i < 180; i++) {
    const before = game().level.number;
    page.tick();
    if (game().level.number !== before) assert.ok(world.camera.y > renderer(page).height * 1.4, 'the level changed in full view');
  }
  assert.equal(game().level.number, 5);
  assert.ok(world.open && !world.trip);
  assert.ok(page.$('levels').hidden);
});
const renderer = (page) => page.game.renderer;
