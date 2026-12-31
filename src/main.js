import { BASE_SLOTS, Game, MAX_SLOTS, STATUS, VIP_SLOT, adoptOldBoard, isUntouched } from './engine.js';
import { TIERS, generateLevel, levelSpec, tierOf } from './generator.js';
import { kindIn, kindOf, metAs, needsGentle } from './schedule.js';
import { LotMotion } from './lotmotion.js';
import { roadAhead, waysOut } from './lots.js';
import { CAR_TYPES, carBox, exitCorridor, freeDistance, garageBox, overlaps } from './geometry.js';
import { shuffleCarColors } from './bots.js';
import { createRng } from './rng.js';
import { carryIntoIcon, decodeProgress, mergeProgress, progressFromSafari, progressLink } from './backup.js';
import { createScreens, goalList, starText, starsFor } from './screens.js';
import { preventZoom } from './zoom.js';
import { Renderer, SLOT_HEADING, pointOn, smoothPath, unitFor } from './render.js';
import { Crowd, RUN, WALK_ROWS } from './crowd.js';
import { GROUND } from './gl.js';
import { World } from './world.js';
import { setSoundEnabled, sounds, unlockAudio } from './audio.js';

const SAVE_KEY = 'bus-sort-save-v1';
const BOARD_FORMAT = 5;
const OLD_BOARD_FORMAT = 4;
const TOP_SPEED = 3;
const COMBO_TIME = 5000;

// The pace of the game. Times are milliseconds; speeds are design units (a screen is 588 wide) per millisecond.
const ROW_TIME = 247;
// A finger held on empty ground turns the ring this many times as fast, and nothing takes it past the second number.
const HURRY = 2;
const TOP_HURRY = 4;
// How quickly the ring gets up to that speed and back.
const HURRY_EASE = 30;
const DRIVE_SPEED = 0.87;
const LAUNCH_TIME = 90;
const BRAKE_DISTANCE = 46;
const LIFT_TIME = 640;
const RUN_SPEED = 0.5;
// Somebody running to a bus takes a left and a right step in this time.
const RUN_ROUND = 400;
const FILE_GAP = 47;
const ROW_FILE_GAP = 88;
const FULL_PAUSE = 170;
const REVERSE_TIME = 190;
const TURN_TIME = 120;
const EXIT_PAUSE = 70;
const EXIT_ACCELERATION = 0.00067;
// From the last seat taken until a bus stands on the road, ready to go.
const LEAVE_TIME = FULL_PAUSE + REVERSE_TIME * 0.72 + TURN_TIME + EXIT_PAUSE;
const SMOKE_GAP = 11;

const FEATURE_TIPS = {
  link: { found: ({ cars }) => cars.some((car) => car.linkedTo !== undefined), text: '連結車：兩台會一起開走，需要 2 個空車格' },
  lock: { found: ({ cars }) => cars.some((car) => car.lockedBy !== undefined), text: '上鎖的車：先開走帶同色鑰匙的車才能解鎖' },
  masks: { found: (level) => level.masks?.length > 0, text: '神秘乘客：走進輪盤後才會露出顏色' },
  ice: { found: ({ cars }) => cars.some((car) => car.ice), text: '冰凍車：每開走一台車，數字減 1，歸零才能開' },
  garage: { found: ({ garages }) => garages.length > 0, text: '車庫：門口的車開走，就會再開出下一台' },
  mystery: { found: ({ cars }) => cars.some((car) => car.mystery), text: '神秘車：前方清空後才會露出顏色' },
  belt: { found: (level) => Boolean(level.belt), text: '輸送帶：等車轉到前面有空的地方，再點它' },
};

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('stage'));
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
const world = new World(renderer, { calm: () => calmMotion.matches });
renderer.onPaint = () => {
  ahead = null;
  world.resize();
  // On the way to the next stop, the one that is left behind stands there in its new size as well.
  if (world.ride && behind) {
    world.ride.lot = renderer.prepareLot(behind.game.level);
    behind.motion.view = world.ride.lot;
  }
};
const previewLevel = Number(new URLSearchParams(location.search).get('level')) || 0;

const store = readSave();
let game = null;
let scene = null;
let lastFrame = 0;
let running = false;
// The next level, laid out and painted before it is needed.
let ahead = null;
// What is left of the level before, while its last bus leads the way to this one.
let behind = null;
let dialogOpen = false;

function readSave() {
  const fresh = { number: 1, sound: true, speed: 1, theme: 'light', boosters: 0, bestCombo: 0, stars: {}, seen: {} };
  try {
    return { ...fresh, ...JSON.parse(localStorage.getItem(SAVE_KEY)) };
  } catch {
    return fresh;
  }
}

function save() {
  if (game) {
    store.format = BOARD_FORMAT;
    store.level = game.level;
    store.state = game.snapshot();
  }
  writeStore();
}

function writeStore() {
  if (previewLevel) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(store));
  } catch {
    toast('無法儲存進度，手機空間可能不足');
  }
  carryIntoIcon(store);
}

const levelCache = new Map();
let worker = null;
// The level somebody is waiting for, and the ones the worker is laying out already.
let awaited = null;
const asked = new Set();
try {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => {
    if (data.level) levelCache.set(data.number, data.level);
    for (const key of asked) if (key.startsWith(`${data.number}|`)) asked.delete(key);
    if (awaited?.number === data.number) awaited.go();
  };
  worker.onerror = () => {
    worker = null;
    awaited?.go();
  };
} catch {
  worker = null;
}

const orderFor = (number) => ({ number, gentle: needsGentle(number, store.met) });
const isLaidOut = ({ number, gentle }) => levelCache.has(number) && Boolean(levelCache.get(number).gentle) === gentle;

// Has a level laid out beside the game, long before somebody asks for it if possible.
function layOut(order) {
  const key = `${order.number}|${order.gentle}`;
  if (!worker || isLaidOut(order) || asked.has(key)) return;
  asked.add(key);
  worker.postMessage(order);
}

function loadLevel(number) {
  const order = orderFor(number);
  const level = isLaidOut(order) ? levelCache.get(number) : generateLevel(number, levelSpec(number, order));
  levelCache.clear();
  layOut(orderFor(number + 1));
  return level;
}

// Laying out a level takes a moment, so it is done beside the picture, which goes on moving meanwhile.
// Whoever waits is told so; should the worker have given up, the level is laid out right here after a while.
const PATIENCE = 8000;
const isReady = (number) => !worker || isLaidOut(orderFor(number));
function whenReady(number, run, { card = false } = {}) {
  forgetWaiting();
  if (isReady(number)) return run();
  const late = setTimeout(() => {
    const order = orderFor(number);
    levelCache.set(number, generateLevel(number, levelSpec(number, order)));
    awaited?.go();
  }, PATIENCE);
  awaited = {
    number, late, card,
    go() {
      forgetWaiting();
      run();
    },
  };
  layOut(orderFor(number));
}

function forgetWaiting() {
  clearTimeout(awaited?.late);
  awaited = null;
}

const screens = createScreens({
  store,
  onPlay: () => screens.close(),
  onPickLevel: showLevelCard,
  onMove(place) {
    closeDialog();
    world.go(place);
    wake();
  },
});

function boardTouched() {
  return (game.slots.some((id) => id >= 0) || game.waiting() < game.level.queue.length || store.boosters > 0);
}

function showLevelCard(number) {
  const resumable = number === store.number && boardTouched();
  const best = store.stars[number] ?? 0;
  if (!resumable) layOut(orderFor(number));
  const start = { label: resumable ? '從頭挑戰' : '開始挑戰', primary: !resumable, needs: number, run: () => startLevel(number) };
  openDialog({
    title: `第 ${number} 關`,
    body: `${TIERS[tierOf(number)]}・${best ? `最佳紀錄 ${starText(best)}` : '還沒有星星'}${!resumable && boardTouched() ? `\n第 ${store.number} 關玩到一半的進度不會保留` : ''}`,
    goals: resumable ? store.boosters : undefined,
    showGoals: true,
    actions: [...(resumable ? [{ label: '繼續玩', primary: true, run: screens.close }] : []), start, { label: '返回' }],
  });
}

