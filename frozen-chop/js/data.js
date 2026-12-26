/* 砍到天荒地凍 — 數值表：建築踏板、升級、巨獸、地區。要調整節奏改這裡就好。 */
'use strict';

const UNITS = ['', '萬', '億', '兆', '京', '垓', '秭', '穰', '溝', '澗', '正', '載', '極'];
function fmt(n) {
  if (!isFinite(n)) return '∞'; if (n < 0) return '-' + fmt(-n);
  if (n < 10) return String(n % 1 > .05 && n % 1 < .95 ? n.toFixed(1) : Math.round(n)); if (n < 1e4) return String(Math.floor(n));
  const u = Math.floor(Math.log10(n) / 4 + 1e-9); if (u >= UNITS.length) { const e = Math.floor(Math.log10(n)); return (n / Math.pow(10, e)).toFixed(2) + 'e' + e; }
  const v = n / Math.pow(1e4, u); return (v < 10 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.floor(v)) + UNITS[u];
}

/* 地圖座標（x 右、z 往鏡頭） */
const MAP = {
  gateZ: -7, gateX: 3.0, campX: 7.4, campZ: 14, fieldX: 9.5, fieldZ: -24, eastX: 7.5, eastZ0: 0.4, eastZ1: 4.8, mktX: 19.5, mktZ0: -5.5, mktZ1: 10,
  beast: [0, -19], vein: [-5.4, 12.2], furnace: [0.1, 12], furIn: [-1.7, 10.6], furOut: [2.3, 10.7], anvil: [5.3, 8.2], anvIn: [4.0, 8.9], rack: [5.6, 5.2], table: [5.0, -6.3], tblIn: [5.0, -4.7],
  store: [-5.6, -4.6], storeIn: [-3.7, -3.2], stall: [-6.0, 4.6], stallIn: [-4.2, 4.9], fire: [0, 3.4], gong: [2.7, -2.6], cata: [-6.6, -9.2], butler: [-5.9, 8.4], gun: [5.9, 12.5], tower: [7.4, -7.2],
  grill: [11.6, -1.8], grillIn: [10.0, 0.0], grillOut: [13.3, -0.6], counter: [15.6, 3.2], cntIn: [14.2, 3.0], cash: [14.0, 5.6], queue: [17.4, 3.2],
  /* 西邊林場 */
  westX: -7.9, westZ0: -1.7, westZ1: 1.9, lotX: -21, lotZ0: -6.2, lotZ1: 10.6, shed: [-10.8, -3.4], shedIn: [-10.0, -1.5], fuelIn: [-1.7, 10.6], fuel: [-2.1, 13.1], totem: [3.0, 4.9],
  trees: [[-13.6, -4.2], [-16.6, -4.6], [-19.4, -3.6], [-15.2, -1.3], [-12.4, 4.4], [-15.6, 4.6], [-10.6, 7.2], [-14.0, 7.4], [-17.4, 7.6], [-12.2, 9.8], [-15.8, 9.9], [-19.8, 9.4], [-18.6, 1.4]],
};

