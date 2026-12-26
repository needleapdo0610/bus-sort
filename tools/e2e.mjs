import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:8137/';
const shots = process.argv[3];
const profile = mkdtempSync(join(tmpdir(), 'bus-sort-e2e-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--mute-audio',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });
const endpoint = await new Promise((resolve) => {
  let log = '';
  chrome.stderr.on('data', (d) => {
    log += d;
    const match = log.match(/ws:\/\/\S+/);
    if (match) resolve(match[0]);
  });
});
const socket = new WebSocket(endpoint);
await new Promise((resolve) => (socket.onopen = resolve));
let nextId = 0;
const pending = new Map();
const listeners = [];
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (!message.id) return listeners.forEach((l) => l(message));
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  message.error ? reject(new Error(message.error.message)) : resolve(message.result);
};
const send = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    pending.set(++nextId, { resolve, reject });
    socket.send(JSON.stringify({ id: nextId, method, params, sessionId }));
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPage(path, [width, height] = [390, 844], prepare = '') {
  const { browserContextId } = await send('Target.createBrowserContext');
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId, newWindow: true });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const errors = [];
  listeners.push((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error');
  });
  const call = (method, params) => send(method, params, sessionId);
  await call('Runtime.enable');
  await call('Page.enable');
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  const evaluate = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const go = async (target, { enter = true } = {}) => {
    await call('Page.navigate', { url: new URL(target, base).href });
    for (let i = 0; i < 100; i++) {
      await sleep(100);
      if (await evaluate(`!!document.getElementById('level')?.textContent`).catch(() => false)) {
        if (enter) await evaluate(`document.getElementById('home').hidden || document.getElementById('play').click()`);
        return;
      }
    }
    throw new Error(`page did not start: ${target}`);
  };
  const click = async (x, y) => {
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const clickOn = async (selector) => {
    const [x, y] = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await click(x, y);
  };
  const shot = async (name) => {
    if (!shots) return;
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'));
  };
  if (prepare) {
    await go('style.css').catch(() => {});
    await evaluate(prepare);
  }
  await go(path);
  return { call, evaluate, go, click, clickOn, shot, errors };
}

const check = (condition, message) => {
  if (!condition) throw new Error(message);
};
const seed = (number) => `localStorage.setItem('bus-sort-save-v1', JSON.stringify({ number: ${number}, sound: false }))`;
const HELPERS = `(async () => {
  const { Renderer } = await import('./src/render.js');
  const { Game } = await import('./src/engine.js');
  const $ = (id) => document.getElementById(id);
  window.look = () => {
    const saved = JSON.parse(localStorage.getItem('bus-sort-save-v1'));
    const game = new Game(saved.level, saved.state);
    const mirror = new Renderer(document.createElement('canvas'));
    const top = ($('tip').hidden ? $('hud') : $('tip')).getBoundingClientRect().bottom + 14;
    mirror.layout({ width: innerWidth, height: innerHeight, top, bottom: $('tools').getBoundingClientRect().top }, saved.level);
    const at = (id) => { const p = mirror.lotPose(saved.level.cars[id]); return [p.x, p.y]; };
    return { status: game.status, colors: game.colors, slots: game.slots, left: game.waiting(), ring: game.ring, spare: (({ x, y }) => [x, y])(mirror.slotCenter(game.slots.length, game.slots.length)),
      stuck: game.isStuck(), movable: game.departures().map((id) => [id, ...at(id)]),
      blocked: game.status.flatMap((s, id) => s === 1 && !game.canMove(id) ? [[id, ...at(id)]] : []) };
  };
})()`;

async function solves(number, size) {
  const page = await openPage(`./?level=${number}`, size, `localStorage.setItem('bus-sort-save-v1', JSON.stringify({ number: ${number}, speed: 3, sound: false }))`);
  if (shots) await sleep(4500);
  await page.shot(`level-${number}-${size?.join('x') ?? 'default'}`);
  const result = await page.evaluate(`import('./tools/autoplay.js').then((m) => m.autoplay(${number}))`);
  check(result.won, JSON.stringify(result));
  check(!page.errors.length, page.errors.join('\n'));
  return `${result.cars} cars`;
}

