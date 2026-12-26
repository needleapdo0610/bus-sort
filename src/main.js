import { BASE_SLOTS, Game, LANES, MAX_SLOTS, STATUS } from './engine.js';
import { TIERS, generateLevel, tierOf } from './generator.js';
import { CAR_TYPES, carBox, freeDistance, garageBox } from './geometry.js';
import { shuffleCarColors } from './bots.js';
import { createRng } from './rng.js';
import { carryIntoIcon, decodeProgress, mergeProgress, progressFromSafari, progressLink } from './backup.js';
import { createScreens, goalList, starText, starsFor } from './screens.js';
import { preventZoom } from './zoom.js';
import { ROAD_ROWS, Renderer, SLOT_HEADING, pointOn, smoothPath } from './render.js';
import { celebrate } from './fireworks.js';
import { setSoundEnabled, sounds, unlockAudio } from './audio.js';

const SAVE_KEY = 'bus-sort-save-v1';
const BOARD_FORMAT = 4;
const ROW_TIME = 240;
const HURRY_ROW_TIME = 120;
const QUIET_ROWS = 2;
const TOP_SPEED = 3;
const COMBO_TIME = 5000;
const FINALE_TIME = 750;
const STAR_DELAYS = [0.35, 0.6, 0.85];
const JOURNEY = 10;
const DRIVE_SPEED = 1.2;
const LAUNCH_TIME = 110;
const BRAKE_DISTANCE = 64;
const RUN_SPEED = 0.34;
const REVERSE_TIME = 260;
const PAUSE_TIME = 120;
const EXIT_ACCELERATION = 0.0034;
const SMOKE_GAP = 7;
const NOT_ENTERED = -1;
const LEAD_PASSED = -2;

const FEATURE_TIPS = {
  link: { found: ({ cars }) => cars.some((car) => car.linkedTo !== undefined), text: '連結車：兩台會一起開走，需要 2 個空車格' },
  lock: { found: ({ cars }) => cars.some((car) => car.lockedBy !== undefined), text: '上鎖的車：先開走帶同色鑰匙的車才能解鎖' },
  masks: { found: (level) => level.masks?.length > 0, text: '神秘乘客：走進輪盤後才會露出顏色' },
  ice: { found: ({ cars }) => cars.some((car) => car.ice), text: '冰凍車：每開走一台車，數字減 1，歸零才能開' },
  garage: { found: ({ garages }) => garages.length > 0, text: '車庫：門口的車開走，就會再開出下一台' },
  mystery: { found: ({ cars }) => cars.some((car) => car.mystery), text: '神秘車：前方清空後才會露出顏色' },
  twoRoads: { found: (level) => level.leftCount > 0, text: '左右都有人：左邊全部走完，右邊才會進場' },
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

function loadLevel(number) {
  const level = levelCache.get(number) ?? generateLevel(number);
  levelCache.clear();
  worker?.postMessage(number + 1);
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
  if (store.format !== BOARD_FORMAT || !store.level || !store.state) return false;
  try {
    begin(new Game(store.level, store.state));
  } catch {
    return false;
  }
  worker?.postMessage(store.number + 1);
  return true;
}

function begin(nextGame) {
  game = nextGame;
  game.settleTransit();
  const fresh = game.head === 0;
  scene = {
    game, time: 0, ringPhase: 0, entering: new Set(), roadSide: game.fromLeft() ? 'left' : 'right', roadOffset: fresh ? ROAD_ROWS : 0, runningIn: fresh, leadCell: NOT_ENTERED, quietRows: 0,
    settled: false, nudges: new Map(), bumps: [], movers: [], leaving: [], walkers: [], boarding: new Map(), puffs: [], confetti: [], shouts: [], combo: 0, lastFull: -Infinity,
    picking: false, hintCar: -1, finished: false, settles: new Map(), shoves: [],
  };
  setPicking(false);
  closeDialog();
  layout();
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
    scene.introduced = fresh;
    showTip(FEATURE_TIPS[fresh].text);
  }
}

function showTip(text) {
  $('tip').textContent = text;
  $('tip').hidden = false;
  if (game) layout();
}

