import { BASE_SLOTS, Game, MAX_SLOTS, STATUS, adoptOldBoard, isUntouched } from './engine.js';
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
import { celebrate } from './fireworks.js';
import { setSoundEnabled, sounds, unlockAudio } from './audio.js';

const SAVE_KEY = 'bus-sort-save-v1';
const BOARD_FORMAT = 5;
const OLD_BOARD_FORMAT = 4;
const TOP_SPEED = 3;
const COMBO_TIME = 5000;
const FINALE_TIME = 750;
const STAR_DELAYS = [0.35, 0.6, 0.85];
const JOURNEY = 10;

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
const previewLevel = Number(new URLSearchParams(location.search).get('level')) || 0;

const store = readSave();
let game = null;
let scene = null;
let lastFrame = 0;
let running = false;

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
try {
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => data.level && levelCache.set(data.number, data.level);
  worker.onerror = () => (worker = null);
} catch {
  worker = null;
}

const orderFor = (number) => ({ number, gentle: needsGentle(number, store.met) });

function loadLevel(number) {
  // A kind of car park counts as met once a level of it has been won.
  if (game?.isWon()) store.met[metAs(kindIn(game.level))] = true;
  const order = orderFor(number);
  const ready = levelCache.get(number);
  const level = ready && Boolean(ready.gentle) === order.gentle ? ready : generateLevel(number, levelSpec(number, order));
  levelCache.clear();
  worker?.postMessage(orderFor(number + 1));
  return level;
}

const screens = createScreens({
  store,
  onClose: () => wake(),
  onPlay() {
    if (scene.finished) startLevel(store.number);
    else screens.close();
  },
  onPickLevel: showLevelCard,
});

function boardTouched() {
  return !scene.finished && (game.slots.some((id) => id >= 0) || game.waiting() < game.level.queue.length || store.boosters > 0);
}

function showLevelCard(number) {
  const resumable = number === store.number && boardTouched();
  const best = store.stars[number] ?? 0;
  const start = { label: resumable ? '從頭挑戰' : '開始挑戰', primary: !resumable, run: () => startLevel(number) };
  openDialog({
    title: `第 ${number} 關`,
    body: `${TIERS[tierOf(number)]}・${best ? `最佳紀錄 ${starText(best)}` : '還沒有星星'}${!resumable && boardTouched() ? `\n第 ${store.number} 關玩到一半的進度不會保留` : ''}`,
    goals: resumable ? store.boosters : undefined,
    showGoals: true,
    actions: [...(resumable ? [{ label: '繼續玩', primary: true, run: screens.close }] : []), start, { label: '返回' }],
  });
}

function startLevel(number, { restart = false } = {}) {
  const level = restart ? game.level : loadLevel(number);
  store.number = number;
  store.boosters = store.bestCombo = 0;
  begin(new Game(level));
  screens.close();
  save();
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
  worker?.postMessage(orderFor(store.number + 1));
  return true;
}