async function stuckAndBoosters() {
  const page = await openPage('./', undefined, seed(100));
  await page.evaluate(HELPERS);
  const look = () => page.evaluate('look()');
  const start = await look();

  const [blockedId, bx, by] = start.blocked[0];
  await page.click(bx, by);
  await sleep(700);
  check((await look()).status[blockedId] === 1, 'blocked car left the lot');

  await page.clickOn('#shuffle');
  await sleep(300);
  check(JSON.stringify((await look()).colors) !== JSON.stringify(start.colors), 'shuffle changed nothing');

  await page.clickOn('#airlift');
  const [liftId, lx, ly] = (await look()).blocked[0];
  await page.click(lx, ly);
  await sleep(300);
  await page.shot('airlift');
  await sleep(2500);
  check((await look()).status[liftId] >= 3, 'airlifted car did not arrive');

  const dialogOpen = () => page.evaluate(`!document.getElementById('overlay').hidden && document.getElementById('dialog-title').textContent`);
  for (let i = 0; i < 60 && !(await look()).stuck; i++) {
    const s = await look();
    if (!s.slots.includes(-1)) { await sleep(500); continue; }
    const onRing = ([id]) => s.ring.filter((color) => color === s.colors[id]).length;
    const pick = s.movable.sort((a, b) => onRing(a) - onRing(b))[0];
    await page.click(pick[1], pick[2]);
    await sleep(1800);
  }
  check((await look()).stuck, 'never got stuck');
  await sleep(1500);
  check((await dialogOpen()) === false, 'a dialog interrupted a stuck game');
  await page.shot('stuck');

  await page.go('./');
  await page.evaluate(HELPERS);
  await sleep(500);
  check((await look()).stuck && (await dialogOpen()) === false, 'stuck state lost or dialog shown after reopening');
  await page.clickOn('#add-slot');
  await sleep(400);
  check((await look()).slots.length === 5, 'add slot failed');
  const beforeSort = (await look()).left;
  await page.clickOn('#sort');
  for (let i = 0; i < 60 && (await look()).slots.some((id) => id >= 0); i++) await sleep(500);
  await sleep(1500);
  const after = await look();
  check(after.left < beforeSort && after.slots.every((id) => id < 0), 'sorted passengers did not empty the slots');
  await page.shot('after-sort');
  const shownProgress = await page.evaluate(`Number(document.getElementById('progress').style.transform.match(/[\\d.]+/)[0])`);
  check(Math.abs(shownProgress - (1 - after.left / start.left)) < 0.001, `progress bar shows ${shownProgress} after sorting`);

  await page.go('./');
  await page.evaluate(HELPERS);
  const resumed = await look();
  check(resumed.left === after.left && resumed.slots.length === 5, 'progress lost after reopening');
  const boosters = () => page.evaluate(`JSON.parse(localStorage.getItem('bus-sort-save-v1')).boosters`);
  check((await boosters()) === 4, 'booster count lost after reopening');

  await page.clickOn('#menu');
  await page.shot('menu');
  await page.clickOn('#dialog-actions button:nth-child(2)');
  await sleep(300);
  const restarted = await look();
  check(restarted.left === start.left && JSON.stringify(restarted.colors) === JSON.stringify(start.colors), 'restart is not the original level');
  check((await boosters()) === 0, 'restart kept the booster count');
  check(!page.errors.length, page.errors.join('\n'));
}

async function nextLevel() {
  const page = await openPage('./');
  await page.evaluate(`import('./tools/autoplay.js').then((m) => m.autoplay(1))`);
  check((await page.evaluate(`document.querySelectorAll('#stars .earned').length`)) === 3, 'a win without boosters should earn 3 stars');
  await page.shot('win');
  await page.clickOn('#dialog-actions button');
  await sleep(300);
  check((await page.evaluate(`document.getElementById('level').textContent`)) === '第 2 關', 'did not advance');
  await page.go('./');
  check((await page.evaluate(`document.getElementById('level').textContent`)) === '第 2 關', 'level not saved');
  check(!page.errors.length, page.errors.join('\n'));
}