function startLevel(number, { restart = false } = {}) {
  if (restart) return playAgain();
  whenReady(number, () => enter(number));
}

function enter(number) {
  begin(new Game(loadLevel(number)));
  store.number = number;
  store.boosters = store.bestCombo = 0;
  screens.close();
  save();
}

// The level before this one once more. The camera goes down to the open ground and up again; meanwhile it takes its place.
function playLast() {
  const number = game.level.number - 1;
  const go = () => {
    // Already on the way there, or waiting for it: asking again changes nothing.
    if (awaited?.number === number && world.passing && world.at === 'field') return;
    world.go('field', { passing: true });
    // Only seen if the level takes longer than the way down.
    world.notice = { number, t: -250 };
    wake();
    let waiting = 2;
    const oneReady = () => {
      waiting -= 1;
      // Somebody who has gone elsewhere in the meantime stays there.
      if (!waiting && world.passing && world.at === 'field') enter(number);
    };
    world.whenThere = oneReady;
    whenReady(number, oneReady);
  };
  if (!boardTouched()) return go();
  openDialog({ title: '再玩上一關？', body: `第 ${game.level.number} 關玩到一半的進度不會保留`, actions: [{ label: `玩第 ${number} 關`, primary: true, run: go }, { label: '繼續玩' }] });
}

// The same level once more, on the spot: buses that had left roll back to their places, and the people run to theirs.
function playAgain() {
  // A later load has to leave the platform before the first one can come up again.
  if (scene.motion.layer > 0 && !scene.closing && !calmMotion.matches) {
    scene.closing = true;
    setPicking(false);
    wake();
    return;
  }
  const before = scene;
  // Where every bus outside the car park is at this moment: in its bay, on the way there, or already leaving with everyone aboard.
  const parked = new Map([...game.slots.entries(), [VIP_SLOT, game.vip]].filter(([, id]) => id >= 0).map(([slot, id]) => [id, renderer.slotPose(slot, game.slots.length)]));
  for (const { id, pose } of [...before.leaving, ...before.movers]) parked.set(id, { ...pose });
  const people = before.crowd.people.concat(before.walkers.map(({ x, y, heading, step, stride }) => ({ x, y, dx: 0, dy: 0, heading, step, stride, pop: 1 })));
  const gone = game.level.cars.map((_, id) => game.status[id] !== STATUS.LOT);
  const { level } = game;
  store.boosters = store.bestCombo = 0;
  begin(new Game(level), people);
  if (!calmMotion.matches) {
    scene.returning = 0;
    // What the platform brings up comes from below, not from outside.
    const lifted = before.motion.sunk === 1;
    scene.entering = (id, pose) => rollBack(id, pose, gone[id] && !(lifted && level.cars[id].layer !== undefined && !parked.has(id)), parked.get(id));
    scene.motion.startOver(before.motion);
  }
  // Belts and the round table go on turning.
  scene.beltTime = before.beltTime;
  scene.confetti = before.confetti;
  scene.puffs = before.puffs;
  save();
}

const RETURN_TIME = 520;
function rollBack(id, pose, gone, from) {
  const start = ((id * 37) % 11) * 16;
  const t = Math.min(1, Math.max(0, (scene.returning - start) / RETURN_TIME));
  if (t >= 1 || !gone) return;
  if (from) {
    // From its bay a bus is lifted back in an arc.
    const ease = easeInOut(t);
    Object.assign(pose, { x: from.x + (pose.x - from.x) * ease, y: from.y + (pose.y - from.y) * ease, z: (from.z ?? 0) + ((pose.z ?? 0) - (from.z ?? 0)) * ease + Math.sin(t * Math.PI) * 90 * renderer.u, heading: turnTo(from.heading, pose.heading, ease), scale: from.scale + (pose.scale - from.scale) * ease });
    return;
  }
  // The others come in from the edge that takes them past nobody: forwards from below and from the sides, backwards if they look down.
  const down = Math.sin(pose.heading) > 0.4;
  const across = Math.abs(Math.sin(pose.heading)) <= 0.4;
  const far = (1 - t) ** 2.4 * (across ? renderer.width : renderer.height) * (down ? -1 : 1);
  pose.x -= Math.cos(pose.heading) * far;
  pose.y -= Math.sin(pose.heading) * far * GROUND;
}

function resumeSavedBoard() {
  if (!store.level || !store.state || ![BOARD_FORMAT, OLD_BOARD_FORMAT].includes(store.format)) return false;
  try {
    if (store.format === OLD_BOARD_FORMAT) {
      // A level that was only opened starts over in its new form; one that was played on goes on as it was.
      if (isUntouched(store.level, store.state, store.boosters)) return false;
      const { level, state } = adoptOldBoard(store.level, store.state);
      begin(new Game(level, state));
    } else {
      // The same goes for one whose number has got another kind of car park since.
      if (isUntouched(store.level, store.state, store.boosters) && kindIn(store.level) !== kindOf(store.number)) return false;
      begin(new Game(store.level, store.state));
    }
  } catch {
    return false;
  }
  layOut(orderFor(store.number + 1));
  return true;
}

function makeScene(nextGame) {
  nextGame.settleTransit();
  if (nextGame.head === 0 && nextGame.ring.every((color) => color < 0)) nextGame.fillRing();
  return {
    game: nextGame, time: 0, beltTime: 0, ringPhase: 0, settled: false, nudges: new Map(), bumps: [], movers: [], leaving: [], walkers: [], boarding: new Map(),
    puffs: [], confetti: [], ripples: [], combo: 0, lastFull: -Infinity, picking: false, hintCar: -1, beltCalls: [], hurry: 1, hold: null, settles: new Map(), shoves: [],
  };
}

// `people` are the ones who stand there already and run to their new places.
function begin(nextGame, people) {
  scene = makeScene(nextGame);
  game = nextGame;
  behind = ahead = null;
  setPicking(false);
  closeDialog();
  renderer.motion = scene.motion = null;
  world.changeTo(game.level.number);
  layout();
  scene.crowd = new Crowd(game, renderer, people);
  renderer.motion = scene.motion = new LotMotion(game, renderer);
  updateHud();
  if (!people) replay($('title'), 'arrive');
  introduce();
  wake();
}

// Lays out and paints the next level in quiet moments, one small step at a time, so that neither this level nor the way to
// the next one ever has to wait for it. Somebody who never leaves a quiet moment gets it done after a while all the same.
const QUIET = 700;
const SETTLED = 1500;
const LONGEST_WAIT = 9000;
const STEP_GAP = 90;
function lookAhead(now = false) {
  const number = game.level.number + 1;
  if (ahead?.number === number || (!now && (world.ride || world.trip || scene.hold))) return;
  if (!game.isWon()) {
    const played = scene.time - (scene.arrived ?? 0);
    const calm = !scene.movers.length && !scene.walkers.length && !scene.leaving.length && scene.time - (scene.touched ?? 0) > QUIET;
    if (played < SETTLED * store.speed || (!calm && played < LONGEST_WAIT) || scene.time < (scene.nextStep ?? 0)) return;
  }
  scene.nextStep = scene.time + STEP_GAP * store.speed;
  const order = orderNext(number);
  let level = levelCache.get(number);
  // The worker is still busy with it, unless there is none or this level is over.
  if (!level || Boolean(level.gentle) !== order.gentle) {
    if (worker && !game.isWon() && !scene.askedAhead) {
      scene.askedAhead = true;
      layOut(order);
    }
    if (worker && !game.isWon()) return;
    level = generateLevel(number, levelSpec(number, order));
    levelCache.set(number, level);
  }
  if (ahead?.level !== level) ahead = { level, number: 0, steps: stepsTo(level) };
  ahead.steps.shift()();
  if (!ahead.steps.length) ahead.number = number;
}

