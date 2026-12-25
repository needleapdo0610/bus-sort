import { BASE_SLOTS, Game, LANES, MAX_SLOTS, STATUS } from './engine.js';
import { FEATURE_LEVELS, TIERS, generateLevel } from './generator.js';
import { CAR_TYPES, carBox, freeDistance, garageBox } from './geometry.js';
import { shuffleCarColors } from './bots.js';
import { createRng } from './rng.js';
import { ROAD_ROWS, Renderer, SLOT_HEADING, pointOn, smoothPath } from './render.js';
import { celebrate } from './fireworks.js';
import { setSoundEnabled, sounds, unlockAudio } from './audio.js';

const SAVE_KEY = 'bus-sort-save-v1';
const BOARD_FORMAT = 4;
const ROW_TIME = 140;
const HURRY_ROW_TIME = 65;
const QUIET_ROWS = 2;
const TOP_SPEED = 3;
const DRIVE_SPEED = 1.05;
const RUN_SPEED = 0.34;
const REVERSE_TIME = 260;
const PAUSE_TIME = 120;
const EXIT_ACCELERATION = 0.0034;
const SMOKE_GAP = 7;
const NOT_ENTERED = -1;
const LEAD_PASSED = -2;

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('stage'));
const previewLevel = Number(new URLSearchParams(location.search).get('level')) || 0;

const store = readSave();
let game = null;
let scene = null;
let lastFrame = 0;
let running = false;

function readSave() {
  const fresh = { number: 1, sound: true, speed: 1 };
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

function startLevel(number, { restart = false } = {}) {
  const level = restart ? game.level : loadLevel(number);
  store.number = number;
  begin(new Game(level));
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
    game, time: 0, ringPhase: 0, entering: new Set(), roadOffset: fresh ? ROAD_ROWS : 0, runningIn: fresh, leadCell: NOT_ENTERED, quietRows: 0,
    settled: false, nudges: new Map(), bumps: [], movers: [], leaving: [], walkers: [], boarding: new Map(), puffs: [], confetti: [],
    picking: false, hintCar: -1, finished: false, stuckShown: false,
  };
  setPicking(false);
  closeDialog();
  layout();
  updateHud();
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
  else if (number === FEATURE_LEVELS.mystery) showTip('神秘車：前方清空後才會露出顏色');
  else if (number === FEATURE_LEVELS.garage) showTip('車庫：門口的車開走，就會再開出下一台');
  else if (number === FEATURE_LEVELS.lock) showTip('上鎖的車：先開走帶同色鑰匙的車才能解鎖');
}

function showTip(text) {
  $('tip').textContent = text;
  $('tip').hidden = false;
  if (game) layout();
}

const sideways = matchMedia('(orientation: landscape) and (max-height: 520px)');

function layout() {
  if (!game || sideways.matches) return;
  const tip = $('tip');
  const top = (tip.hidden ? $('hud') : tip).getBoundingClientRect().bottom + 14;
  renderer.layout(
    { width: innerWidth, height: innerHeight, top, bottom: $('tools').getBoundingClientRect().top },
    game.level,
  );
  $('count').style.transform = `translate(${renderer.ring.cx}px, ${renderer.ring.cy}px) translate(-50%, -50%)`;
  wake();
}