/* 地上的踏板。cost=價格, cur=貨幣, req=出現條件 */
const PADS = [
  { id: 'store', name: '冰磚肉庫', at: [-3.6, -2.7], cost: 8, icon: 'store', req: () => true },
  { id: 'furnace', name: '熔爐', at: [0.1, 10.2], cost: 14, icon: 'furnace', req: s => s.pads.store },
  { id: 'anvil', name: '打刀鐵砧', at: [4.6, 8.0], cost: 18, icon: 'anvil', req: s => s.pads.furnace },
  { id: 'table', name: '招募桌', at: [4.8, -4.3], cost: 24, icon: 'recruit', req: s => s.pads.anvil },
  { id: 'miner', name: '雇礦工', at: [-2.5, 7.5], cost: 30, icon: 'miner', req: s => s.pads.table && s.made >= 1 },
  { id: 'stall', name: '升級攤', at: [-4.6, 4.7], cost: 40, icon: 'up', req: s => s.pads.miner },
  { id: 'forest', name: '打開西邊林場', at: [-5.7, .1], cost: 45, icon: 'tree', req: s => s.pads.stall },
  { id: 'jack', name: '雇伐木工', at: [-9.9, 1.6], cost: 26, cur: 'wood', icon: 'jack', req: s => s.pads.forest },
  { id: 'smith', name: '雇鐵匠', at: [2.6, 7.4], cost: 55, icon: 'smith', req: s => s.pads.stall },
  { id: 'courier', name: '雇送刀工', at: [3.4, 1.4], cost: 75, icon: 'courier', req: s => s.pads.smith },
  { id: 'gun', name: '槍匠鋪', at: [4.5, 10.9], cost: 90, icon: 'gun', req: s => s.pads.courier },
  { id: 'hauler', name: '雇搬肉工', at: [-1.9, -4.5], cost: 100, icon: 'hauler', req: s => s.pads.courier },
  { id: 'stoker', name: '雇添柴工', at: [-2.5, 7.5], cost: 90, cur: 'wood', icon: 'stoker', req: s => s.pads.jack && s.pads.smith },
  { id: 'gong', name: '開飯鑼', at: [2.7, -1.9], cost: 300, icon: 'gong', req: s => s.pads.hauler },
  { id: 'market', name: '開闢烤肉市集', at: [6.0, 1.9], cost: 480, icon: 'market', req: s => s.pads.hauler },
  { id: 'runner', name: '雇送肉工', at: [10.2, 4.0], cost: 1000, icon: 'runner', req: s => s.pads.market && s.sold >= 3 },
  { id: 'waiter', name: '雇跑堂', at: [12.2, 7.6], cost: 1700, icon: 'waiter', req: s => s.pads.runner },
  { id: 'tower', name: '弩手瞭望台', at: [6.0, -1.5], cost: 220, cur: 'wood', icon: 'bow', req: s => s.pads.stoker && s.pads.hauler },
  { id: 'cata', name: '冰磚投石機', at: [-5.6, -11.0], cost: 700, cur: 'wood', icon: 'cata', req: s => s.pads.tower },
  { id: 'butler', name: '管家小屋', at: [-5.0, 8.3], cost: 60000, icon: 'butler', req: s => s.pads.waiter },
];
/* 可無限重複的踏板：大火鍋 */
const POT = { id: 'pot', name: '大火鍋', at: [0, 5.9], base: 900, g: 3.4, icon: 'pot' };

/* 主角的三種打法。cd=出手間隔倍率, dmg=單下倍率, reach=離巨獸多遠打得到 */
const WEAPONS = [
  { id: 'blade', name: '菜刀', icon: 'cleaver', cd: .9, dmg: 1, reach: 1.95, note: '越砍越痛，連 24 刀進入亂斬' },
  { id: 'axe', name: '巨斧', icon: 'axe', cd: 1.45, dmg: 1.85, reach: 2.2, note: '每 3 下一記重劈，12 下進入旋風斬', req: s => s.pads.forest },
  { id: 'gun', name: '獵槍', icon: 'gun', cd: .95, dmg: .28, reach: 7.8, note: '每 6 發轟一記大的，連打 18 發進入狂射', req: s => s.pads.gun },
];

/* 圖騰柱：吃木材的無限踏板，全員傷害往上疊 */
/* 大招：打滿 need 下，接下來 sec 秒出手速度乘 rate */
const RAGE = { blade: { need: 24, name: '亂斬' }, axe: { need: 12, name: '旋風斬' }, gun: { need: 18, name: '狂射' }, sec: 5, rate: 2.4, dmg: .85 };
const TOTEM = { id: 'totem', name: '圖騰柱', at: [3.0, 6.7], base: 320, g: 2.7, cur: 'wood', icon: 'totem' };