function stepsTo(level) {
  const { number } = level;
  const first = (more) => ahead.steps.unshift(...more);
  // Drawn out of sight: whatever it needs in small pictures is there from then on.
  const rehearse = () => {
    const done = renderer.stage.sparingly(30000, () => {
      world.warm(number, game.level.number % 10 === 0);
      renderer.drawStation(ahead.scene, { lot: ahead.lot, x: renderer.width * 40 });
    });
    if (!done) first([rehearse]);
  };
  return [
    () => {
      const strips = [];
      ahead.lot = renderer.prepareLot(level, strips);
      first(strips);
    },
    () => {
      const next = makeScene(new Game(level));
      next.crowd = new Crowd(next.game, renderer);
      next.motion = new LotMotion(next.game, ahead.lot);
      next.crowd.update(0, 0, 0);
      next.crowd.update(4000, 0, 0);
      ahead.scene = next;
    },
    () => {
      const strips = [];
      world.prepareStreet(number, strips);
      first(strips);
    },
    rehearse,
  ];
}

// As it will be once the present level has been won.
const orderNext = (number) => ({ number, gentle: needsGentle(number, { ...store.met, [metAs(kindIn(game.level))]: true }) });

function introduce() {
  const number = game.level.number;
  $('tip').hidden = true;
  if (game.waiting() < game.queue.length || game.slots.some((id) => id >= 0)) return;
  if (number === 1) {
    scene.hintCar = game.movableCars().find((id) => game.colors[id] === game.queue[0]) ?? game.movableCars()[0];
    showTip('點車開出去，乘客繞到出口就會上同色的車');
  } else if (number === 2) showTip(`車格只有 ${BASE_SLOTS} 個，先開輪盤上人最多的顏色`);
  else {
    const fresh = Object.keys(FEATURE_TIPS).find((name) => !store.seen[name] && FEATURE_TIPS[name].found(game.level));
    if (!fresh) return;
    store.seen[fresh] = true;
    showTip(FEATURE_TIPS[fresh].text);
  }
}

const TIP_TIME = 5000;
let tipTimer = 0;
function showTip(text) {
  $('tip').textContent = text;
  $('tip').hidden = false;
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => ($('tip').hidden = true), TIP_TIME);
}

const sideways = matchMedia('(orientation: landscape) and (max-height: 520px) and (pointer: coarse)');
const WIDE_ASPECT = 0.8;
const between = (low, value, high) => Math.min(high, Math.max(low, value));

// Phones keep one unit per pixel. Bigger windows enlarge everything together, and wide ones put the car park beside the road.
function measureScreen() {
  const width = innerWidth;
  const height = document.body.clientHeight;
  const wide = width >= 480 && width / height >= WIDE_ASPECT;
  const column = between(300, Math.min(width * 0.46, height * 0.8), 900);
  const zoom = wide ? 1 : Math.max(1, Math.min(width / 480, height / 800));
  const split = wide ? width - column : 0;
  const root = document.documentElement;
  root.classList.toggle('wide', wide);
  root.classList.toggle('roomy', wide || zoom > 1);
  root.style.setProperty('--zoom', zoom);
  root.style.setProperty('--u', `${unitFor(width / zoom, height / zoom, split / zoom) * zoom}px`);
  const enlarge = (name, designWidth, designHeight) =>
    root.style.setProperty(name, wide ? between(0.5, Math.min(width / designWidth, height / designHeight), 3) : zoom);
  enlarge('--levels-zoom', 780, 610);
  enlarge('--card-zoom', 480, 700);
  root.style.setProperty('--column', `${width - split}px`);
  root.style.setProperty('--split', `${split}px`);
  return { width: width / zoom, height: height / zoom, zoom, split: split / zoom };
}
const SETTLE_TIME = 420;
const SHOVE_TIME = 280;

// A parked bus swells a little as it lands and with every passenger who gets on.
function settle(id, amp) {
  if (calmMotion.matches) return;
  const now = scene.settles.get(id);
  if (now && now.age < 90 && now.amp >= amp) return;
  scene.settles.set(id, { age: 0, amp });
}

function fillScreen() {
  // iOS makes a home screen app's viewport shorter than the screen by the status bar and clips fixed or hidden overflow to it.
  document.documentElement.classList.toggle('full-screen', Boolean(navigator.standalone) && innerWidth === screen.width);
  document.documentElement.style.setProperty('--screen-height', `${screen.height}px`);
}

let view = null;
function layout() {
  fillScreen();
  view = measureScreen();
  if (!game || sideways.matches) return;
  renderer.layout({ ...view, bottom: $('tools').getBoundingClientRect().top / view.zoom }, game.level);
  document.documentElement.style.setProperty('--street', `${world.long * view.zoom}px`);
  wake();
}

function updateHud() {
  $('level').textContent = `第 ${game.level.number} 關`;
  showWaiting();
  $('slots-left').textContent = MAX_SLOTS - game.slots.length;
  $('add-slot').setAttribute('aria-disabled', game.slots.length >= MAX_SLOTS);
}

const showWaiting = () => ($('stage').dataset.waiting = game.waiting());

function replay(element, name) {
  element.classList.remove(name);
  void element.offsetWidth;
  element.classList.add(name);
}

let toastTimer = 0;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2000);
}

function applyTheme() {
  document.documentElement.dataset.theme = renderer.theme = store.theme;
  document.querySelector('meta[name="theme-color"]').content = store.theme === 'dark' ? '#46506a' : '#c9d3dd';
}

function openDialog({ title, body, actions, mood = '', showGoals = false, goals, toggles = [] }) {
  $('toggles').hidden = !toggles.length;
  $('toggles').replaceChildren(...toggles.map(toggleButton));
  $('goals').hidden = !showGoals;
  $('goals').replaceChildren(...goalList(goals));
  $('overlay').dataset.mood = mood;
  $('dialog-title').textContent = title;
  $('dialog-body').textContent = body;
  $('dialog-actions').replaceChildren(
    ...actions.map(({ label, run, primary, needs }) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.className = primary ? 'primary' : '';
      button.onclick = () => {
        // The board stays open until the level is there; closing it calls the whole thing off.
        if (needs && !isReady(needs)) {
          if (awaited?.card && awaited.number === needs) return undefined;
          button.textContent = '準備中…';
          return whenReady(needs, button.onclick, { card: true });
        }
        closeDialog();
        run?.();
      };
      return button;
    }),
  );
  if (awaited?.card) forgetWaiting();
  document.body.dataset.board = 'open';
  $('overlay').hidden = false;
  $('overlay').classList.remove('leaving');
  clearTimeout(leavingTimer);
  dialogOpen = true;
  // The camera looks down a little, and the board stands on the open ground there.
  world.leanTo = world.at === 'field' ? 0 : ($('dialog').offsetHeight * boardZoom() * 0.62) / view.zoom;
  world.touch();
  wake();
}

const boardZoom = () => Number(getComputedStyle($('dialog')).zoom) || 1;
let leavingTimer = 0;

function toggleButton({ label, icon, on, run }) {
  const button = document.createElement('button');
  const draw = () => {
    button.innerHTML = icon();
    button.classList.toggle('off', !on());
    button.setAttribute('aria-label', label());
  };
  button.onclick = () => {
    run();
    draw();
  };
  draw();
  return button;
}

function closeDialog() {
  if (!dialogOpen) return;
  dialogOpen = false;
  if (awaited?.card) forgetWaiting();
  delete document.body.dataset.board;
  world.leanTo = 0;
  $('overlay').classList.add('leaving');
  clearTimeout(leavingTimer);
  leavingTimer = setTimeout(() => ($('overlay').hidden = true), 220);
  wake();
}