const sideways = matchMedia('(orientation: landscape) and (max-height: 520px) and (pointer: coarse)');
const WIDE_ASPECT = 0.95;
const WIDE_SIZE = [820, 600];
const between = (low, value, high) => Math.min(high, Math.max(low, value));

// Phones keep one unit per pixel. Bigger windows enlarge everything together, and wide ones put the car park beside the road.
function measureScreen() {
  const width = innerWidth;
  const height = document.body.clientHeight;
  const wide = width > 560 && width / height >= WIDE_ASPECT;
  const zoom = wide ? between(0.5, Math.min(width / WIDE_SIZE[0], height / WIDE_SIZE[1]), 4) : Math.max(1, Math.min(width / 480, height / 800));
  const split = wide ? (width - between(400 * zoom, width - height, 560 * zoom)) / zoom : 0;
  const root = document.documentElement;
  root.classList.toggle('wide', wide);
  root.classList.toggle('roomy', wide || zoom > 1);
  root.style.setProperty('--zoom', zoom);
  const enlarge = (name, designWidth, designHeight) =>
    root.style.setProperty(name, wide ? between(0.5, Math.min(width / designWidth, height / designHeight), 3) : zoom);
  enlarge('--home-zoom', 860, 520);
  enlarge('--levels-zoom', 780, 610);
  enlarge('--card-zoom', 480, 700);
  enlarge('--win-zoom', 480, 820);
  root.style.setProperty('--column', `${width / zoom - split}px`);
  root.style.setProperty('--split', `${split * zoom}px`);
  return { width: width / zoom, height: height / zoom, zoom, split };
}
const calmMotion = matchMedia('(prefers-reduced-motion: reduce)');
const SETTLE_TIME = 600;
const SHOVE_TIME = 280;

// A short damped bounce on a parked bus: a full one when it lands, a small one per passenger boarding.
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
  const tip = $('tip');
  const { zoom } = view;
  const top = $('hud').getBoundingClientRect().bottom / zoom + 6;
  const underTip = !tip.hidden && !view.split;
  const bottom = (underTip ? tip : $('tools')).getBoundingClientRect().top / zoom - (underTip ? 4 : 0);
  renderer.layout({ ...view, top, bottom }, game.level);
  $('count').style.transform = `translate(${renderer.ring.cx * zoom}px, ${renderer.ring.cy * zoom}px) translate(-50%, -50%) scale(${zoom})`;
  wake();
}

function updateHud() {
  $('level').textContent = `第 ${game.level.number} 關`;
  const tier = $('tier');
  tier.textContent = TIERS[game.level.tier];
  tier.dataset.tier = game.level.tier;
  showWaiting();
  showLiveStars();
  $('add-slot').setAttribute('aria-disabled', game.slots.length >= MAX_SLOTS);
}

function showLiveStars() {
  const stars = starsFor(store.boosters);
  $('live-stars').textContent = starText(stars);
  $('live-stars').setAttribute('aria-label', `目前可拿 ${stars} 顆星`);
}

function showWaiting() {
  const left = game.waiting();
  $('left').textContent = left;
  $('progress').style.transform = `scaleX(${1 - left / game.level.queue.length})`;
}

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

function showSpeed() {
  const button = $('speed');
  button.textContent = `x${store.speed}`;
  button.dataset.speed = store.speed;
  button.setAttribute('aria-label', `速度 ${store.speed} 倍`);
}

function applyTheme() {
  document.documentElement.dataset.theme = renderer.theme = store.theme;
  document.querySelector('meta[name="theme-color"]').content = store.theme === 'dark' ? '#2c5a35' : '#b9dc3f';
  $('theme').setAttribute('aria-label', store.theme === 'dark' ? '切換成淺色' : '切換成深色');
}