/* 升級。cost = base * g^Lv */
const mul = v => '×' + (v < 10 ? v.toFixed(2) : fmt(v));
const pct = v => '+' + Math.round((v - 1) * 100) + '%';
const UPS = [
  { id: 'dmg', tab: 0, name: '武藝', icon: 'cleaver', base: 14, g: 1.235, f: l => Math.pow(1.16, l) * Math.pow(1.6, Math.floor(l / 10)), show: mul, note: '每 10 級威力大跳一階' },
  { id: 'aspd', tab: 0, name: '手速', icon: 'speed', base: 45, g: 1.62, max: 15, f: l => Math.pow(1.05, l), show: pct },
  { id: 'bag', tab: 0, name: '疊肉高手', icon: 'bag', base: 25, g: 1.5, max: 25, f: l => .03 * l, show: v => '疊滿百片 +' + Math.round(v * 100) + '%', note: '背架沒有上限，疊越高新撿的肉越值錢' },
  { id: 'combo', tab: 0, name: '連砍', icon: 'cleaver', base: 60, g: 1.7, max: 12, f: l => .3 + .08 * l, show: v => '菜刀最多 +' + Math.round(v * 100) + '%', note: '用菜刀連續砍，傷害一路往上疊' },
  { id: 'multi', tab: 0, name: '霰彈', icon: 'gun', base: 260, g: 3.2, max: 5, f: l => 4 + l, show: v => '獵槍一次 ' + v + ' 發', req: s => s.pads.gun },
  { id: 'spd', tab: 0, name: '雪靴', icon: 'boot', base: 40, g: 1.7, max: 14, f: l => 1 + .045 * l, show: pct },
  { id: 'mag', tab: 0, name: '吸肉圍巾', icon: 'magnet', base: 35, g: 1.8, max: 10, f: l => 3.0 + .35 * l, show: v => v.toFixed(1) + ' 步' },
  { id: 'adm', tab: 1, name: '軍刀', icon: 'blade', base: 32, g: 1.235, f: l => Math.pow(1.16, l) * Math.pow(1.6, Math.floor(l / 10)), show: mul, note: '每 10 級換一種刀' },
  { id: 'acnt', tab: 1, name: '營帳', icon: 'tent', base: 80, g: 1.5, max: 26, f: l => 4 + l, show: v => v + ' 名' },
  { id: 'agun', tab: 1, name: '獵槍隊', icon: 'gun', base: 260, g: 1.9, max: 10, f: l => l, show: v => v + ' 名', note: '讓隊員改拿獵槍，躲在後面開火', req: s => s.pads.gun },
  { id: 'ahp', tab: 1, name: '鍋蓋盾', icon: 'shield', base: 90, g: 2.3, max: 8, f: l => 2 + l, show: v => '撐 ' + v + ' 下' },
  { id: 'arate', tab: 1, name: '戰吼', icon: 'shout', base: 160, g: 1.95, max: 12, f: l => 1 + .06 * l, show: pct },
  { id: 'val', tab: 2, name: '祕製醃料', icon: 'spice', base: 70, g: 1.3, f: l => Math.pow(1.06, l) * Math.pow(1.25, Math.floor(l / 10)), show: mul, note: '肉更值錢，每 10 級再跳一階' },
  { id: 'wspd', tab: 2, name: '工人溜冰鞋', icon: 'skate', base: 110, g: 1.62, max: 16, f: l => 1 + .055 * l, show: pct },
  { id: 'wcap', tab: 2, name: '工人背簍', icon: 'basket', base: 120, g: 1.75, max: 12, f: l => l, show: v => '+' + v },
  { id: 'smelt', tab: 2, name: '爐火與鐵鎚', icon: 'furnace', base: 100, g: 1.6, max: 18, f: l => 1 + .12 * l, show: pct },
  { id: 'nhaul', tab: 2, name: '加雇搬肉工', icon: 'hauler', base: 320, g: 3.1, max: 7, f: l => 1 + l, show: v => v + ' 名', req: s => s.pads.hauler },
  { id: 'nmine', tab: 2, name: '加雇礦工', icon: 'miner', base: 220, g: 3.0, max: 4, f: l => 1 + l, show: v => v + ' 名', req: s => s.pads.miner },
  { id: 'nsmith', tab: 2, name: '加雇鐵匠', icon: 'smith', base: 900, g: 5, max: 2, f: l => 1 + l, show: v => v + ' 名', req: s => s.pads.smith },
  { id: 'ncour', tab: 2, name: '加雇送刀工', icon: 'courier', base: 700, g: 5, max: 2, f: l => 1 + l, show: v => v + ' 名', req: s => s.pads.courier },
  { id: 'cleave', tab: 5, cur: 'wood', name: '重劈', icon: 'axe', base: 40, g: 1.8, max: 10, f: l => 1 + .06 * l, show: pct, note: '巨斧更重，每 2 級多劈一棵樹' },
  { id: 'axe', tab: 5, cur: 'wood', name: '利斧', icon: 'axe', base: 16, g: 1.25, f: l => Math.pow(1.08, l) * Math.pow(1.25, Math.floor(l / 10)), show: mul, note: '每根木頭更值錢' },
  { id: 'heat', tab: 5, cur: 'wood', name: '炭火淬刀', icon: 'fire', base: 40, g: 1.42, f: l => 1.3 * Math.pow(1.06, l), show: mul, note: '爐子有柴時，隊伍傷害加成' },
  { id: 'njack', tab: 5, cur: 'wood', name: '加雇伐木工', icon: 'jack', base: 70, g: 3.0, max: 5, f: l => 1 + l, show: v => v + ' 名', req: s => s.pads.jack },
  { id: 'grow', tab: 5, cur: 'wood', name: '雪地樹肥', icon: 'tree', base: 35, g: 1.7, max: 10, f: l => 1 + .18 * l, show: v => '長快 ' + Math.round((v - 1) * 100) + '%' },
  { id: 'spike', tab: 5, cur: 'wood', name: '木樁拒馬', icon: 'spike', base: 60, g: 1.9, max: 10, f: l => 1 + .06 * l, show: v => '巨獸慢 ' + Math.round((v - 1) * 100) + '%', note: '巨獸更久才出手一次' },
  { id: 'price', tab: 3, cur: 'coin', name: '招牌菜色', icon: 'dish', base: 12, g: 1.32, f: l => Math.pow(1.13, l) * Math.pow(1.3, Math.floor(l / 10)), show: mul, note: '每份烤肉多賺銀魚' },
  { id: 'gspd', tab: 3, cur: 'coin', name: '大烤架', icon: 'fire', base: 15, g: 1.55, max: 15, f: l => 1 + .14 * l, show: pct },
  { id: 'nserve', tab: 3, cur: 'coin', name: '加雇市集人手', icon: 'waiter', base: 60, g: 4, max: 3, f: l => 1 + l, show: v => v + ' 組', req: s => s.pads.waiter },
  { id: 'crit', tab: 3, cur: 'coin', name: '弱點圖鑑', icon: 'eye', base: 20, g: 1.5, max: 20, f: l => .02 * l, show: v => Math.round(v * 100) + '% 三倍', note: '全員有機率砍出三倍傷害' },
  { id: 'bows', tab: 3, cur: 'coin', name: '弩手', icon: 'bow', base: 30, g: 2.1, max: 7, f: l => 1 + l, show: v => v + ' 名', req: s => s.pads.tower },
  { id: 'bowd', tab: 3, cur: 'coin', name: '冰晶弩箭', icon: 'arrow', base: 26, g: 1.38, f: l => Math.pow(1.15, l), show: mul, req: s => s.pads.tower },
  { id: 'catd', tab: 3, cur: 'coin', name: '巨型冰磚', icon: 'cata', base: 60, g: 1.4, f: l => Math.pow(1.16, l), show: mul, req: s => s.pads.cata },
  { id: 'gongt', tab: 3, cur: 'coin', name: '大銅鑼', icon: 'gong', base: 35, g: 1.8, max: 10, f: l => 12 + 1.5 * l, show: v => v + ' 秒', req: s => s.pads.gong },
];
const TABS = ['廚師', '隊伍', '營地', '市集', '遷營', '林場'];