// What stands in the way of a bus on the conveyor belt at the spot it has reached.
function obstaclesOf(place) {
  const corridor = exitCorridor(place);
  const cars = game.level.cars.flatMap((other, id) => (!other.belt && game.status[id] === STATUS.LOT && !other.carousel && overlaps(corridor, carBox(other)) ? [id] : []));
  return { cars, clear: !cars.length && !game.level.garages.some((garage) => overlaps(corridor, garageBox(garage))) };
}

// Whether a bus that is carried round, or waits for something that moves, can go at this very moment.
function wayIsClear(id, ago = 0) {
  const car = game.level.cars[id];
  const place = renderer.placeOf(id, scene.beltTime - ago);
  if (!isCarried(car)) return !scene.motion.isInTheWay(id, exitCorridor(car));
  return !(car.belt && renderer.beltPlace(car, scene.beltTime - ago).inside) && obstaclesOf(place).clear;
}

const isCarried = (car) => Boolean(car.belt || car.carousel);

function tapCar(id) {
  const car = game.level.cars[id];
  const airlift = scene.picking;
  if (!airlift && !game.isBlocked(id) && (scene.beltCalls.includes(id) || (game.hasFreeSlot() && !wayIsClear(id)))) return callFromBelt(id);
  sendCar(id, airlift);
}

// A bus on the belt that has no gap in front of it yet is remembered, and leaves by itself once the belt brings it to one.
// It takes a bay only at that moment. A second tap forgets it again.
function callFromBelt(id) {
  const waiting = scene.beltCalls.indexOf(id);
  if (waiting >= 0) scene.beltCalls.splice(waiting, 1);
  else {
    scene.beltCalls.push(id);
    if (!scene.toldBelt) toast(isCarried(game.level.cars[id]) ? '記住了，轉到空的地方會自己開走' : '記住了，路一空就會自己開走');
    scene.toldBelt = true;
  }
  sounds.board(waiting >= 0 ? 0 : 0.6);
  wake();
}

// A gap can pass between two pictures when they come slowly, so the time since the last one is looked at in small steps.
const LOOK_STEP = 12;

function answerBeltCalls(dt) {
  if (!scene.beltCalls.length) return;
  scene.beltCalls = scene.beltCalls.filter((id) => game.status[id] === STATUS.LOT && !game.isBlocked(id));
  // With every bay taken a bus simply rides on, and tries again on its next time round.
  const next = game.hasFreeSlot() ? scene.beltCalls.find((id) => {
    for (let ago = 0; ago < Math.max(1, dt); ago += LOOK_STEP) if (wayIsClear(id, ago)) return true;
    return false;
  }) : undefined;
  if (next !== undefined) sendCar(next, false, true);
}

// `byItself` is a bus that was called from the belt earlier: whatever the player is busy choosing now stays as it is.
function sendCar(id, airlift, byItself = false) {
  const from = renderer.carPose(id, scene.beltTime);
  const result = game.dispatch(id, { airlift });
  if (!result.ok) return refuse(id, result.reason);
  if (airlift) store.boosters += 1;
  scene.beltCalls = scene.beltCalls.filter((call) => call !== id);
  if (!byItself) setPicking(false);
  scene.hintCar = -1;
  scene.settled = false;
  $('tip').hidden = true;
  sendOff(id, result.slot, airlift, from);
  if (result.follower) sendOff(result.follower.id, result.follower.slot, false);
  (airlift ? sounds.tool : sounds.drive)();
  save();
  wake();
}

function sendOff(id, slot, airlift, from = renderer.carPose(id, scene.beltTime)) {
  scene.nudges.delete(id);
  scene.bumps = scene.bumps.filter((b) => b.id !== id);
  const mover = { id, type: game.level.cars[id].type, airlift, slot, from: { ...from, way: scene.motion.wayOut(id) }, slotCount: 0, travelled: 0, age: 0, smoked: 0, arrow: false, pose: { ...from } };
  planRoute(mover);
  scene.movers.push(mover);
}

const REFUSALS = {
  full: '車格滿了，先載完人或加車格',
  vip: 'VIP 車格有車了，等它載完',
  pair: '連結車要一起停，需要 2 個空車格',
  linked: '連在一起的另一台車還出不去',
};

function refuse(id, reason) {
  if (reason === 'full' || reason === 'pair' || reason === 'vip') return toast(REFUSALS[reason]);
  if (reason === 'linked') toast(REFUSALS.linked);
  if (reason === 'frozen') toast(`還凍著，再開走 ${game.iceLeft(id)} 台車才會融化`);
  if (reason === 'locked') {
    toast('這台車上鎖了，先開走帶鑰匙的車');
  }
  const car = game.level.cars[id];
  const here = renderer.placeOf(id, scene.beltTime);
  const others = game.level.cars.flatMap((other, i) => (i !== id && !other.belt && game.status[i] === STATUS.LOT ? [carBox(renderer.placeOf(i))] : []));
  others.push(...game.level.garages.map((g) => garageBox(g)));
  const gap = reason !== 'blocked' ? 1 : Math.min(freeDistance(here, others), car.round ? roadAhead(car) : Infinity);
  scene.bumps = scene.bumps.filter((b) => b.id !== id);
  const reach = Math.max(3, Math.min(gap, 60) * renderer.scale);
  scene.bumps.push({ id, reach, t: 0 });
  if (reason === 'blocked' && !calmMotion.matches) {
    const shove = (hit, { angle }) => {
      if (hit < 0) return;
      const heading = (angle * Math.PI) / 180;
      scene.shoves = scene.shoves.filter((s) => s.id !== hit);
      scene.shoves.push({ id: hit, dx: Math.cos(heading), dy: Math.sin(heading), t: 0, delay: Math.min(420, 180 + reach) / 2 });
    };
    const hit = firstBlocker(here, isCarried(car) ? obstaclesOf(here).cars : car.blockers);
    // At the flower bed with every way out taken, the bus nearest to the road in each of them stirs.
    if (hit < 0 && car.round) waysOut().forEach((way, i) => shove(firstBlocker(way, game.level.lot.round.ways[i].filter((other) => other !== id)), way));
    else shove(hit, here);
  }
  sounds.bump();
  wake();
}

// The parked bus that a blocked bus bumps into: the nearest one ahead of it.
function firstBlocker(car, blockers) {
  const heading = (car.angle * Math.PI) / 180;
  let best = -1;
  let bestAhead = Infinity;
  for (const other of blockers) {
    if (game.status[other] !== STATUS.LOT) continue;
    const o = renderer.placeOf(other);
    const ahead = (o.x - car.x) * Math.cos(heading) + (o.y - car.y) * Math.sin(heading);
    if (ahead > 0 && ahead < bestAhead) {
      bestAhead = ahead;
      best = other;
    }
  }
  return best;
}

function setPicking(on) {
  scene.picking = on;
  $('airlift').classList.toggle('active', on);
  if (on) toast('選一台車，直接送進 VIP 車格');
}

const tools = {
  'add-slot'() {
    if (!game.addSlot()) return toast(`車格最多 ${MAX_SLOTS} 個`);
    finishTool();
  },
  airlift() {
    if (scene.picking) return setPicking(false);
    if (game.vip >= 0) return toast(REFUSALS.vip);
    if (!game.status.includes(STATUS.LOT)) return toast('停車場沒有車了');
    setPicking(true);
    wake();
  },
  shuffle() {
    if (!game.status.includes(STATUS.LOT)) return toast('停車場沒有車了');
    if (!game.hasFreeSlot()) return toast('車格滿了，洗車色幫不上忙');
    if (!shuffleCarColors(game, createRng(Date.now()))) return toast('這個局面洗不出可行的組合，試試乘客排序');
    finishTool();
  },
  sort() {
    if (!game.sortPassengers()) return toast('先開一台車到車格');
    scene.crowd.gather();
    finishTool();
  },
};

