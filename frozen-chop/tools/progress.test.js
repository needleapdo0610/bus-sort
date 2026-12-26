const test = require('node:test'), assert = require('node:assert'); const { Bot, Sim, PADS } = require('./bot.js');
test('照著指引玩 45 分鐘，流程不會卡住', () => {
  const built = {}; let last = 0, worst = 0, sim; sim = new Sim(null, (e, d) => { if (!sim) return; if (e === 'build') built[d.id] ??= sim.s.time / 60; if (e === 'kill') { worst = Math.max(worst, sim.s.time - last); last = sim.s.time; } }); const bot = new Bot(sim);
  for (let t = 0; t < 45 * 60; t += 1 / 20) sim.step(1 / 20, bot.input(1 / 20));
  for (const p of PADS) assert.ok(built[p.id] !== undefined, p.name + ' 沒蓋到'); assert.ok(built.hauler < 12, '全自動太慢 ' + built.hauler); assert.ok(worst < 240, '單隻太久 ' + worst); assert.ok(sim.s.stage >= 40);
  const s = JSON.parse(JSON.stringify(sim.save())), b = new Sim(s); assert.equal(b.s.stage, sim.s.stage); assert.deepEqual(b.s.up, sim.s.up); assert.ok(Math.abs(b.wealth / sim.wealth - 1) < 1e-9);
  const g = sim.boneGain(); assert.ok(g > 0); assert.ok(sim.migrate()); assert.equal(sim.s.bone, g); assert.equal(sim.s.stage, 0); for (let t = 0; t < 60; t += 1 / 20) sim.step(1 / 20, bot.input(1 / 20)); assert.ok(sim.s.stage > 0);
});
test('打到很遠數字也不會壞掉', () => { const s = new Sim(null); s.s.stage = 6000; Object.assign(s.s.up, { dmg: 3000, adm: 3000, val: 4000 }); s.s.fighters = 9; s.load(s.s); for (let i = 0; i < 2000; i++) s.step(1 / 20, { x: 0, z: -1 }); assert.ok(Number.isFinite(s.wealth) && Number.isFinite(s.b.max) && Number.isFinite(s.b.hp)); });
test('還沒有林場時的舊進度讀得回來，也不會突然變難', () => {
  const old = { v: 1, meat: 5000, coin: 80, bone: 7, stage: 26, hpFrac: .5, pads: Object.fromEntries(PADS.filter(p => !['forest', 'jack', 'stoker', 'butler'].includes(p.id)).map(p => [p.id, 1])), paid: { tower: 3 }, up: { dmg: 20, adm: 18, acnt: 9, mag: 2 }, perk: { pdmg: 2 }, pot: 3, stock: { ore: 3, fin: 2, ain: 1, blade: 4, tbl: 5, raw: 2, dish: 1, cnt: 3, cash: 9 }, fighters: 9, made: 40, sold: 50, kills: 40, camp: 1, best: 30, time: 2000, earned: 9e5, bonesEver: 7, rate: { m: 40, c: 2 }, set: { snd: false, auto: true }, seen: { move: 1 }, t: 1 };
  const s = new Sim(JSON.parse(JSON.stringify(old))); assert.equal(s.s.stage, 26); assert.equal(s.s.bone, 7); assert.equal(s.s.wood, 0); assert.equal(s.s.coin, 80); assert.equal(s.s.set.snd, false); assert.ok(s.s.adj > 1); const hpOld = 24 * 1.17 ** 8 * 1.36 ** 8 * 1.52 ** 10; assert.ok(Math.abs(s.b.max / s.s.adj / hpOld - 1) < 1e-6);
  assert.ok(s.padList().some(p => p.id === 'forest')); let sim = s; const bot = new Bot(sim); for (let t = 0; t < 900; t += 1 / 20) sim.step(1 / 20, bot.input(1 / 20)); assert.ok(sim.s.pads.forest && sim.s.pads.jack && sim.s.pads.stoker, '林場沒開起來'); assert.ok(sim.s.stage > 30, '卡住 ' + sim.s.stage); const again = new Sim(JSON.parse(JSON.stringify(sim.save()))); assert.equal(again.s.adj, sim.s.adj); assert.ok(Number.isFinite(again.wealth));
});
test('三種武器都打得到巨獸也砍得了樹，獵槍隊站在後面', () => {
  for (const [w, r] of [['blade', 1.2], ['axe', 1.2], ['gun', 6]]) {
    const s = new Sim(null); s.s.pads.forest = s.s.pads.gun = s.s.pads.stall = 1; s.s.stage = 30; s.s.up.agun = 3; s.load(s.s); s.s.wep = w; assert.equal(s.wep().id, w); s.p.z = -19 + 3 * s.b.size + r; const h = s.b.hp; for (let i = 0; i < 60; i++) s.step(1 / 30, { x: 0, z: 0 }); assert.ok(s.b.hp < h, w + ' 打不到');
    s.p.x = s.p.px = -13.6; s.p.z = s.p.pz = -3; for (let i = 0; i < 120; i++) s.step(1 / 30, { x: 0, z: 0 }); assert.ok(s.logSum > 0, w + ' 砍不到樹');
    for (let i = 0; i < 9; i++) s.addFighter(true); const d = (f) => { const q = s.slotPos(f); return Math.hypot(q[0], q[1] + 19); }; const g = s.fighters.filter(f => s.isGun(f)); assert.equal(g.length, 3); assert.ok(Math.min(...g.map(d)) > 7);
  }
  const s = new Sim(null); s.s.wep = 'gun'; assert.equal(s.wep().id, 'blade'); assert.equal(s.setWep('gun'), false);
});
test('刀、斧、槍打滿都會進大招，時間到會結束，換武器會歸零', () => {
  for (const [w, r] of [['blade', 1.2], ['axe', 1.2], ['gun', 6]]) {
    const ev = []; const s = new Sim(null, (e) => ev.push(e)); s.s.pads.forest = s.s.pads.gun = 1; s.load(s.s); s.setWep(w); s.b.max = s.b.hp = 1e12; s.p.z = s.p.pz = -19 + 3 * s.b.size + r; let t = 0; for (; t < 20 && !s.p.rage; t += 1 / 60) { s.b.cd = 9; s.step(1 / 60, { x: 0, z: 0 }); } assert.ok(s.p.rage > 0 && t < 16, w + ' 沒進大招 ' + t);
    for (let k = 0; k < 330; k++) { s.b.cd = 9; s.step(1 / 60, { x: 0, z: 0 }); } assert.ok(ev.includes('rageEnd')); s.p.heat = 5; s.setWep(w === 'gun' ? 'axe' : 'gun'); assert.equal(s.p.heat, 0);
  }
});