async function speedButton() {
  const page = await openPage('./', undefined, seed(24));
  await page.evaluate(HELPERS);
  const label = () => page.evaluate(`document.getElementById('speed').textContent`);
  const driveTime = async () => {
    const [id, x, y] = (await page.evaluate('look()')).movable[0];
    await page.click(x, y);
    return page.evaluate(`(async () => { const start = performance.now(); while (look().status[${id}] < 3) await new Promise((r) => setTimeout(r, 5)); return performance.now() - start; })()`);
  };
  const restart = async () => {
    await page.evaluate(`document.getElementById('restart').click()`);
    await page.clickOn('#dialog-actions button:nth-child(1)');
    await sleep(300);
  };
  check((await label()) === 'x1', 'speed should start at x1');
  const normal = await driveTime();
  for (const expected of ['x2', 'x3']) {
    await page.clickOn('#speed');
    check((await label()) === expected, `speed did not become ${expected}`);
  }
  await restart();
  const fast = await driveTime();
  check(fast < normal * 0.6, `x3 took ${fast} ms, x1 took ${normal} ms`);
  await page.go('./');
  check((await label()) === 'x3', 'speed was not saved');
  await page.clickOn('#speed');
  check((await label()) === 'x1', 'speed did not wrap to x1');
  check(!page.errors.length, page.errors.join('\n'));
}

async function homeAndLevels() {
  const page = await openPage('./', undefined, `localStorage.setItem('bus-sort-save-v1', JSON.stringify({ number: 24, sound: false, stars: { 3: 2 } }))`);
  const text = (id) => page.evaluate(`document.getElementById('${id}').textContent`);
  const saved = () => page.evaluate(`JSON.parse(localStorage.getItem('bus-sort-save-v1'))`);
  await page.go('./', { enter: false });
  await page.shot('home');
  check((await text('play-number')) === '第 24 關', 'home does not show the current level');
  check((await text('home-stars')) === '★ 2', 'home does not show the star total');
  const before = await page.evaluate(`document.getElementById('left').textContent`);
  await sleep(600);
  check((await page.evaluate(`document.getElementById('left').textContent`)) === before, 'the game runs behind the home screen');

  await page.clickOn('#choose');
  await sleep(200);
  await page.shot('levels');
  check((await text('page-name')) === '21–40', 'level list does not open at the current level');
  await page.clickOn('#page-back');
  await page.clickOn('#level-grid button:nth-child(3)');
  await sleep(300);
  await page.shot('level-card');
  check((await text('dialog-title')) === '第 3 關' && (await text('dialog-body')).includes('★★☆'), 'level card does not show the best result');
  check((await page.evaluate(`document.querySelectorAll('#goals li').length`)) === 3, 'star conditions are missing');
  await page.clickOn('#dialog-actions .primary');
  await sleep(300);
  check((await text('level')) === '第 3 關' && (await text('live-stars')) === '★★★', 'picked level did not start');
  const result = await page.evaluate(`import('./tools/autoplay.js').then((m) => m.autoplay(3))`);
  check(result.won, JSON.stringify(result));
  const after = await saved();
  check(after.stars[3] === 3 && after.frontier === 24 && after.number === 4, `after replay: ${JSON.stringify([after.stars, after.frontier, after.number])}`);

  await page.clickOn('#dialog-actions button:nth-child(3)');
  await page.evaluate(`document.getElementById('jump-number').value = '777'`);
  await page.clickOn('#jump button');
  await sleep(300);
  check((await text('dialog-title')) === '第 777 關', 'jump did not open the level');
  await page.clickOn('#dialog-actions .primary');
  await sleep(1200);
  check((await text('level')) === '第 777 關', 'jumped level did not start');
  await page.clickOn('#add-slot');
  check((await text('live-stars')) === '★★☆', 'live stars ignore boosters');
  await page.go('./', { enter: false });
  check((await text('newest')) === '最新進度：第 24 關', 'newest level is lost after a jump');
  check(!page.errors.length, page.errors.join('\n'));
}