function finishTool() {
  setPicking(false);
  $('tip').hidden = true;
  scene.settled = false;
  scene.hintCar = -1;
  store.boosters += 1;
  sounds.tool();
  updateHud();
  save();
  wake();
}

function puff(x, y, { into = scene, z = 0, spread = 0, size = 4, life = 350, rise = 0, drift = 0 } = {}) {
  const angle = Math.random() * Math.PI * 2;
  const away = Math.sqrt(Math.random()) * spread;
  into.puffs.push({
    x: x + Math.cos(angle) * away, y: y + Math.sin(angle) * away * GROUND, z: z + Math.random() * spread * 0.5,
    vx: Math.cos(angle) * drift, vy: Math.sin(angle) * drift, r: size * (0.7 + Math.random() * 0.6), turn: angle, rise, age: 0, life: life * (0.75 + Math.random() * 0.5), shade: Math.random() < 0.35,
  });
}

// Two dotted tracks of dust, one behind each rear wheel.
function trailSmoke(vehicle, distance, into) {
  const { u } = renderer;
  const { x, y, heading, scale } = vehicle.pose;
  const back = CAR_TYPES[vehicle.type].length * scale * 0.42;
  for (vehicle.smoked += distance; vehicle.smoked > SMOKE_GAP * u; vehicle.smoked -= SMOKE_GAP * u) {
    for (const side of [-1, 1]) {
      const across = side * scale * 2.5;
      puff(x - Math.cos(heading) * back - Math.sin(heading) * across, y + (-Math.sin(heading) * back + Math.cos(heading) * across) * GROUND, { into, z: 1.5 * u, spread: 2 * u, size: 4 * u });
    }
  }
}

function planRoute(mover) {
  mover.slotCount = game.slots.length;
  mover.target = renderer.slotPose(mover.slot, mover.slotCount);
  if (mover.airlift) return;
  const { path, length } = smoothPath(renderer.driveRoute(mover.from, mover.slot, mover.slotCount), 17 * renderer.u);
  mover.path = path;
  mover.total = length;
}

const easeInOut = (t) => t * t * (3 - 2 * t);
const turnTo = (from, to, share) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * share;

// Buses on the same way line up behind each other. Only whoever set off earlier is waited for, so nobody waits in a circle.
function someoneAhead(mover) {
  const { x, y, heading, scale } = mover.pose;
  const [dx, dy] = [Math.cos(heading), Math.sin(heading)];
  const lengthOf = (one) => CAR_TYPES[one.type].length * one.pose.scale;
  return scene.movers.some((other) => {
    if (other === mover || other.airlift || other.age <= mover.age || Math.cos(other.pose.heading - heading) < 0.94) return false;
    const [ox, oy] = [other.pose.x - x, (other.pose.y - y) / GROUND];
    const along = ox * dx + oy * dy;
    return along > 0 && along < (lengthOf(mover) + lengthOf(other)) / 2 + 1.5 * scale && Math.abs(oy * dx - ox * dy) < 5 * scale;
  });
}

function advanceMover(mover, dt) {
  const { u } = renderer;
  if (mover.slotCount !== game.slots.length) planRoute(mover);
  mover.age += dt;
  const { pose, from, target } = mover;
  if (mover.airlift) {
    // The VIP pick is lifted off, carried over in an arc and set down.
    const t = Math.min(1, mover.age / LIFT_TIME);
    const ease = easeInOut(t);
    pose.x = from.x + (target.x - from.x) * ease;
    pose.y = from.y + (target.y - from.y) * ease;
    pose.z = Math.sin(t * Math.PI) * 120 * u;
    pose.scale = from.scale + (target.scale - from.scale) * ease;
    pose.heading = turnTo(from.heading, SLOT_HEADING, ease);
    if (t < 1) return false;
    for (let i = 0; i < 10; i++) puff(pose.x, pose.y, { spread: 26 * u, size: 7 * u, drift: 0.03 * u });
    return true;
  }
  const occupied = scene.leaving.some((other) => other.slot === mover.slot && other.pose.x < target.x + 100 * u);
  const limit = occupied ? Math.max(mover.travelled, mover.total - 150 * u) : mover.total;
  const launch = Math.min(1, 0.45 + (0.55 * mover.age) / LAUNCH_TIME);
  const brake = Math.max(0.3, Math.min(1, (mover.total - mover.travelled) / (BRAKE_DISTANCE * u)) ** 0.6);
  const before = mover.travelled;
  if (!someoneAhead(mover)) mover.travelled = Math.min(limit, before + dt * DRIVE_SPEED * u * launch * brake);
  const { x, y, heading } = pointOn(mover.path, mover.travelled);
  const progress = mover.travelled / mover.total;
  pose.heading = turnTo(pose.heading, heading, Math.min(1, dt / 26));
  pose.scale = from.scale + (target.scale - from.scale) * progress;
  pose.x = x;
  pose.y = y;
  trailSmoke(mover, mover.travelled - before);
  return progress >= 1;
}

function burstConfetti(x, y, count, { reach = 1, rise = 0.05, size = 1 } = {}) {
  const { u } = renderer;
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.03 + Math.random() * 0.17) * reach * u * 1.5;
    scene.confetti.push({
      x: x + (Math.random() - 0.5) * 30 * u, y: y + (Math.random() - 0.5) * 24 * u, size: size * u * (0.8 + Math.random() * 0.6), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - rise * u, spin: Math.random() * 6,
      turn: (Math.random() - 0.5) * 0.02, color: i % 8, life: 480 + Math.random() * 380 * reach,
    });
  }
}

function celebrateFullCar({ pose }) {
  const { u } = renderer;
  const x = pose.x - 6 * u;
  const y = pose.y - 34 * u;
  for (let i = 0; i < 17; i++) puff(x, y, { z: 8 * u, spread: 25 * u, size: 15 * u, life: 460, rise: 0.05 * u, drift: 0.035 * u });
  scene.combo = scene.time - scene.lastFull < COMBO_TIME ? scene.combo + 1 : 1;
  scene.lastFull = scene.time;
  store.bestCombo = Math.max(store.bestCombo, scene.combo);
  burstConfetti(x, y - 16 * u, 52, { rise: 0.035 });
  sounds.full(scene.combo);
}

// A full bus waits a moment in its smoke, backs out, swings round and rolls away to the right, slowly at first.
// `home` is the scene it belongs to, which may be the level before while the camera is on its way.
function advanceLeaving(car, dt, home = scene, end = renderer.width + 60 * renderer.u) {
  const { u } = renderer;
  const slot = renderer.slotPose(car.slot, car.slots);
  const { pose } = car;
  if (home.boarding.get(car.id)) {
    Object.assign(pose, slot);
    return false;
  }
  if (car.t === 0) celebrateFullCar(car);
  car.t += dt;
  const hop = Math.min(1, car.t / FULL_PAUSE);
  car.squash = 1 + 0.13 * Math.sin(hop * Math.PI);
  car.grow = 1 + 0.05 * Math.sin(hop * Math.PI);
  const corner = renderer.approach(slot, renderer.outLane);
  const back = easeInOut(Math.max(0, Math.min(1, (car.t - FULL_PAUSE) / REVERSE_TIME)));
  const turn = easeInOut(Math.max(0, Math.min(1, (car.t - FULL_PAUSE - REVERSE_TIME * 0.72) / TURN_TIME)));
  const driving = Math.max(0, car.t - LEAVE_TIME);
  const before = { x: pose.x, y: pose.y };
  pose.x = slot.x + (corner.x - slot.x) * back + 0.5 * EXIT_ACCELERATION * u * driving * driving;
  pose.y = slot.y + (corner.y - slot.y) * back;
  pose.heading = turnTo(SLOT_HEADING, 0, turn);
  if (back > 0) trailSmoke(car, Math.hypot(pose.x - before.x, pose.y - before.y), home);
  return pose.x > end;
}