function begin(nextGame) {
  game = nextGame;
  game.settleTransit();
  if (game.head === 0 && game.ring.every((color) => color < 0)) game.fillRing();
  scene = {
    game, time: 0, beltTime: 0, ringPhase: 0, settled: false, nudges: new Map(), bumps: [], movers: [], leaving: [], walkers: [], boarding: new Map(),
    puffs: [], confetti: [], ripples: [], combo: 0, lastFull: -Infinity, picking: false, hintCar: -1, beltCalls: [], hurry: 1, hold: null, finished: false, settles: new Map(), shoves: [],
  };
  setPicking(false);
  closeDialog();
  renderer.motion = scene.motion = null;
  layout();
  scene.crowd = new Crowd(game, renderer);
  renderer.motion = scene.motion = new LotMotion(game, renderer);
  updateHud();
  replay($('title'), 'arrive');
  introduce();
  wake();
}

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
  enlarge('--home-zoom', 860, 520);
  enlarge('--levels-zoom', 780, 610);
  enlarge('--card-zoom', 480, 700);
  enlarge('--win-zoom', 480, 820);
  root.style.setProperty('--column', `${width - split}px`);
  root.style.setProperty('--split', `${split}px`);
  return { width: width / zoom, height: height / zoom, zoom, split: split / zoom };
}
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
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
  $('dialog-close').hidden = mood === 'win';
  $('goals').hidden = !showGoals;
  $('goals').replaceChildren(...goalList(goals));
  $('overlay').dataset.mood = mood;
  $('dialog-title').textContent = title;
  $('dialog-body').textContent = body;
  $('dialog-actions').replaceChildren(
    ...actions.map(({ label, run, primary }) => {
      const button = document.createElement('button');
      button.textContent = label;
      button.className = primary ? 'primary' : '';
      button.onclick = () => {
        closeDialog();
        run?.();
      };
      return button;
    }),
  );
  $('overlay').hidden = false;
}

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
  $('overlay').hidden = true;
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
  const mover = { id, airlift, slot, from: { ...from, way: scene.motion.wayOut(id) }, slotCount: 0, travelled: 0, age: 0, smoked: 0, arrow: false, pose: { ...from } };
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
  scene.settled = false;
  scene.hintCar = -1;
  store.boosters += 1;
  sounds.tool();
  updateHud();
  save();
  wake();
}

function puff(x, y, { z = 0, spread = 0, size = 4, life = 350, rise = 0, drift = 0 } = {}) {
  const angle = Math.random() * Math.PI * 2;
  const away = Math.sqrt(Math.random()) * spread;
  scene.puffs.push({
    x: x + Math.cos(angle) * away, y: y + Math.sin(angle) * away * GROUND, z: z + Math.random() * spread * 0.5,
    vx: Math.cos(angle) * drift, vy: Math.sin(angle) * drift, r: size * (0.7 + Math.random() * 0.6), turn: angle, rise, age: 0, life: life * (0.75 + Math.random() * 0.5), shade: Math.random() < 0.35,
  });
}