/* 遷營後永久保留的加成，用獸骨買 */
const PERKS = [
  { id: 'pdmg', name: '祖傳刀譜', icon: 'cleaver', base: 1, g: 1.6, f: l => Math.pow(1.5, l), show: mul, note: '所有傷害' },
  { id: 'pval', name: '百年老滷', icon: 'spice', base: 1, g: 1.6, f: l => Math.pow(1.4, l), show: mul, note: '所有肉價' },
  { id: 'pcoin', name: '回頭客', icon: 'coin', base: 2, g: 1.7, f: l => Math.pow(1.35, l), show: mul, note: '銀魚收入' },
  { id: 'pstart', name: '老班底', icon: 'courier', base: 3, g: 2.4, max: 4, f: l => l, show: v => ['從頭蓋起', '開局有鐵匠線', '再加工人', '再加林場', '再加市集'][v], note: '遷營後直接帶走' },
  { id: 'pidle', name: '夜班輪值', icon: 'moon', base: 2, g: 1.9, max: 8, f: l => 4 + 2 * l, show: v => v + ' 小時', note: '離開時最多累積' },
];

/* 地區：每 5 隻巨獸換一區，四種地景輪流出現，名字和難度一直往上 */
const ZONES = [
  { name: '晨光雪原', snow: 0xf7f3ff, sun: [.46, .39, .28], amb: [.36, .37, .56], sky: [.50, .54, .70], fog: [.80, .85, .97], camp: 0xe9c9a4, camp2: 0xd6ab82, tree: 0x3f8f86 },
  { name: '極光夜谷', snow: 0xbfd0f5, sun: [.26, .32, .42], amb: [.24, .27, .48], sky: [.34, .46, .60], fog: [.20, .27, .50], camp: 0xc9a58c, camp2: 0xa98068, tree: 0x2c6f86 },
  { name: '碧藍冰湖', snow: 0xeaf8ff, sun: [.46, .42, .34], amb: [.32, .42, .56], sky: [.46, .56, .66], fog: [.62, .86, .93], camp: 0xecd6a8, camp2: 0xd8b67e, tree: 0x2f9a7e },
  { name: '緋霞火山', snow: 0xffe6df, sun: [.50, .36, .24], amb: [.40, .30, .46], sky: [.50, .44, .54], fog: [.86, .56, .58], camp: 0xd8a184, camp2: 0xb87a62, tree: 0x7a4a74 },
];