function turnRing() {
  const { head } = game;
  const { boarded, entered } = game.turnRing();
  sendWalkers(boarded);
  scene.crowd.enter(entered, head);
}

// Passengers leave their row one after the other, so each row turns into a little file that runs to the bus.
function sendWalkers(boarded) {
  const rows = [...new Set(boarded.map(({ row }) => row))];
  const places = new Map();
  for (const { id, slot, full, color, cell, lane, row } of boarded) {
    const person = scene.crowd.leave(cell);
    const spot = renderer.ringSpot(row - scene.ringPhase, lane);
    const place = places.get(row) ?? 0;
    places.set(row, place + 1);
    // Until it is their turn they stay in their row and go on turning with the ring.
    scene.walkers.push({
      id, color, slot, lane, row: row - scene.ringPhase, wait: rows.indexOf(row) * ROW_FILE_GAP + place * FILE_GAP, dx: person ? person.x - spot.x : 0, dy: person ? person.y - spot.y : 0,
      t: 0, path: null, x: person?.x ?? spot.x, y: person?.y ?? spot.y, z: 0, size: 1, heading: person?.heading ?? spot.heading, seed: place, step: person?.step ?? 0, stride: person?.stride ?? 0,
    });
    scene.boarding.set(id, (scene.boarding.get(id) ?? 0) + 1);
    if (full) scene.leaving.push({ id, type: game.level.cars[id].type, slot, slots: game.slots.length, t: 0, smoked: 0, pose: { ...renderer.slotPose(slot, game.slots.length) } });
  }
  if (!boarded.length) return;
  scene.settled = false;
  showWaiting();
}

// The bend from the ring through the opening to the bus, measured so that everyone runs at an even speed.
function curveThrough({ start, via, end }) {
  const path = [];
  let length = 0;
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const x = (1 - t) ** 2 * start.x + 2 * t * (1 - t) * via.x + t * t * end.x;
    const y = (1 - t) ** 2 * start.y + 2 * t * (1 - t) * via.y + t * t * end.y;
    if (i) length += Math.max(0.01, Math.hypot(x - path[i - 1].x, y - path[i - 1].y));
    path.push({ x, y, length });
  }
  return { path, length };
}

function advanceWalker(walker, dt) {
  const { u } = renderer;
  if (walker.wait > 0) {
    walker.wait -= dt * scene.hurry;
    walker.row -= (dt * scene.hurry) / ROW_TIME;
    const spot = renderer.ringSpot(walker.row, walker.lane);
    walker.dx *= 0.98 ** dt;
    walker.dy *= 0.98 ** dt;
    walker.x = spot.x + walker.dx;
    walker.y = spot.y + walker.dy;
    walker.heading = spot.heading;
    walker.step = (walker.step + (dt * scene.hurry) / ROW_TIME / WALK_ROWS) % 1;
    return true;
  }
  if (!walker.path) {
    const route = renderer.boardingRoute({ x: walker.x, y: walker.y }, walker.slot, game.slots.length);
    const { path, length } = curveThrough(route);
    Object.assign(walker, { path, distance: length, lift: route.lift, duration: Math.max(240, length / (RUN_SPEED * u)) });
  }
  walker.t += dt / walker.duration;
  const t = Math.min(1, Math.max(0, walker.t));
  const at = pointOn(walker.path, t * walker.distance);
  walker.x = at.x;
  walker.y = at.y;
  if (t > 0) walker.heading = at.heading;
  walker.step = (walker.step + dt / RUN_ROUND) % 1;
  walker.stride += (RUN.stride + 0.6 - walker.stride) * Math.min(1, dt / 50);
  // The last steps are a hop onto the roof, where they drop in.
  const hop = Math.max(0, (t - 0.74) / 0.26);
  walker.z = Math.abs(Math.sin(t * Math.PI * 3.5 + walker.seed)) * 1.2 * u * (1 - hop) + walker.lift * Math.sin(Math.min(1, hop * 1.25) * Math.PI * 0.62);
  walker.size = 1 - 0.45 * Math.max(0, (hop - 0.7) / 0.3);
  if (walker.t < 1) return true;
  scene.boarding.set(walker.id, scene.boarding.get(walker.id) - 1);
  settle(walker.id, 0.1);
  sounds.board(game.filled[walker.id] / game.capacity(walker.id));
  return false;
}

// The ring turns at one steady pace, whatever happens around it. Only a finger held on empty ground hurries it, and the
// people on it with it; whoever runs to a bus, the buses and the belt keep their own speed.
function advanceRing(dt) {
  const wanted = scene.hold ? Math.min(HURRY, TOP_HURRY / store.speed) : 1;
  scene.hurry += (wanted - scene.hurry) * Math.min(1, dt / store.speed / HURRY_EASE);
  scene.ringPhase += (dt * scene.hurry) / ROW_TIME;
  while (scene.ringPhase >= 1) {
    scene.ringPhase -= 1;
    turnRing();
  }
}

// Smoke and scraps of paper, which outlast the level they belong to.
function driftAway(scene, dt) {
  scene.puffs = scene.puffs.filter((p) => {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.rise * dt;
    return p.age < p.life;
  });
  scene.confetti = scene.confetti.filter((c) => {
    const drag = 0.996 ** dt;
    c.vx *= drag;
    c.vy = c.vy * drag + dt * 0.00016 * renderer.u;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.spin += dt * c.turn;
    c.life -= dt;
    return c.life > 0;
  });
}

function update(dt) {
  if (scene.closing && scene.motion.lower(dt)) return playAgain();
  scene.time += dt;
  scene.beltTime += dt;
  if (scene.returning !== undefined && (scene.returning += dt) > RETURN_TIME + 200) delete scene.entering;
  scene.motion.update(dt);
  answerBeltCalls(dt);
  scene.movers = scene.movers.filter((mover) => {
    if (!advanceMover(mover, dt)) return true;
    game.arrive(mover.id);
    settle(mover.id, 0.12);
    sendWalkers(game.boardAtGate());
    save();
    return false;
  });
  advanceRing(dt);
  scene.crowd.update(dt, scene.ringPhase, (dt * scene.hurry) / ROW_TIME);
  scene.walkers = scene.walkers.filter((walker) => advanceWalker(walker, dt));
  scene.leaving = scene.leaving.filter((car) => !advanceLeaving(car, dt));
  driftAway(scene, dt);
  scene.ripples = scene.ripples.filter((ripple) => (ripple.age += dt) < ripple.life);
  for (const [id, bounce] of scene.settles) {
    bounce.age += dt;
    if (bounce.age > SETTLE_TIME) scene.settles.delete(id);
  }
  scene.shoves = scene.shoves.filter((shove) => (shove.t += dt) < shove.delay + SHOVE_TIME);
  scene.nudges.clear();
  scene.bumps = scene.bumps.filter((bump) => {
    bump.t += dt / Math.min(420, 180 + bump.reach);
    scene.nudges.set(bump.id, Math.sin(Math.min(1, bump.t) * Math.PI) * bump.reach);
    return bump.t < 1;
  });
  const calm = !scene.movers.length && !scene.walkers.length && !scene.leaving.length;
  if (calm && !scene.settled && !game.isWon() && !game.canBoard() && !game.canEnter()) {
    scene.settled = true;
    save();
  }
  // The ring keeps turning when nobody on it can board any more, so the queue button draws attention instead.
  const needed = calm && game.isStuck() && game.hasParked();
  $('sort').classList.toggle('needed', needed);
  // The first time that happens somebody may not know what the button does.
  if (needed && !store.seen.stuck) {
    store.seen.stuck = true;
    showTip('卡住了？按下面發亮的按鈕，讓停好的車先載人');
  }
  // The way to the next level begins the moment the last bus stands on the road.
  if (game.isWon() && !scene.movers.length && !scene.walkers.length && scene.leaving.every(({ t }) => t >= LEAVE_TIME)) setOff();
}