async function backups() {
  const old = await openPage('./', undefined, seed(12));
  await old.go('./', { enter: false });
  const text = (page, id) => page.evaluate(`document.getElementById('${id}').textContent`);
  check((await text(old, 'play-number')) === '第 12 關', 'a save from the first release was not kept');

  const page = await openPage('./', undefined, `localStorage.setItem('bus-sort-save-v1', JSON.stringify({ number: 24, sound: false, stars: { 3: 2, 4: 3 } }))`);
  await page.go('./', { enter: false });
  await page.evaluate(`Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.copied = t; } } })`);
  await page.clickOn('#backup');
  await sleep(300);
  await page.shot('backup');
  await page.clickOn('#dialog-actions .primary');
  await sleep(200);
  const link = await page.evaluate('copied');
  check(link.endsWith('#progress=24.3-23'), `backup link: ${link}`);

  const saved = (target) => target.evaluate(`JSON.parse(localStorage.getItem('bus-sort-save-v1'))`);
  const pasted = await openPage('./');
  await pasted.go('./', { enter: false });
  await pasted.evaluate(`window.prompt = () => 'my backup: ${link}'`);
  await pasted.clickOn('#backup');
  await pasted.clickOn('#dialog-actions button:nth-child(2)');
  await sleep(200);
  await pasted.shot('restore');
  await pasted.clickOn('#dialog-actions .primary');
  await sleep(1500);
  const after = await saved(pasted);
  check(after.frontier === 24 && after.number === 24 && after.stars[4] === 3, `after restore: ${JSON.stringify([after.frontier, after.number, after.stars])}`);
  check((await text(pasted, 'play-number')) === '第 24 關', 'home does not show the restored level');

  const opened = await openPage('./');
  await opened.go('about:blank').catch(() => {});
  await opened.go(new URL(link).hash.replace(/^/, './'), { enter: false });
  check((await text(opened, 'dialog-title')) === '還原進度？' && !(await opened.evaluate('location.hash')), 'opening a backup link does not offer to restore it');
  await opened.clickOn('#dialog-actions button:nth-child(2)');
  check((await saved(opened)).frontier === 1, 'a declined backup was restored');

  const standalone = (value) => ({ source: `Object.defineProperty(Navigator.prototype, 'standalone', { get: () => ${value} })` });
  const safari = await openPage('./', undefined, seed(24));
  await safari.call('Page.addScriptToEvaluateOnNewDocument', standalone(false));
  await safari.go('./');
  await sleep(400);
  const cookie = await safari.evaluate('document.cookie');
  check(cookie === 'progress=24', `cookie for a new icon: ${cookie}`);
  const icon = await openPage('./');
  await icon.evaluate(`localStorage.clear(); document.cookie = 'progress=24.3-23; path=' + location.pathname`);
  await icon.call('Page.addScriptToEvaluateOnNewDocument', standalone(true));
  await icon.go('./', { enter: false });
  check((await text(icon, 'play-number')) === '第 24 關' && (await text(icon, 'home-stars')) === '★ 5', 'a new icon did not take over the progress');
  for (const each of [old, page, pasted, opened, safari, icon]) check(!each.errors.length, each.errors.join('\n'));
}

async function heldVehicles() {
  for (const [number, reason, hint] of [[17, 'frozen', '還凍著'], [31, 'linked', '連在一起']]) {
    const page = await openPage(`./?level=${number}`);
    const at = await page.evaluate(`(async () => {
      const { generateLevel } = await import('./src/generator.js');
      const { Game } = await import('./src/engine.js');
      const { Renderer } = await import('./src/render.js');
      const $ = (id) => document.getElementById(id);
      const level = generateLevel(${number});
      const id = level.cars.findIndex((car, i) => new Game(level).dispatch(i).reason === '${reason}');
      if (id < 0) return null;
      const mirror = new Renderer(document.createElement('canvas'));
      const top = ($('tip').hidden ? $('hud') : $('tip')).getBoundingClientRect().bottom + 14;
      mirror.layout({ width: innerWidth, height: innerHeight, top, bottom: $('tools').getBoundingClientRect().top }, level);
      const { x, y } = mirror.lotPose(level.cars[id]);
      return [x, y];
    })()`);
    check(at, `level ${number} has no ${reason} car at the start`);
    await page.click(...at);
    await sleep(300);
    const shown = await page.evaluate(`document.getElementById('toast').textContent`);
    check(shown.includes(hint), `level ${number} says: ${shown}`);
    check(!page.errors.length, page.errors.join('\n'));
  }
}

async function hintSurvivesReopening() {
  const page = await openPage('./', undefined, `localStorage.getItem('bus-sort-save-v1') || localStorage.setItem('bus-sort-save-v1', JSON.stringify({ number: 6, frontier: 6, sound: false }))`);
  const hint = () => page.evaluate(`document.getElementById('tip').hidden ? '' : document.getElementById('tip').textContent`);
  check((await hint()).includes('左右都有人'), 'no hint on the first level with two roads');
  await page.go('./');
  await sleep(500);
  check((await hint()).includes('左右都有人'), 'hint lost after reopening an untouched level');
  check(!page.errors.length, page.errors.join('\n'));
}

