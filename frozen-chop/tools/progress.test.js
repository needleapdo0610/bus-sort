const test = require('node:test'), assert = require('node:assert'); const { Bot, Sim, PADS } = require('./bot.js');
test('照著指引玩 45 分鐘，流程不會卡住', () => {
  const built = {}; let last = 0, worst = 0, sim; sim = new Sim(null, (e, d) => { if (!sim) return; if (e === 'build') built[d.id] ??= sim.s.time / 60; if (e === 'kill') { worst = Math.max(worst, sim.s.time - last); last = sim.s.time; } }); const bot = new Bot(sim);
  for (let t = 0; t < 45 * 60; t += 1 / 20) sim.step(1 / 20, bot.input(1 / 20));
  for (const p of PADS) assert.ok(built[p.id] !== undefined, p.name + ' 沒蓋到'); assert.ok(built.hauler < 12, '全自動太慢 ' + built.hauler); assert.ok(worst < 240, '單隻太久 ' + worst); assert.ok(sim.s.stage >= 40);
  const s = JSON.parse(JSON.stringify(sim.save())), b = new Sim(s); assert.equal(b.s.stage, sim.s.stage); assert.deepEqual(b.s.up, sim.s.up); assert.ok(Math.abs(b.wealth / sim.wealth - 1) < 1e-9);
  const g = sim.boneGain(); assert.ok(g > 0); assert.ok(sim.migrate()); assert.equal(sim.s.bone, g); assert.equal(sim.s.stage, 0); for (let t = 0; t < 60; t += 1 / 20) sim.step(1 / 20, bot.input(1 / 20)); assert.ok(sim.s.stage > 0);
});
test('打到很遠數字也不會壞掉', () => { const s = new Sim(null); s.s.stage = 6000; Object.assign(s.s.up, { dmg: 3000, adm: 3000, val: 4000 }); s.s.fighters = 9; s.load(s.s); for (let i = 0; i < 2000; i++) s.step(1 / 20, { x: 0, z: -1 }); assert.ok(Number.isFinite(s.wealth) && Number.isFinite(s.b.max) && Number.isFinite(s.b.hp)); });