// The level is won. The win is written down first; then the camera follows the last bus to the next stop.
function setOff() {
  while (ahead?.number !== game.level.number + 1) lookAhead(true);
  const { number } = game.level;
  const stars = starsFor(store.boosters);
  const last = scene.leaving.slice().sort((a, b) => a.t - b.t || a.pose.x - b.pose.x)[0];
  const lot = { level: renderer.level, motion: renderer.motion, u: renderer.u, scale: renderer.scale, originX: renderer.originX, originY: renderer.originY, around: renderer.around, lotArea: renderer.lotArea };
  store.met[metAs(kindIn(game.level))] = true;
  store.number = number + 1;
  store.stars[number] = Math.max(store.stars[number] ?? 0, stars);
  if (number === store.frontier) store.frontier += 1;
  while (store.stars[store.frontier]) store.frontier += 1;
  store.boosters = store.bestCombo = 0;
  scene.leaving = scene.leaving.filter((car) => car !== last);
  const bus = { type: last.type, color: game.colors[last.id], pose: last.pose };
  const impatient = Boolean(scene.hold);
  behind = scene;
  behind.hold = null;
  behind.motion.view = lot;
  world.startRide({ old: scene, lot, bus, stars, number });
  if (impatient) world.hurry();
  scene = ahead.scene;
  game = scene.game;
  renderer.adopt(ahead.lot);
  renderer.motion = scene.motion;
  scene.motion.view = renderer;
  ahead = null;
  levelCache.clear();
  layOut(orderNext(number + 2));
  $('sort').classList.remove('needed');
  $('tip').hidden = true;
  sounds.win();
  save();
}

function arrive() {
  behind = null;
  scene.arrived = scene.time;
  introduce();
}

// The number on the way turns over like a sign.
function turnSign() {
  updateHud();
  replay($('title'), 'turn');
}

const restart = () => startLevel(game.level.number, { restart: !game.level.old });


function toggleSound() {
  store.sound = !store.sound;
  setSoundEnabled(store.sound);
  writeStore();
}

function toggleTheme() {
  store.theme = store.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  layout();
  writeStore();
}

const describe = ({ frontier, stars }) => `第 ${frontier} 關・★ ${Object.values(stars).reduce((sum, count) => sum + count, 0)}`;

function openBackup() {
  openDialog({
    title: '進度備份',
    body: `目前進度：${describe(store)}\n刪除主畫面圖示時，iPhone 會一起刪掉裡面的進度。刪除前先複製備份，存到備忘錄，加回來後再貼上。`,
    actions: [{ label: '複製備份', primary: true, run: copyBackup }, { label: '貼上備份', run: pasteBackup }, { label: '返回' }],
  });
}

async function copyBackup() {
  const link = progressLink(store);
  try {
    await navigator.clipboard.writeText(link);
    openDialog({ title: '已複製備份', body: `${describe(store)}\n請貼到備忘錄保存`, actions: [{ label: '好', primary: true }] });
  } catch {
    prompt('請複製這段備份', link);
  }
}

function pasteBackup() {
  const text = prompt('貼上備份');
  if (text) offerRestore(text);
}

function offerRestore(text) {
  const progress = decodeProgress(text);
  if (!progress) return openDialog({ title: '讀不到備份', body: '請確認整段備份都有貼上', actions: [{ label: '再試一次', primary: true, run: pasteBackup }, { label: '返回' }] });
  openDialog({
    title: '還原進度？',
    body: `備份：${describe(progress)}\n目前：${describe(store)}\n每關會保留比較好的成績`,
    actions: [{ label: '還原', primary: true, run: () => restore(progress) }, { label: '取消' }],
  });
}

function restore(progress) {
  mergeProgress(store, progress);
  if (boardTouched()) writeStore();
  else {
    begin(new Game(loadLevel(store.frontier)));
    store.number = store.frontier;
    store.boosters = store.bestCombo = 0;
    save();
  }
  screens.openHome();
}

function offerLinkedBackup() {
  if (!decodeProgress(location.hash)) return;
  const text = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  screens.openHome();
  offerRestore(text);
}

const ICONS = {
  sound: (on) => `<path d="M4 9.500h4l5-4.500v14l-5-4.500H4z" fill="#fff" stroke="#fff" stroke-width="1.600" stroke-linejoin="round"/>${on ? '<path d="M16.500 8.500a5 5 0 0 1 0 7M19 6a9 9 0 0 1 0 12" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' : '<path d="m16.500 9.500 5 5m0-5-5 5" stroke="#fff" stroke-width="2.200" stroke-linecap="round"/>'}`,
  theme: (dark) => (dark ? '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z" fill="#fff" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/>' : '<circle cx="12" cy="12" r="4.300" fill="#fff"/><path d="M12 2.800v2M12 19.200v2M2.800 12h2M19.200 12h2M5.500 5.500l1.400 1.400M17.100 17.100l1.400 1.400M5.500 18.500l1.400-1.400M17.100 6.900l1.400-1.400" stroke="#fff" stroke-width="2.200" stroke-linecap="round"/>'),
};
const svgIcon = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;

function openMenu() {
  const stars = starsFor(store.boosters);
  if (game.level.number > 1) layOut(orderFor(game.level.number - 1));
  openDialog({
    mood: 'menu',
    title: '設定',
    body: `第 ${game.level.number} 關・${TIERS[game.level.tier]}・還有 ${game.waiting()} 人\n道具用了 ${store.boosters} 次，現在過關拿 ${stars} 顆星`,
    toggles: [
      { label: () => (store.sound ? '音效：開' : '音效：關'), icon: () => svgIcon(ICONS.sound(store.sound)), on: () => store.sound, run: toggleSound },
      { label: () => (store.theme === 'dark' ? '外觀：深色' : '外觀：淺色'), icon: () => svgIcon(ICONS.theme(store.theme === 'dark')), on: () => true, run: toggleTheme },
      { label: () => `速度 ${store.speed} 倍`, icon: () => `<b>x${store.speed}</b>`, on: () => true, run: nextSpeed },
    ],
    actions: [{ label: '繼續玩', primary: true }, ...(game.level.number > 1 ? [{ label: '再玩上一關', run: playLast }] : []), { label: '重玩這關', run: restart }, { label: '選擇關卡', run: screens.openLevels }, { label: '回主畫面', run: screens.openHome }],
  });
}

function nextSpeed() {
  store.speed = (store.speed % TOP_SPEED) + 1;
  writeStore();
}