const BEASTS = [
  { id: 'yak', name: '長毛雪牛', tint: 0xa9714b, atk: 'stomp' },
  { id: 'boar', name: '獠牙雪豬', tint: 0x6f7fa8, atk: 'line' },
  { id: 'mam', name: '暴走猛獁', tint: 0x9a5a56, atk: 'stomp' },
  { id: 'rhino', name: '冰甲巨犀', tint: 0x8fb6c4, atk: 'ring' },
  { id: 'deer', name: '巨角鹿王', tint: 0xc98f5a, atk: 'line' },
];
const TINT2 = [null, 0x4f6fb5, 0x8d5fb0, 0x3f9a8b, 0xd0a23e, 0xc65a6a, 0x4a4f66];
const PRE = ['', '冰霜', '紫晶', '翡翠', '黃金', '熔岩', '暗夜', '星辰', '遠古', '混沌'];
const BLADES = [0xcfd8e6, 0xa9c6ff, 0xffd166, 0x7ff0ff, 0xff8a5c, 0xd59bff, 0x8affc1, 0xff6fae];

const BAL = {
  hp0: 24, hpG: [1.17, 1.48, 1.66, 1.56], n0: 26, nPer: 2, nMax: 64, valG: 1.20, bossHp: 2.6, bossN: 1.8,
  chop: .46, army: 1.0, armyT: .85, atkCd: [5.2, 3.6], tele: 1.35,
};
const clampN = (v, a, b) => v < a ? a : v > b ? b : v;
/* 1200 隻以後血量放緩，免得超過電腦能算的數字 */
const deep = (st) => st <= 1200 ? st : 1200 + (st - 1200) * .03;
const beastInfo = (st) => {
  const b = BEASTS[st % BEASTS.length], cyc = Math.floor(st / BEASTS.length), boss = st % 5 === 4;
  return { ...b, boss, cyc, tint: cyc ? TINT2[(cyc - 1) % (TINT2.length - 1) + 1] : b.tint, name: (PRE[cyc % PRE.length] || '') + b.name + (cyc >= PRE.length ? ' ' + (Math.floor(cyc / PRE.length) + 1) + ' 代' : ''),
    hp: BAL.hp0 * Math.pow(BAL.hpG[0], Math.min(st, 8)) * Math.pow(BAL.hpG[1], clampN(st - 8, 0, 8)) * Math.pow(BAL.hpG[2], clampN(st - 16, 0, 24)) * Math.pow(BAL.hpG[3], Math.max(0, deep(st) - 40)) * (boss ? BAL.bossHp : 1), n: Math.round(Math.min(BAL.nMax, BAL.n0 + st * BAL.nPer) * (boss ? BAL.bossN : 1)), val: Math.pow(BAL.valG, deep(st)), size: Math.min(1.36, 1.0 + st * .015) * (boss ? 1.14 : 1) };
};
const zoneOf = (st) => Math.floor(st / 5);
const zoneName = (st) => { const z = zoneOf(st), r = Math.floor(z / ZONES.length); return ZONES[z % ZONES.length].name + (r ? '・' + '二三四五六七八九'[Math.min(7, r - 1)] + '境' : ''); };