async function themes() {
  const page = await openPage('./', undefined, seed(24));
  const seen = () => page.evaluate(`(() => {
    const { width, height } = document.getElementById('stage');
    const [r] = document.getElementById('stage').getContext('2d').getImageData(width / 2, height - 4, 1, 1).data;
    return { theme: document.documentElement.dataset.theme, lot: r, page: getComputedStyle(document.body).backgroundColor };
  })()`);
  await sleep(400);
  const light = await seen();
  check(light.theme === 'light' && light.lot > 180, `light theme: ${JSON.stringify(light)}`);
  await page.clickOn('#theme');
  await sleep(400);
  const dark = await seen();
  check(dark.theme === 'dark' && dark.lot < 70 && dark.page !== light.page, `dark theme: ${JSON.stringify(dark)}`);
  await page.go('./');
  await sleep(400);
  check((await seen()).lot < 70, 'dark theme was not saved');
  await page.shot('dark');
  await page.clickOn('#menu');
  await sleep(400);
  await page.shot('dark-menu');
  await page.clickOn('#dialog-actions button');
  await page.clickOn('#theme');
  await sleep(400);
  check((await seen()).lot > 180, 'did not switch back to light');
  check(!page.errors.length, page.errors.join('\n'));
}

async function homeScreenApp() {
  const page = await openPage('./', [402, 812], seed(24));
  await page.evaluate(`Object.defineProperty(navigator, 'standalone', { value: true }); Object.defineProperty(screen, 'width', { value: 402 });
    Object.defineProperty(screen, 'height', { value: 874 }); dispatchEvent(new Event('resize'))`);
  const heights = await page.evaluate(`['stage', 'overlay'].map((id) => { const e = document.getElementById(id); e.hidden = false; return e.getBoundingClientRect().height; })`);
  check(heights.every((h) => h === 874), `does not fill the screen: ${heights}`);
  check(!page.errors.length, page.errors.join('\n'));
}

