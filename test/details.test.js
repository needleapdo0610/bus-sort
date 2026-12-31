import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { STATUS } from '../src/engine.js';
import { SoftStage, makeRoomIn } from '../src/soft.js';
import { openPage } from './page.js';

const run = (page, ms) => { for (const until = page.now + ms; page.now < until;) page.tick(); };
const board = (page) => page.$('dialog-actions').children;
const press = (page, label) => {
  const button = board(page).find(({ textContent }) => textContent === label);
  assert.ok(button, `no button ${label} among ${board(page).map(({ textContent }) => textContent)}`);
  button.click();
  return button;
};

// Clears the car park as fast as the rules allow; whoever is stuck gets the passengers sorted.
function win(page) {
  const { game: at, renderer, view, beltTime } = page.game;
  const game = at();
  let wait = 0;
  for (let i = 0; i < 30000 && at() === game; i++) {
    if (page.now > wait) {
      const useful = (id) => game.ring.filter((color) => color === game.colors[id]).length;
      const still = !game.status.includes(STATUS.TRANSIT) && !game.canBoard() && !game.canEnter();
      const [id] = game.departures().sort((a, b) => useful(b) - useful(a));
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
  assert.notEqual(at(), game, 'the level was not won');
}

test('another theme or screen size on the way to the next stop does not cut the way short', async () => {
  const changes = [
    [(page) => page.$('home-theme').click(), 350], [(page) => page.$('home-theme').click(), 1200],
    [(page) => page.resize(430, 932), 500], [(page) => page.resize(1280, 720), 900], [(page) => page.resize(360, 640), 1400],
  ];
  for (const [i, [change, when]] of changes.entries()) {
    const page = await openPage([3, 6, 4, 8, 11][i]);
    const { world, renderer } = page.game;
    win(page);
    run(page, when);
    const before = world.ride.t;
    const share = () => (world.camera.x - renderer.width / 2) / world.way;
    const from = share();
    change(page);
    assert.equal(world.ride?.t, before, 'the ride was dropped');
    assert.ok(Math.abs(share() - from) < 0.03, `the camera jumped by ${(share() - from).toFixed(2)} of the way`);
    assert.equal(world.ride.lot.u, renderer.u, 'the stop behind kept its old size');
    let last = share();
    for (let k = 0; k < 400 && world.ride; k++) {
      page.tick();
      assert.ok(share() >= last - 1e-6 && share() - last < 0.08, 'the camera has to go on evenly');
      last = share();
    }
    assert.ok(!world.ride && world.open);
  }
});

test('a trip between two places survives another screen size as well', async () => {
  const page = await openPage(6);
  const { world, renderer } = page.game;
  run(page, 500);
  world.go('home');
  run(page, 400);
  const there = (renderer.width / 2 - world.camera.x) / world.long;
  page.resize(430, 932);
  assert.ok(world.trip);
  assert.ok(Math.abs((renderer.width / 2 - world.camera.x) / world.long - there) < 0.03);
  run(page, 1500);
  assert.ok(!world.trip);
  assert.deepEqual(world.camera, world.spot('home'));
});

test('beside the title nothing shows of the streets of the stop next to it', async () => {
  for (const size of [{}, { width: 360, height: 640 }]) {
    const page = await openPage(12, size);
    const { world, renderer } = page.game;
    world.put('home');
    const parts = [];
    const { drawSheet } = renderer.stage;
    renderer.stage.drawSheet = function (key, x, y, width, height, alpha = 1, from = 0, to = 1) {
      parts.push({ left: x + width * from, right: x + width * to, alpha });
      return drawSheet.call(this, key, x, y, width, height, alpha, from, to);
    };
    page.tick();
    assert.ok(parts.every(({ left, right, alpha }) => left >= -0.01 || right <= -renderer.width || !alpha), JSON.stringify(parts));
    parts.length = 0;
    world.go('station');
    run(page, 2000);
    assert.ok(parts.some(({ left, alpha }) => left < -1 && alpha === 1), 'on the way there the streets run on');
  }
});

test('people on the title move from the first picture on', async () => {
  const page = await openPage(3);
  const { world } = page.game;
  world.put('home');
  assert.ok(world.busy);
});

test('a level that is not laid out yet says so, and can be called off', async () => {
  const page = await openPage(9, { worker: 2500 });
  const { game, world, renderer } = page.game;
  run(page, 300);
  page.$('menu').click();
  press(page, '再玩上一關');
  const seen = [];
  const { sign } = world;
  world.sign = function (...all) {
    if (all[1]) seen.push(all.join(' '));
    return sign.apply(this, all);
  };
  run(page, 1500);
  assert.ok(world.camera.y > renderer.height * 1.4);
  assert.ok(seen.includes('8 準備中'), 'nothing told that the level is on its way');
  run(page, 3000);
  assert.equal(game().level.number, 8);
  assert.ok(world.open && !world.notice);

  // Asking for the same level again in front of the sign does not hold it up.
  page.$('menu').click();
  press(page, '再玩上一關');
  run(page, 1200);
  assert.equal(world.notice?.number, 7);
  page.$('menu').click();
  run(page, 200);
  press(page, '再玩上一關');
  run(page, 2500);
  assert.equal(game().level.number, 7, 'stuck in front of the sign');
  assert.ok(world.open && !world.notice);

  // The board with a level picked from the list stays open until it is there.
  page.$('choose').click();
  run(page, 900);
  const pick = (number) => page.$('level-grid').children.find((tile) => tile.children[0].textContent === number).onclick();
  pick(15);
  const button = press(page, '開始挑戰');
  assert.equal(button.textContent, '準備中…');
  run(page, 400);
  page.$('dialog-close').click();
  run(page, 4000);
  assert.equal(game().level.number, 7, 'closing the board has to call it off');
  assert.equal(world.at, 'field');
  pick(15);
  press(page, '開始挑戰');
  run(page, 1500);
  assert.equal(game().level.number, 15, 'laid out in the meantime, it opens at once');

  pick(17);
  const start = press(page, '開始挑戰');
  run(page, 1000);
  start.onclick();
  assert.equal(game().level.number, 15);
  run(page, 3500);
  assert.equal(game().level.number, 17);
  assert.ok(world.open);
});

test('a finger on a tunnel does not hurry the ring, one on empty ground does', async () => {
  const turned = async (spot) => {
    const page = await openPage(8);
    const { game, renderer, view } = page.game;
    run(page, 1000);
    const { x, y } = spot(renderer, game().level.belt);
    page.press(x * view().zoom, y * view().zoom);
    let rows = 0;
    let row = game().exitRow;
    for (let i = 0; i < 180; i++) {
      page.tick();
      if (game().exitRow !== row) rows += 1;
      row = game().exitRow;
    }
    return rows;
  };
  const usual = await turned((renderer) => ({ x: renderer.slotCenter(1, 4).x, y: renderer.slotLine.y }));
  for (const side of [-1, 1]) for (const out of [2, 9]) assert.ok(Math.abs((await turned((renderer, belt) => renderer.lotPose({ x: side * (belt.reach + out), y: belt.y - 3, angle: 0 }))) - usual) <= 1);
  assert.ok((await turned((renderer) => ({ x: renderer.width * 0.5, y: renderer.lane + 6 }))) > usual * 1.7);
});

test('the shadow of a bus on the road lies along it', async () => {
  const page = await openPage(5);
  const { world, renderer } = page.game;
  const cast = [];
  const { shadow } = renderer;
  renderer.shadow = function (x, y, wide, long, heading, strength) {
    if (strength === 0.6 || heading === Math.PI / 2) cast.push(long / wide);
    return shadow.call(this, x, y, wide, long, heading, strength);
  };
  world.put('home');
  page.tick();
  assert.equal(cast.length, 1);
  world.go('field');
  run(page, 900);
  assert.ok(cast.length > 20);
  assert.ok(cast.every((share) => share > 1), `the longest way across is ${Math.min(...cast)}`);
});

test('without WebGL a full store of pictures only lets go of the oldest few', () => {
  const pictures = new Map(Array.from({ length: 1500 }, (_, i) => [i, i]));
  makeRoomIn(pictures, 1500);
  assert.equal(pictures.size, 1470);
  assert.ok(!pictures.has(0) && pictures.has(1499));
  makeRoomIn(pictures, 1500);
  assert.equal(pictures.size, 1470);
  const stage = new SoftStage({ getContext: () => ({}) }, {});
  assert.notEqual(stage.stamps, stage.crowd);
});

test('a tip leaves the numbers under the parked buses alone, however many lines it has', () => {
  const [rule] = readFileSync(new URL('../style.css', import.meta.url), 'utf8').match(/#tip \{[^}]*\}/);
  const [, top, lift] = rule.match(/top: calc\(var\(--u\) \* (\d+)\); transform: translate\(-50%, max\(-50%, calc\(var\(--u\) \* -(\d+)\)\)\)/).map(Number);
  // The tags are 32 units high and hang 53 below the middle of the bays; see `drawStation`.
  assert.ok(top - lift >= 438 + 53 + 32 / 2);
  // Said while every bay is taken, so it has to fit on one line of the smallest phones: 300 pixels, 13 a character.
  const [, words] = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8').match(/showTip\('(卡住了[^']*)'\)/);
  assert.ok(words.length * 13 + 2 * 18 * 0.62 <= 300, words);
});