function openDialog({ title, body, actions, mood = '', showGoals = false, goals }) {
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

function closeDialog() {
  $('overlay').hidden = true;
}

function tapCar(id) {
  const airlift = scene.picking;
  const result = game.dispatch(id, { airlift });
  if (!result.ok) return refuse(id, result.reason);
  if (airlift) {
    store.boosters += 1;
    showLiveStars();
  }
  setPicking(false);
  scene.hintCar = -1;
  scene.settled = false;
  if (scene.introduced) store.seen[scene.introduced] = true;
  sendOff(id, result.slot, airlift);
  if (result.follower) sendOff(result.follower.id, result.follower.slot, false);
  (airlift ? sounds.tool : sounds.drive)();
  save();
  wake();
}

function sendOff(id, slot, airlift) {
  const from = renderer.lotPose(game.level.cars[id]);
  scene.nudges.delete(id);
  scene.bumps = scene.bumps.filter((b) => b.id !== id);
  const mover = { id, airlift, slot, from, slotCount: 0, travelled: 0, age: 0, smoked: 0, pose: { ...from } };
  planRoute(mover);
  scene.movers.push(mover);
  if (!airlift) for (let i = 0; i < 6; i++) puff(from.x, from.y, { spread: 9, size: 6, life: 420 });
}

const REFUSALS = {
  full: '車格滿了，先載完人或加車格',
  pair: '連結車要一起停，需要 2 個空車格',
  linked: '連在一起的另一台車還出不去',
};

function refuse(id, reason) {
  if (reason === 'full' || reason === 'pair') return toast(REFUSALS[reason]);
  if (reason === 'linked') toast(REFUSALS.linked);
  if (reason === 'frozen') toast(`還凍著，再開走 ${game.iceLeft(id)} 台車才會融化`);
  if (reason === 'locked') {
    toast('這台車上鎖了，先開走帶鑰匙的車');
  }
  const car = game.level.cars[id];
  const obstacles = game.level.cars.filter((_, other) => other !== id && game.status[other] === STATUS.LOT).map((c) => carBox(c));
  obstacles.push(...game.level.garages.map((g) => garageBox(g)));
  const gap = reason !== 'blocked' ? 1 : freeDistance(car, obstacles);
  scene.bumps = scene.bumps.filter((b) => b.id !== id);
  const reach = Math.max(3, gap * renderer.scale);
  scene.bumps.push({ id, reach, t: 0 });
  if (reason === 'blocked' && !calmMotion.matches) {
    const hit = firstBlocker(id);
    if (hit >= 0) {
      const heading = (car.angle * Math.PI) / 180;
      scene.shoves = scene.shoves.filter((s) => s.id !== hit);
      scene.shoves.push({ id: hit, dx: Math.cos(heading), dy: Math.sin(heading), t: 0, delay: Math.min(420, 180 + reach) / 2 });
    }
  }
  sounds.bump();
  wake();
}

// The parked bus that a blocked bus bumps into: the nearest one ahead of it.
function firstBlocker(id) {
  const car = game.level.cars[id];
  const heading = (car.angle * Math.PI) / 180;
  let best = -1;
  let bestAhead = Infinity;
  for (const other of car.blockers) {
    if (game.status[other] !== STATUS.LOT) continue;
    const o = game.level.cars[other];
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
  if (on) toast('選一台車，直接吊到車格');
}

const tools = {
  'add-slot'() {
    if (!game.addSlot()) return toast(`車格最多 ${MAX_SLOTS} 個`);
    finishTool();
  },
  airlift() {
    if (scene.picking) return setPicking(false);
    if (!game.hasFreeSlot()) return toast('車格滿了，先加車格');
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

function puff(x, y, { spread = 4, size = 4, life = 460, rise = 0, above = false } = {}) {
  scene.puffs.push({
    x: x + (Math.random() - 0.5) * spread * 2, y: y + (Math.random() - 0.5) * spread * 2,
    r: size * (0.65 + Math.random() * 0.6), rise, above, age: 0, life: life * (0.8 + Math.random() * 0.4),
  });
}

function trailSmoke(vehicle, distance) {
  const { x, y, heading, scale } = vehicle.pose;
  const back = (CAR_TYPES[game.level.cars[vehicle.id].type].length * scale) / 2;
  for (vehicle.smoked += distance; vehicle.smoked > SMOKE_GAP; vehicle.smoked -= SMOKE_GAP) {
    puff(x - Math.cos(heading) * back, y - Math.sin(heading) * back);
  }
}

function planRoute(mover) {
  mover.slotCount = game.slots.length;
  const target = renderer.slotPose(mover.slot, mover.slotCount);
  const corners = mover.airlift ? [mover.from, target] : renderer.driveRoute(mover.from, mover.slot, mover.slotCount);
  const { path, length } = smoothPath(corners);
  const approach = renderer.approach(target);
  mover.path = path;
  mover.total = length;
  mover.lastLeg = mover.airlift ? 0 : Math.hypot(approach.x - target.x, approach.y - target.y);
}

function advanceMover(mover, dt) {
  if (mover.slotCount !== game.slots.length) planRoute(mover);
  mover.age += dt;
  const occupied = scene.leaving.some((other) => other.slot === mover.slot && other.t < REVERSE_TIME);
  const limit = occupied ? Math.max(mover.travelled, mover.total - mover.lastLeg - 60) : mover.total;
  // Pull away hard, cruise, then brake into the slot.
  const launch = Math.min(1, 0.55 + (0.45 * mover.age) / LAUNCH_TIME);
  const brake = Math.max(0.28, Math.min(1, (mover.total - mover.travelled) / BRAKE_DISTANCE) ** 0.7);
  const speed = mover.airlift ? 0.6 : DRIVE_SPEED * launch * brake;
  const before = mover.travelled;
  mover.travelled = Math.min(limit, before + dt * speed);
  const { x, y, heading } = pointOn(mover.path, mover.travelled);
  const wanted = mover.airlift ? SLOT_HEADING : heading;
  const turn = Math.atan2(Math.sin(wanted - mover.pose.heading), Math.cos(wanted - mover.pose.heading));
  mover.pose.heading += turn * Math.min(1, dt / (mover.airlift ? 140 : 30));
  // The body swings out a little in a turn and squats back when it brakes.
  const swing = mover.airlift || calmMotion.matches ? 0 : Math.max(-1, Math.min(1, turn * 1.6));
  mover.lean = (mover.lean ?? 0) + (swing - (mover.lean ?? 0)) * Math.min(1, dt / 70);
  mover.stretch = mover.airlift || calmMotion.matches ? 0 : Math.max(0, 1 - mover.age / 160) * 0.07 - (1 - brake) * 0.05;
  const progress = mover.travelled / mover.total;
  const endScale = renderer.slotPose(mover.slot, game.slots.length).scale;
  mover.pose.scale = mover.from.scale + (endScale - mover.from.scale) * progress;
  mover.pose.x = x;
  mover.pose.y = y;
  if (!mover.airlift) trailSmoke(mover, mover.travelled - before);
  return progress >= 1;
}

function burstConfetti(x, y, count, { reach = 1, rise = 0.05, size = 0.5 } = {}) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.03 + Math.random() * 0.13) * reach;
    scene.confetti.push({
      x, y, size, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - rise, spin: Math.random() * 6,
      turn: (Math.random() - 0.5) * 0.02, color: i % 8, life: 700 + Math.random() * 400 * reach,
    });
  }
}

function celebrateFullCar({ id, pose }) {
  const front = (CAR_TYPES.l.length * pose.scale) / 2;
  const x = pose.x + Math.cos(pose.heading) * front * 0.7;
  const y = pose.y + Math.sin(pose.heading) * front * 0.7;
  for (let i = 0; i < 9; i++) puff(x, y, { spread: 11, size: 11, life: 560, rise: 0.035, above: true });
  scene.combo = scene.time - scene.lastFull < COMBO_TIME ? scene.combo + 1 : 1;
  scene.lastFull = scene.time;
  store.bestCombo = Math.max(store.bestCombo, scene.combo);
  const heat = Math.min(scene.combo - 1, 4);
  burstConfetti(x, y, 30 + heat * 12, { reach: 1 + heat * 0.2 });
  scene.shouts.push({
    x: pose.x, y: pose.y, text: scene.combo > 1 ? `連發 x${scene.combo}` : '滿載！', size: 1 + heat * 0.12, color: game.colors[id], age: 0, life: 1100,
  });
  sounds.full(scene.combo);
  replay($('count'), 'cheer');
}

const easeInOut = (t) => t * t * (3 - 2 * t);

function advanceLeaving(car, dt) {
  const slot = renderer.slotPose(car.slot, game.slots.length);
  if (scene.boarding.get(car.id)) {
    Object.assign(car.pose, slot);
    return false;
  }
  if (car.t === 0) celebrateFullCar(car);
  car.t += dt;
  const corner = renderer.approach(slot);
  const rest = { x: corner.x - CAR_TYPES.l.length * slot.scale * 0.3, y: corner.y };
  const t = easeInOut(Math.min(1, car.t / REVERSE_TIME));
  const before = car.pose.x;
  car.pose.x = (1 - t) ** 2 * slot.x + 2 * t * (1 - t) * corner.x + t * t * rest.x;
  car.pose.y = (1 - t) ** 2 * slot.y + 2 * t * (1 - t) * corner.y + t * t * rest.y;
  car.pose.heading = SLOT_HEADING * (1 - t);
  const driving = Math.max(0, car.t - REVERSE_TIME - PAUSE_TIME);
  car.pose.x += 0.5 * EXIT_ACCELERATION * driving * driving;
  trailSmoke(car, driving ? car.pose.x - before : dt * 0.12);
  return car.pose.x > renderer.width + 60;
}

function turnRing() {
  const { boarded, entered, left } = game.turnRing();
  if (entered.length) {
    const side = left ? 'left' : 'right';
    if (side !== scene.roadSide) scene.roadOffset = 0;
    scene.roadSide = side;
  }
  scene.entering = new Set(entered);
  scene.quietRows = boarded.length ? 0 : scene.quietRows + 1;
  scene.roadOffset += entered.length / LANES;
  if (scene.runningIn && scene.leadCell === NOT_ENTERED) scene.leadCell = entered[1] ?? NOT_ENTERED;
  for (const { id, slot, full, color, lane } of boarded) {
    const route = renderer.boardingRoute(lane, slot, game.slots.length);
    route.via.x += (Math.random() - 0.5) * 34;
    route.via.y += (Math.random() - 0.5) * 22;
    const distance = Math.hypot(route.end.x - route.start.x, route.end.y - route.start.y);
    const duration = Math.max(300, distance / RUN_SPEED);
    scene.walkers.push({ id, color, ...route, duration, seed: lane, t: (-lane * ROW_TIME) / LANES / duration, x: route.start.x, y: route.start.y });
    scene.boarding.set(id, (scene.boarding.get(id) ?? 0) + 1);
    if (full) scene.leaving.push({ id, slot, t: 0, smoked: 0, pose: { ...renderer.slotPose(slot, game.slots.length) } });
  }
  if (scene.leadCell >= 0 && Math.floor(scene.leadCell / LANES) === game.exitRow) scene.leadCell = LEAD_PASSED;
  if (scene.runningIn && (boarded.length || !game.canEnter())) {
    scene.runningIn = false;
    scene.leadCell = LEAD_PASSED;
  }
  if (boarded.length) {
    scene.settled = false;
    showWaiting();
  }
}

function advanceWalker(walker, dt) {
  walker.t += dt / walker.duration;
  const t = Math.min(1, Math.max(0, walker.t));
  const { start, via, end } = walker;
  walker.x = (1 - t) ** 2 * start.x + 2 * t * (1 - t) * via.x + t * t * end.x;
  walker.y = (1 - t) ** 2 * start.y + 2 * t * (1 - t) * via.y + t * t * end.y - Math.abs(Math.sin(t * Math.PI * 2)) * 5;
  walker.lean = t > 0 ? Math.max(-0.28, Math.min(0.28, (end.x - start.x) / 200)) : 0;
  const sinking = Math.max(0, (t - 0.86) / 0.14);
  walker.size = 1 - 0.35 * sinking;
  walker.alpha = 1 - 0.75 * sinking;
  if (walker.t < 1) return true;
  scene.boarding.set(walker.id, scene.boarding.get(walker.id) - 1);
  settle(walker.id, 0.35);
  sounds.board(game.filled[walker.id] / game.capacity(walker.id));
  return false;
}

function advanceRing(dt) {
  const someoneComing = scene.quietRows >= QUIET_ROWS && (game.canBoard() || game.canEnter());
  const rowTime = scene.runningIn || someoneComing ? HURRY_ROW_TIME : ROW_TIME;
  const marching = scene.roadOffset;
  scene.roadOffset = Math.max(0, marching - dt / rowTime);
  if (scene.runningIn && scene.leadCell === NOT_ENTERED && marching > 0) return;
  scene.ringPhase += dt / rowTime;
  while (scene.ringPhase >= 1) {
    scene.ringPhase -= 1;
    turnRing();
  }
}

function update(dt) {
  scene.time += dt;
  scene.movers = scene.movers.filter((mover) => {
    if (!advanceMover(mover, dt)) return true;
    game.arrive(mover.id);
    settle(mover.id, 1);
    save();
    return false;
  });
  advanceRing(dt);
  scene.walkers = scene.walkers.filter((walker) => advanceWalker(walker, dt));
  scene.leaving = scene.leaving.filter((car) => !advanceLeaving(car, dt));
  scene.puffs = scene.puffs.filter((p) => {
    p.age += dt;
    p.y -= p.rise * dt;
    return p.age < p.life;
  });
  scene.shouts = scene.shouts.filter((shout) => (shout.age += dt) < shout.life);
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
    c.vy += dt * 0.0006;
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
  for (const x of [0.12, 0.5, 0.88]) burstConfetti(renderer.width * x, renderer.lane, 45, { reach: 2.6, rise: 0.28, size: 1.1 });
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

const restart = () => startLevel(game.level.number, { restart: true });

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

function openMenu() {
  const label = store.sound ? '關閉音效' : '開啟音效';
  openDialog({
    title: '選單',
    body: `第 ${game.level.number} 關・道具已用 ${store.boosters} 次`,
    showGoals: true,
    goals: store.boosters,
    actions: [
      { label: '繼續玩', primary: true },
      { label: '重玩這關', run: restart },
      { label: '選擇關卡', run: screens.openLevels },
      { label: '回主畫面', run: screens.openHome },
      {
        label,
        run: toggleSound,
      },
    ],
  });
}

function isBusy() {
  return (
    scene.movers.length || scene.walkers.length || scene.leaving.length || scene.puffs.length || scene.bumps.length || scene.nudges.size || scene.confetti.length || scene.shouts.length || scene.settles.size || scene.shoves.length ||
    scene.picking || scene.hintCar >= 0 || game.waiting() > 0
  );
}

function wake() {
  if (running || !scene || !renderer.background || sideways.matches || screens.isOpen()) return;
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function frame(now) {
  if (sideways.matches || screens.isOpen()) {
    running = false;
    return;
  }
  const dt = Math.min(50, now - lastFrame);
  lastFrame = now;
  for (let i = 0; i < store.speed; i++) update(Math.max(0, dt));
  renderer.drawScene(scene);
  if (isBusy()) requestAnimationFrame(frame);
  else {
    running = false;
    if (!scene.finished) save();
  }
}

$('stage').addEventListener('pointerdown', (event) => {
  unlockAudio();
  if (!scene || scene.finished) return;
  if (event.button > 0) return;
  const [x, y] = [event.clientX / view.zoom, event.clientY / view.zoom];
  const id = renderer.carAt(game, x, y);
  if (id >= 0) tapCar(id);
  else if (renderer.spareSlotAt(game, x, y)) tools['add-slot']();
  else if (scene.picking) setPicking(false);
});
$('stage').addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse' || !scene || !view) return;
  const [x, y] = [event.clientX / view.zoom, event.clientY / view.zoom];
  const clickable = !scene.finished && (renderer.carAt(game, x, y) >= 0 || renderer.spareSlotAt(game, x, y));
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
$('speed').addEventListener('click', () => {
  unlockAudio();
  store.speed = (store.speed % TOP_SPEED) + 1;
  showSpeed();
  writeStore();
});
$('theme').addEventListener('click', () => {
  unlockAudio();
  toggleTheme();
});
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
  layout();
  // Buses on the move finish their drive on the new layout.
  for (const mover of scene?.movers ?? []) {
    const share = mover.travelled / mover.total;
    mover.from = renderer.lotPose(game.level.cars[mover.id]);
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
showSpeed();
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