async function repeatedTaps() {
  const page = await openPage('./', undefined, seed(24));
  await page.call('Emulation.setTouchEmulationEnabled', { enabled: true });
  await page.evaluate(`window.kept = []; addEventListener('touchend', (e) => kept.push(e.defaultPrevented))`);
  const tap = async (selector) => {
    const [x, y] = await page.evaluate(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await page.call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await page.call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  for (let i = 0; i < 12; i++) await tap('#add-slot');
  await sleep(500);
  const slots = await page.evaluate(`JSON.parse(localStorage.getItem('bus-sort-save-v1')).state.slots.length`);
  check(slots === 10, `12 quick taps gave ${slots} slots`);
  check((await page.evaluate(`document.getElementById('toast').textContent`)).includes('最多'), 'no message when the slots are at the limit');
  const prevented = await page.evaluate('kept');
  check(prevented.length === 12 && prevented.slice(1).every(Boolean), `quick taps could still zoom: ${prevented}`);
  await sleep(500);
  for (let i = 0; i < 2; i++) await tap('#speed');
  await sleep(500);
  check((await page.evaluate(`document.getElementById('speed').textContent`)) === 'x3', 'a quick second tap was lost or doubled');
  await page.go('./', { enter: false });
  await page.evaluate(`document.getElementById('choose').click()`);
  await tap('#page-next');
  await tap('#jump-number');
  await sleep(300);
  check((await page.evaluate(`document.activeElement.id`)) === 'jump-number', 'a quick tap on the level number field was lost');
  check(!page.errors.length, page.errors.join('\n'));
}

async function tapsWhileDriving() {
  const page = await openPage('./', undefined, seed(24));
  await page.evaluate(HELPERS);
  for (const [, x, y] of (await page.evaluate('look()')).movable.slice(0, 5)) await page.click(x, y);
  await sleep(120);
  await page.shot('rapid-taps');
  await sleep(4000);
  const state = await page.evaluate('look()');
  check(!state.status.includes(2), 'a car never arrived');
  await page.shot('boarding');
  await page.evaluate(`document.getElementById('restart').click()`);
  await page.clickOn('#dialog-actions button:nth-child(1)');
  await sleep(200);
  const [x, y] = await page.evaluate('look().spare');
  await page.click(x, y);
  check((await page.evaluate('look()')).slots.length === 5, 'tapping a green slot did not open it');
  check(!page.errors.length, page.errors.join('\n'));
}

async function survivesRotation() {
  const page = await openPage('./?level=1', [667, 375]);
  const rotated = (width, height) => page.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  check(await page.evaluate(`getComputedStyle(document.getElementById('rotate')).display === 'grid'`), 'no rotate notice');
  await rotated(375, 667);
  await sleep(500);
  const result = await page.evaluate(`import('./tools/autoplay.js').then((m) => m.autoplay(1))`);
  check(result.won, JSON.stringify(result));
  check(!page.errors.length, page.errors.join('\n'));
}

async function survivesBadStorage() {
  const page = await openPage('./', undefined, `localStorage.setItem('bus-sort-save-v1', JSON.stringify({ number: 7, level: { cars: [] }, state: {} }))`);
  check((await page.evaluate(`document.getElementById('level').textContent`)) === '第 7 關', 'did not recover from a damaged save');
  const full = await openPage('./');
  await full.evaluate(`Storage.prototype.setItem = () => { throw new Error('quota'); }`);
  const result = await full.evaluate(`import('./tools/autoplay.js').then((m) => m.autoplay(1))`);
  check(result.won, `storage failure: ${JSON.stringify(result)}`);
  check(!full.errors.length, full.errors.join('\n'));
}

async function restartClearsHelicopter() {
  const page = await openPage('./?level=24');
  await page.clickOn('#airlift');
  const lit = () => page.evaluate(`document.getElementById('airlift').classList.contains('active')`);
  check(await lit(), 'helicopter mode did not start');
  await page.clickOn('#menu');
  await page.clickOn('#dialog-actions button:nth-child(2)');
  check(!(await lit()), 'helicopter button still lit after restart');
}

async function worksOffline() {
  const page = await openPage('./');
  await page.evaluate(`navigator.serviceWorker.ready.then(() => 1)`);
  await page.go('./');
  await page.call('Network.enable');
  await page.call('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await page.go('./');
  const missing = await page.evaluate(`(async () => {
    const urls = [location.href, ...performance.getEntriesByType('resource').map((r) => r.name)];
    const hits = await Promise.all(urls.map((u) => caches.match(u, { ignoreSearch: true })));
    return urls.filter((_, i) => !hits[i]);
  })()`);
  check(!missing.length, `not cached: ${missing}`);
  const result = await page.evaluate(`import('./src/generator.js').then((m) => m.generateLevel(50).cars.length)`);
  check(result > 0, 'cannot generate levels offline');
  return 'reload with network off, every resource cached';
}

const scenarios = {
  'hint survives reopening': hintSurvivesReopening,
  'frozen and linked cars explain themselves': heldVehicles,
  'backup and new icon': backups,
  ...(base.startsWith('https:') && { 'offline': worksOffline }),
  'restart clears helicopter': restartClearsHelicopter,
  'rotation': survivesRotation,
  'damaged save and full storage': survivesBadStorage,
  'level 6 two roads': () => solves(6),
  'level 13 garage': () => solves(13),
  'level 17 ice': () => solves(17),
  'level 21 hidden passengers': () => solves(21),
  'level 26 lock': () => solves(26),
  'level 31 linked cars': () => solves(31),
  'level 9 mystery on 375x667': () => solves(9, [375, 667]),
  'level 100 on 440x956': () => solves(100, [440, 956]),
  'boosters, stuck, resume, restart': stuckAndBoosters,
  'win advances and saves': nextLevel,
  'rapid taps': tapsWhileDriving,
  'speed button': speedButton,
  'home, level list and stars': homeAndLevels,
  'dark and light themes': themes,
  'home screen app fills the screen': homeScreenApp,
  'repeated taps do not zoom': repeatedTaps,
};
let failed = false;
await Promise.all(Object.entries(scenarios).map(async ([name, run]) => {
  try {
    console.log(`PASS ${name} ${(await run()) ?? ''}`);
  } catch (error) {
    failed = true;
    console.log(`FAIL ${name}: ${error.message}`);
  }
}));
const closed = new Promise((resolve) => chrome.once('exit', resolve));
chrome.kill();
await closed;
rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
process.exit(failed ? 1 : 0);