function updateHud() {
  $('level').textContent = `第 ${game.level.number} 關`;
  const tier = $('tier');
  tier.textContent = TIERS[game.level.tier];
  tier.dataset.tier = game.level.tier;
  $('left').textContent = game.waiting();
  $('add-slot').disabled = game.slots.length >= MAX_SLOTS;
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

function openDialog({ title, body, actions, mood = '' }) {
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
  const from = renderer.lotPose(game.level.cars[id]);
  const result = game.dispatch(id, { airlift });
  if (!result.ok) return refuse(id, result.reason);
  setPicking(false);
  scene.hintCar = -1;
  scene.stuckShown = false;
  scene.settled = false;
  scene.nudges.delete(id);
  scene.bumps = scene.bumps.filter((b) => b.id !== id);
  const mover = { id, airlift, slot: result.slot, from, slotCount: 0, travelled: 0, age: 0, smoked: 0, pose: { ...from } };
  planRoute(mover);
  scene.movers.push(mover);
  if (!airlift) for (let i = 0; i < 6; i++) puff(from.x, from.y, { spread: 9, size: 6, life: 420 });
  (airlift ? sounds.tool : sounds.drive)();
  save();
  wake();
}

function refuse(id, reason) {
  if (reason === 'full') return toast('車格滿了，先載完人或加車格');
  if (reason === 'locked') {
    toast('這台車上鎖了，先開走帶鑰匙的車');
  }
  const car = game.level.cars[id];
  const obstacles = game.level.cars.filter((_, other) => other !== id && game.status[other] === STATUS.LOT).map((c) => carBox(c));
  obstacles.push(...game.level.garages.map((g) => garageBox(g)));
  const gap = reason === 'locked' ? 1 : freeDistance(car, obstacles);
  scene.bumps = scene.bumps.filter((b) => b.id !== id);
  scene.bumps.push({ id, reach: Math.max(3, gap * renderer.scale), t: 0 });
  sounds.bump();
  wake();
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
  scene.stuckShown = false;
  scene.settled = false;
  scene.hintCar = -1;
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
  const speed = mover.airlift ? 0.6 : DRIVE_SPEED * Math.min(1, 0.4 + mover.age / 200);
  const occupied = scene.leaving.some((other) => other.slot === mover.slot && other.t < REVERSE_TIME);
  const limit = occupied ? Math.max(mover.travelled, mover.total - mover.lastLeg - 60) : mover.total;
  const before = mover.travelled;
  mover.travelled = Math.min(limit, before + dt * speed);
  const { x, y, heading } = pointOn(mover.path, mover.travelled);
  const wanted = mover.airlift ? SLOT_HEADING : heading;
  const turn = Math.atan2(Math.sin(wanted - mover.pose.heading), Math.cos(wanted - mover.pose.heading));
  mover.pose.heading += turn * Math.min(1, dt / (mover.airlift ? 140 : 30));
  const progress = mover.travelled / mover.total;
  const endScale = renderer.slotPose(mover.slot, game.slots.length).scale;
  mover.pose.scale = mover.from.scale + (endScale - mover.from.scale) * progress;
  mover.pose.x = x;
  mover.pose.y = y;
  if (!mover.airlift) trailSmoke(mover, mover.travelled - before);
  return progress >= 1;
}

function celebrateFullCar({ pose }) {
  const front = (CAR_TYPES.l.length * pose.scale) / 2;
  const x = pose.x + Math.cos(pose.heading) * front * 0.7;
  const y = pose.y + Math.sin(pose.heading) * front * 0.7;
  for (let i = 0; i < 9; i++) puff(x, y, { spread: 11, size: 11, life: 560, rise: 0.035, above: true });
  for (let i = 0; i < 30; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.03 + Math.random() * 0.13;
    scene.confetti.push({
      x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.05, spin: Math.random() * 6,
      turn: (Math.random() - 0.5) * 0.02, color: i % 8, life: 700 + Math.random() * 400,
    });
  }
  sounds.full();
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
  const { boarded, entered } = game.turnRing();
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
    $('left').textContent = game.waiting();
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
  else if (calm && !scene.finished && !scene.stuckShown && game.isStuck()) showStuck();
}

function finishLevel() {
  scene.finished = true;
  sounds.win();
  const { number, tier } = game.level;
  store.number = number + 1;
  store.level = store.state = undefined;
  writeStore();
  openDialog({
    mood: 'win',
    title: '過關！',
    body: `第 ${number} 關（${TIERS[tier]}）完成，所有乘客都上車了`,
    actions: [{ label: '下一關', primary: true, run: () => startLevel(number + 1) }],
  });
  celebrate($('fireworks'));
}

function showStuck() {
  scene.stuckShown = true;
  save();
  sounds.stuck();
  const actions = [];
  if (game.slots.length < MAX_SLOTS) actions.push({ label: '加一個車格', primary: true, run: tools['add-slot'] });
  actions.push({ label: '乘客排序', primary: !actions.length, run: tools.sort });
  actions.push({ label: '重玩這關', run: restart }, { label: '先看看場面' });
  openDialog({ mood: 'stuck', title: '車格塞滿了', body: '輪盤上沒有人能搭現在的車', actions });
}

const restart = () => startLevel(game.level.number, { restart: true });

function openMenu() {
  const label = store.sound ? '關閉音效' : '開啟音效';
  openDialog({
    title: '選單',
    body: `第 ${game.level.number} 關`,
    actions: [
      { label: '繼續玩', primary: true },
      { label: '重玩這關', run: restart },
      {
        label,
        run() {
          store.sound = !store.sound;
          setSoundEnabled(store.sound);
          save();
        },
      },
    ],
  });
}

function isBusy() {
  return (
    scene.movers.length || scene.walkers.length || scene.leaving.length || scene.puffs.length || scene.bumps.length || scene.nudges.size || scene.confetti.length ||
    scene.picking || scene.hintCar >= 0 || game.waiting() > 0
  );
}

function wake() {
  if (running || !scene || !renderer.background || sideways.matches) return;
  running = true;
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

function frame(now) {
  if (sideways.matches) {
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
  const id = renderer.carAt(game, event.clientX, event.clientY);
  if (id >= 0) tapCar(id);
  else if (renderer.spareSlotAt(game, event.clientX, event.clientY)) tools['add-slot']();
  else if (scene.picking) setPicking(false);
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
$('restart').addEventListener('click', () => {
  unlockAudio();
  if (scene.finished) return;
  openDialog({ title: '重玩這關？', body: '這關會從頭開始', actions: [{ label: '重玩', primary: true, run: restart }, { label: '繼續玩' }] });
});
addEventListener('resize', layout);
document.addEventListener('visibilitychange', () => {
  if (document.hidden && scene && !scene.finished) save();
});

setSoundEnabled(store.sound);
if (![1, 2, TOP_SPEED].includes(store.speed)) store.speed = 1;
showSpeed();
if (previewLevel) startLevel(previewLevel);
else if (!resumeSavedBoard()) startLevel(store.number);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