function wake() {
  if (running || !scene || !renderer.ready || sideways.matches) return;
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function letGo() {
  if (scene) scene.hold = null;
}

// On the way a tap means: faster. As soon as a bus of the next stop can be seen, a calm tap sends it off; quick taps one
// after the other go on meaning faster until a moment after the camera has come to rest.
const RUSH_GAP = 450;
let lastRush = -Infinity;
let lastOnTheWay = -Infinity;
const onTheWay = () => Boolean(world.riding || world.trip);

function onlyHurries() {
  const now = performance.now();
  if (onTheWay()) lastOnTheWay = now;
  world.hurry();
  const gap = now - lastRush;
  const rest = now - lastOnTheWay;
  const rush = !world.open || (gap < RUSH_GAP && rest < 350) || (gap < 300 && rest < 600);
  if (rush) lastRush = now;
  return rush;
}

const moves = { star: (i) => sounds.star(i, 0), sign: turnSign, arrive: () => behind && arrive() };

function frame(now) {
  if (sideways.matches) {
    letGo();
    running = false;
    return;
  }
  const dt = Math.max(0, Math.min(50, now - lastFrame));
  lastFrame = now;
  // An open dialog and the other places of the world hold the game still. The way to the next stop goes on by itself.
  const playing = !dialogOpen && world.at === 'station';
  if (onTheWay()) lastOnTheWay = now;
  if (!playing) letGo();
  if (scene.hold) scene.hold.age += dt;
  if (playing) for (let i = 0; i < store.speed; i++) update(dt);
  if (behind) {
    behind.leaving = behind.leaving.filter((car) => !advanceLeaving(car, dt, behind, renderer.split ? renderer.width + 40 * renderer.u : world.way + renderer.width));
    driftAway(behind, dt);
    behind.beltTime += dt;
    behind.motion.update(dt);
  }
  world.update(dt * (world.riding ? 1 + 0.25 * (store.speed - 1) : 1), moves);
  if (playing) lookAhead();
  placePages();
  world.draw(scene);
  if (playing || world.busy || behind) requestAnimationFrame(frame);
  else running = false;
}

// The pages of the title and of the levels stand in the world as well and move past the camera with it.
function placePages() {
  for (const [id, place] of [['home', 'home'], ['levels', 'field']]) {
    const page = $(id);
    const { x, y, veil } = world.away(place);
    const seen = Math.abs(x) < renderer.width - 1 && Math.abs(y) < renderer.height - 1 && (world.at === place || Boolean(world.trip)) && !(world.passing && place === 'field');
    if (page.hidden === seen) {
      page.hidden = !seen;
      if (seen && place === 'field') world.pageEnd = ($('jump').getBoundingClientRect().bottom - page.getBoundingClientRect().top) / view.zoom;
    }
    if (!seen) continue;
    const lean = place === 'home' ? world.lean : 0;
    page.style.transform = x || y || lean ? `translate3d(${(x * view.zoom).toFixed(1)}px, ${((y - lean) * view.zoom).toFixed(1)}px, 0)` : '';
    page.style.opacity = veil ? 1 - veil : '';
  }
}

addEventListener('pointerdown', () => {
  world.touch();
  wake();
}, { capture: true });
// Phones only let sound start as a finger is lifted, so the very first touch anywhere has to do.
for (const name of ['pointerup', 'touchend', 'click']) addEventListener(name, unlockAudio, { capture: true, passive: true });
$('stage').addEventListener('pointerdown', (event) => {
  unlockAudio();
  // A second finger ends the hurry, whatever it touches.
  letGo();
  if (!scene || event.button > 0) return;
  if (dialogOpen || world.at !== 'station') return;
  const [x, y] = world.toWorld(event.clientX / view.zoom, event.clientY / view.zoom);
  if (onlyHurries() || scene.closing) return;
  scene.touched = scene.time;
  scene.ripples.push({ x, y, age: 0, life: 620 });
  const id = renderer.carAt(game, x, y, scene.beltTime);
  if (id < 0 && onTheWay()) lastRush = performance.now();
  if (id >= 0) tapCar(id);
  else if (renderer.spareSlotAt(game, x, y)) tools['add-slot']();
  else if (scene.picking) setPicking(false);
  else if (event.isPrimary !== false && !world.riding && !world.trip && !renderer.bayAt(game, x, y) && !renderer.tunnelAt(x, y)) scene.hold = { pointer: event.pointerId, x, y, age: 0 };
});
addEventListener('pointermove', (event) => {
  const hold = scene?.hold;
  if (!hold || event.pointerId !== hold.pointer) return;
  // A mouse button let go outside the window is only noticed when the mouse comes back.
  if (event.pointerType === 'mouse' && !(event.buttons & 1)) return letGo();
  hold.x = event.clientX / view.zoom;
  hold.y = event.clientY / view.zoom;
});
for (const name of ['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'blur', 'pagehide', 'resize']) addEventListener(name, letGo);
document.addEventListener('visibilitychange', letGo);
// Holding a finger down is part of the game: no menu, no magnifier.
$('stage').addEventListener('contextmenu', (event) => event.preventDefault());
$('stage').addEventListener('touchstart', (event) => {
  if (event.cancelable && !document.documentElement.classList.contains('zoomed')) event.preventDefault();
}, { passive: false });
$('stage').addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse' || !scene || !view) return;
  const [x, y] = world.toWorld(event.clientX / view.zoom, event.clientY / view.zoom);
  const clickable = !dialogOpen && world.at === 'station' && world.open && (renderer.carAt(game, x, y, scene.beltTime) >= 0 || renderer.spareSlotAt(game, x, y));
  $('stage').style.cursor = clickable ? 'pointer' : '';
});
for (const [id, run] of Object.entries(tools)) {
  $(id).addEventListener('click', () => {
    unlockAudio();
    // On the way to the next stop there is nothing to use them on yet, and they would cost it a star.
    if (onlyHurries()) return;
    if (!dialogOpen && !scene.closing) run();
  });
}
$('menu').addEventListener('click', () => {
  unlockAudio();
  if (dialogOpen) closeDialog();
  else openMenu();
});
$('dialog-close').addEventListener('click', closeDialog);
// Beside the board is the game: a tap there goes back to it.
$('overlay').addEventListener('pointerdown', (event) => event.target === $('overlay') && closeDialog());
for (const [id, toggle] of [['home-sound', toggleSound], ['home-theme', toggleTheme]]) {
  $(id).addEventListener('click', () => {
    unlockAudio();
    toggle();
    screens.refresh();
    world.touch();
    wake();
  });
}
$('restart').addEventListener('click', () => {
  unlockAudio();
  if (!world.open || dialogOpen) return world.hurry();
  if (scene.closing) return;
  if (!boardTouched()) return restart();
  openDialog({ title: '重玩這關？', body: '這關會從頭開始', actions: [{ label: '重玩', primary: true, run: restart }, { label: '繼續玩' }] });
});
addEventListener('resize', () => {
  if (!scene) return;
  // Buses on the move finish their drive on the new layout, from where they set off: a lane or a belt may have carried them on.
  const starts = scene.movers.map(({ from }) => renderer.lotPlace(from));
  layout();
  for (const [i, mover] of scene.movers.entries()) {
    const share = mover.travelled / mover.total;
    mover.from = renderer.lotPose(starts[i]);
    planRoute(mover);
    mover.travelled = mover.total * share;
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && scene) save();
  if (!document.hidden) navigator.serviceWorker?.getRegistration().then((registration) => registration?.update()).catch(() => {});
});
$('backup').addEventListener('click', openBackup);
addEventListener('hashchange', offerLinkedBackup);

preventZoom();
if (typeof store.stars !== 'object' || !store.stars) store.stars = {};
if (typeof store.seen !== 'object' || !store.seen) store.seen = {};
if (typeof store.met !== 'object' || !store.met) store.met = {};
if (!(store.frontier >= 1)) store.frontier = store.number;
const handedOver = progressFromSafari();
if (handedOver) {
  const untouched = store.frontier === 1 && !Object.keys(store.stars).length;
  mergeProgress(store, handedOver);
  if (untouched) {
    store.number = store.frontier;
    store.level = store.state = undefined;
  }
}
if (store.theme !== 'dark') store.theme = 'light';
applyTheme();
setSoundEnabled(store.sound);
if (![1, 2, TOP_SPEED].includes(store.speed)) store.speed = 1;
const open = (number) => {
  begin(new Game(loadLevel(number)));
  store.number = number;
  store.boosters = store.bestCombo = 0;
  save();
};
if (previewLevel) {
  open(previewLevel);
  // For tools/autoplay.js, which only ever plays a level opened this way.
  window.busSort = { game: () => game, renderer, world, view: () => view, beltTime: () => scene.beltTime, wayIsClear };
  world.put('station');
} else {
  if (!resumeSavedBoard()) open(store.number);
  world.put('home');
  screens.openHome();
  writeStore();
  offerLinkedBackup();
}

if ('serviceWorker' in navigator) {
  let updated = false;
  const wasInstalled = Boolean(navigator.serviceWorker.controller);
  const refresh = () => updated && document.body.dataset.screen === 'home' && !dialogOpen && location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    updated = wasInstalled;
    refresh();
  });
  document.addEventListener('visibilitychange', () => document.hidden || refresh());
  if (location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