// Two dotted tracks of dust, one behind each rear wheel.
function trailSmoke(vehicle, distance) {
  const { u } = renderer;
  const { x, y, heading, scale } = vehicle.pose;
  const back = CAR_TYPES[game.level.cars[vehicle.id].type].length * scale * 0.42;
  for (vehicle.smoked += distance; vehicle.smoked > SMOKE_GAP * u; vehicle.smoked -= SMOKE_GAP * u) {
    for (const side of [-1, 1]) {
      const across = side * scale * 2.5;
      puff(x - Math.cos(heading) * back - Math.sin(heading) * across, y + (-Math.sin(heading) * back + Math.cos(heading) * across) * GROUND, { z: 1.5 * u, spread: 2 * u, size: 4 * u });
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
  const lengthOf = (one) => CAR_TYPES[game.level.cars[one.id].type].length * one.pose.scale;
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
function advanceLeaving(car, dt) {
  const { u } = renderer;
  const slot = renderer.slotPose(car.slot, game.slots.length);
  const { pose } = car;
  if (scene.boarding.get(car.id)) {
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
  const driving = Math.max(0, car.t - FULL_PAUSE - REVERSE_TIME * 0.72 - TURN_TIME - EXIT_PAUSE);
  const before = { x: pose.x, y: pose.y };
  pose.x = slot.x + (corner.x - slot.x) * back + 0.5 * EXIT_ACCELERATION * u * driving * driving;
  pose.y = slot.y + (corner.y - slot.y) * back;
  pose.heading = turnTo(SLOT_HEADING, 0, turn);
  if (back > 0) trailSmoke(car, Math.hypot(pose.x - before.x, pose.y - before.y));
  return pose.x > renderer.width + 60 * u;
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
    if (full) scene.leaving.push({ id, slot, t: 0, smoked: 0, pose: { ...renderer.slotPose(slot, game.slots.length) } });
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

function update(dt) {
  scene.time += dt;
  scene.beltTime += dt;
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
  scene.puffs = scene.puffs.filter((p) => {
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.rise * dt;
    return p.age < p.life;
  });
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

  const calm = !scene.movers.length && !scene.walkers.length && !scene.leaving.length;
  if (calm && !scene.settled && !scene.finished && !game.canBoard() && !game.canEnter()) {
    scene.settled = true;
    save();
  }
  // The ring keeps turning when nobody on it can board any more, so the queue button draws attention instead.
  $('sort').classList.toggle('needed', calm && !scene.finished && game.isStuck() && game.hasParked());
  if (calm && !scene.finished && game.isWon()) finishLevel();
}

function finishLevel() {
  scene.finished = true;
  sounds.win();
  const { number } = game.level;
  const { boosters, bestCombo } = store;
  store.number = number + 1;
  store.stars[number] = Math.max(store.stars[number] ?? 0, starsFor(boosters));
  if (number === store.frontier) store.frontier += 1;
  while (store.stars[store.frontier]) store.frontier += 1;
  store.level = store.state = undefined;
  writeStore();
  for (const x of [0.12, 0.5, 0.88]) burstConfetti(renderer.width * x, renderer.slotLine.y, 45, { reach: 2.6, rise: 0.3, size: 1.5 });
  const ending = scene;
  setTimeout(() => scene === ending && showWin({ number, boosters, bestCombo }), FINALE_TIME);
}

function showWin({ number, boosters, bestCombo }) {
  const { tier, cars } = game.level;
  const stars = starsFor(boosters);
  openDialog({
    mood: 'win',
    title: '過關！',
    body: `第 ${number} 關（${TIERS[tier]}）${boosters ? `用了 ${boosters} 次道具` : '全靠自己解開！'}`,
    actions: [
      { label: '下一關', primary: true, run: () => startLevel(number + 1) },
      stars < 3 ? { label: '再挑戰 3 星', run: restart } : { label: '回主畫面', run: screens.openHome },
      { label: '選擇關卡', run: screens.openLevels },
    ],
  });
  $('stars').setAttribute('aria-label', `${stars} 顆星`);
  [...$('stars').children].forEach((star, i) => {
    star.classList.toggle('earned', i < stars);
    star.style.setProperty('--delay', `${STAR_DELAYS[i]}s`);
    if (i < stars) sounds.star(i, STAR_DELAYS[i] + 0.15);
  });
  const facts = [['載客', game.level.queue.length], ['出車', cars.length], ['最高連發', Math.max(1, bestCombo)]];
  $('facts').replaceChildren(...facts.map(([label, value]) => {
    const fact = document.createElement('div');
    const figure = document.createElement('b');
    figure.textContent = value;
    fact.append(figure, label);
    return fact;
  }));
  const reached = ((number - 1) % JOURNEY) + 1;
  $('journey').replaceChildren(...Array.from({ length: JOURNEY }, (_, i) => {
    const stop = document.createElement('i');
    stop.className = i + 1 < reached ? 'passed' : i + 1 === reached ? 'passed latest' : '';
    return stop;
  }));
  $('journey-text').textContent = reached === JOURNEY ? '這一段全部完成，進入下一段！' : `再過 ${JOURNEY - reached} 關，完成這一段`;
  celebrate($('fireworks'));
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
  else startLevel(store.frontier);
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
  openDialog({
    mood: 'menu',
    title: '設定',
    body: `第 ${game.level.number} 關・${TIERS[game.level.tier]}・還有 ${game.waiting()} 人\n道具用了 ${store.boosters} 次，現在過關拿 ${stars} 顆星`,
    toggles: [
      { label: () => (store.sound ? '音效：開' : '音效：關'), icon: () => svgIcon(ICONS.sound(store.sound)), on: () => store.sound, run: toggleSound },
      { label: () => (store.theme === 'dark' ? '外觀：深色' : '外觀：淺色'), icon: () => svgIcon(ICONS.theme(store.theme === 'dark')), on: () => true, run: toggleTheme },
      { label: () => `速度 ${store.speed} 倍`, icon: () => `<b>x${store.speed}</b>`, on: () => true, run: nextSpeed },
    ],
    actions: [{ label: '回主畫面', primary: true, run: screens.openHome }, { label: '選擇關卡', run: screens.openLevels }, { label: '重玩這關', run: restart }],
  });
}

function nextSpeed() {
  store.speed = (store.speed % TOP_SPEED) + 1;
  writeStore();
}

function isBusy() {
  return !scene.finished || scene.movers.length || scene.walkers.length || scene.leaving.length || scene.puffs.length || scene.confetti.length || scene.ripples.length;
}

function wake() {
  if (running || !scene || !renderer.ready || sideways.matches || screens.isOpen()) return;
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function letGo() {
  if (scene) scene.hold = null;
}

function frame(now) {
  if (sideways.matches || screens.isOpen()) {
    letGo();
    running = false;
    return;
  }
  const dt = Math.min(50, now - lastFrame);
  lastFrame = now;
  if (!$('overlay').hidden || scene.finished) letGo();
  if (scene.hold) scene.hold.age += dt;
  // An open dialog holds the game still.
  if ($('overlay').hidden || scene.finished) for (let i = 0; i < store.speed; i++) update(Math.max(0, dt));
  renderer.drawScene(scene);
  if (isBusy()) requestAnimationFrame(frame);
  else {
    running = false;
    if (!scene.finished) save();
  }
}

$('stage').addEventListener('pointerdown', (event) => {
  unlockAudio();
  // A second finger ends the hurry, whatever it touches.
  letGo();
  if (!scene || scene.finished) return;
  if (event.button > 0) return;
  const [x, y] = [event.clientX / view.zoom, event.clientY / view.zoom];
  scene.ripples.push({ x, y, age: 0, life: 620 });
  wake();
  const id = renderer.carAt(game, x, y, scene.beltTime);
  if (id >= 0) tapCar(id);
  else if (renderer.spareSlotAt(game, x, y)) tools['add-slot']();
  else if (scene.picking) setPicking(false);
  else if (event.isPrimary !== false && $('overlay').hidden && !renderer.bayAt(game, x, y)) scene.hold = { pointer: event.pointerId, x, y, age: 0 };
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
  const [x, y] = [event.clientX / view.zoom, event.clientY / view.zoom];
  const clickable = !scene.finished && (renderer.carAt(game, x, y, scene.beltTime) >= 0 || renderer.spareSlotAt(game, x, y));
  $('stage').style.cursor = clickable ? 'pointer' : '';
});
for (const [id, run] of Object.entries(tools)) {
  $(id).addEventListener('click', () => {
    unlockAudio();
    if (!scene.finished) run();
  });
}
$('menu').addEventListener('click', () => {
  unlockAudio();
  if (!scene.finished) openMenu();
});
$('dialog-close').addEventListener('click', closeDialog);
for (const [id, toggle] of [['home-sound', toggleSound], ['home-theme', toggleTheme]]) {
  $(id).addEventListener('click', () => {
    unlockAudio();
    toggle();
    screens.openHome();
  });
}
$('restart').addEventListener('click', () => {
  unlockAudio();
  if (scene.finished) return;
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
  if (document.hidden && scene && !scene.finished) save();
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
if (previewLevel) startLevel(previewLevel);
else {
  if (!resumeSavedBoard()) startLevel(store.number);
  screens.openHome();
  writeStore();
  offerLinkedBackup();
}

if ('serviceWorker' in navigator) {
  let updated = false;
  const wasInstalled = Boolean(navigator.serviceWorker.controller);
  const refresh = () => updated && document.body.dataset.screen === 'home' && $('overlay').hidden && location.reload();
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    updated = wasInstalled;
    refresh();
  });
  document.addEventListener('visibilitychange', () => document.hidden || refresh());
  if (location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
