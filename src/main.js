import { BASE_SLOTS, Game, LANES, MAX_SLOTS, STATUS } from './engine.js';
import { FEATURE_LEVELS, TIERS, generateLevel } from './generator.js';
import { carBox, freeDistance, garageBox } from './geometry.js';
import { shuffleCarColors } from './bots.js';
import { createRng } from './rng.js';
import { Renderer, SLOT_HEADING } from './render.js';
import { setSoundEnabled, sounds, unlockAudio } from './audio.js';

const SAVE_KEY = 'bus-sort-save-v1';
const BOARD_FORMAT = 3;
const ROW_TIME = 140;
const DRIVE_SPEED = 1.15;
const WALK_TIME = 380;
const WALK_STAGGER = 35;

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('stage'));
const previewLevel = Number(new URLSearchParams(location.search).get('level')) || 0;

const store = readSave();
let game = null;
let scene = null;
let lastFrame = 0;
let running = false;

function readSave() {
  const fresh = { number: 1, sound: true };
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
  scene = {
    game, time: 0, ringPhase: 0, entering: new Set(), roadOffset: 0, settled: false, nudges: new Map(), bumps: [], movers: [], walkers: [], confetti: [],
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
  const points = airlift
    ? [from, renderer.slotPose(result.slot, game.slots.length)]
    : renderer.driveRoute(from, result.slot, game.slots.length);
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  scene.movers.push({
    id, points, lengths, airlift, arriving: true, slot: result.slot,
    travelled: 0, total: lengths.reduce((a, b) => a + b, 0), fromScale: from.scale, pose: { ...from },
  });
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

function advanceMover(mover, dt) {
  mover.travelled += dt * (mover.airlift ? 0.6 : DRIVE_SPEED);
  if (mover.arriving) {
    const target = renderer.slotPose(mover.slot, game.slots.length);
    const last = mover.points.length - 1;
    mover.points[last] = target;
    if (!mover.airlift) mover.points[last - 1] = renderer.approach(target);
  }
  const progress = Math.min(1, mover.travelled / mover.total);
  let left = progress * mover.total;
  let index = 0;
  while (index < mover.lengths.length - 1 && left > mover.lengths[index]) left -= mover.lengths[index++];
  const a = mover.points[index];
  const b = mover.points[index + 1];
  const t = mover.lengths[index] ? Math.min(1, left / mover.lengths[index]) : 1;
  mover.pose.x = a.x + (b.x - a.x) * t;
  mover.pose.y = a.y + (b.y - a.y) * t;
  const reversing = !mover.arriving && index === 0;
  const wanted = mover.airlift || reversing ? SLOT_HEADING : Math.atan2(b.y - a.y, b.x - a.x);
  const turn = Math.atan2(Math.sin(wanted - mover.pose.heading), Math.cos(wanted - mover.pose.heading));
  if (mover.lengths[index] > 0.5) mover.pose.heading += turn * Math.min(1, dt / (mover.airlift ? 140 : 45));
  if (mover.arriving) {
    const endScale = renderer.slotPose(mover.slot, game.slots.length).scale;
    mover.pose.scale = mover.fromScale + (endScale - mover.fromScale) * progress;
  }
  return progress >= 1;
}

function departCar(id, slot) {
  const pose = renderer.slotPose(slot, game.slots.length);
  const back = renderer.approach(pose);
  const side = pose.x < renderer.width / 2 ? -60 : renderer.width + 60;
  const points = [pose, back, { x: side, y: back.y }];
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y));
  const wait = WALK_TIME + WALK_STAGGER * LANES;
  scene.movers.push({ id, points, lengths, travelled: -wait * DRIVE_SPEED, total: lengths[0] + lengths[1], pose: { ...pose } });
}

function turnRing() {
  const { boarded, entered } = game.turnRing();
  scene.entering = new Set(entered);
  scene.roadOffset += entered.length / LANES;
  for (const { id, slot, full, color, lane } of boarded) {
    const start = renderer.ringSpot(0, lane);
    scene.walkers.push({
      color, start, end: renderer.slotPose(slot, game.slots.length), t: (-lane * WALK_STAGGER) / WALK_TIME, x: start.x, y: start.y, size: 1,
    });
    if (lane % 2 === 0) sounds.board(game.filled[id] / game.capacity(id));
    if (full) {
      departCar(id, slot);
      sounds.full();
    }
  }
  if (boarded.length) {
    scene.settled = false;
    $('left').textContent = game.waiting();
  }
}

function advanceRing(dt) {
  scene.ringPhase += dt / ROW_TIME;
  while (scene.ringPhase >= 1) {
    scene.ringPhase -= 1;
    turnRing();
  }
  scene.roadOffset = Math.max(0, scene.roadOffset - dt / ROW_TIME);
}

function update(dt) {
  scene.time += dt;
  scene.movers = scene.movers.filter((mover) => {
    if (mover.travelled < 0) {
      mover.travelled = Math.min(0, mover.travelled + dt * DRIVE_SPEED);
      return true;
    }
    if (!advanceMover(mover, dt)) return true;
    if (mover.arriving) {
      game.arrive(mover.id);
      save();
    }
    return false;
  });
  advanceRing(dt);

  scene.walkers = scene.walkers.filter((w) => {
    w.t += dt / WALK_TIME;
    const t = Math.min(1, Math.max(0, w.t));
    w.x = w.start.x + (w.end.x - w.start.x) * t;
    w.y = w.start.y + (w.end.y - w.start.y) * t - Math.sin(t * Math.PI) * 9;
    w.size = 1 - 0.4 * t;
    return w.t < 1;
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
    return c.y < renderer.height + 20;
  });

  const calm = !scene.movers.length && !scene.walkers.length;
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
  for (let i = 0; i < 90; i++) {
    scene.confetti.push({
      x: Math.random() * renderer.width, y: -20 - Math.random() * 180, vx: (Math.random() - 0.5) * 0.12,
      vy: 0.1 + Math.random() * 0.15, spin: Math.random() * 6, turn: (Math.random() - 0.5) * 0.02, color: i % 8,
    });
  }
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
    scene.movers.length || scene.walkers.length || scene.bumps.length || scene.nudges.size || scene.confetti.length ||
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
  update(Math.max(0, dt));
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
if (previewLevel) startLevel(previewLevel);
else if (!resumeSavedBoard()) startLevel(store.number);

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
