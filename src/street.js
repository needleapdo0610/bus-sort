// The stretch of road between two stops, painted once: the road goes on where the yard of the last stop ends. What stands
// beside it changes from one stretch to the next.
import { inStrips, kerb, lookOf, paintLot, paintTiles, shaded, yardEdge } from './backdrop.js';
import { GROUND } from './gl.js';

export const SIGHTS = ['park', 'town', 'pond', 'blossom', 'market', 'meadow'];
// Every six stretches show all six sights, each time in another order, and the same one never comes twice in a row.
export function sightOf(number) {
  const order = (block) => {
    const left = [...SIGHTS];
    let seed = block * 7919 + 17;
    return SIGHTS.map(() => left.splice((seed = (seed * 48271) % 2147483647) % left.length, 1)[0]);
  };
  const block = Math.floor(number / SIGHTS.length);
  const now = order(block);
  // Only the first two trade places, so the last of a block is always known.
  if (block && now[0] === order(block - 1).at(-1)) now.splice(0, 2, now[1], now[0]);
  return now[number % SIGHTS.length];
}

// Design units. The lawn ends at LAWN, the people stand between it and the road.
export const LAWN = 372;
const CORNER = 46;
// On wide screens the road turns off before the next car park, which stands right beside it.
export const BEND = { x: -168, radius: 74 };

const GREENS = {
  light: { park: ['#8fce55', '#a5dc62'], town: ['#9ed672', '#b2e07c'], pond: ['#8ccd6a', '#a0da70'], blossom: ['#a9dc72', '#bde884'], market: ['#e6d9b4', '#eee3c4'], meadow: ['#a2d850', '#bde562'] },
  dark: { park: ['#2c5a35', '#376b3c'], town: ['#2f5a42', '#3a6a48'], pond: ['#2a5640', '#336747'], blossom: ['#35603f', '#406f47'], market: ['#57523f', '#645e4a'], meadow: ['#38602f', '#457036'] },
};
const ROOFS = [['#ff8a65', '#e8643f'], ['#5cb3f5', '#3690dc'], ['#ffc94d', '#efa827'], ['#8bd06a', '#64b244'], ['#f58bb5', '#de6496']];

// Places of trees in each sight: across (share of the stretch), down (units), size.
export const TREES = {
  park: [[0.09, 318, 1], [0.27, 262, 1.25], [0.45, 322, 0.9], [0.63, 268, 1.3], [0.8, 318, 1.05], [0.93, 246, 1.1], [0.14, 190, 1.1], [0.53, 176, 1.15], [0.78, 160, 1]],
  town: [[0.05, 330, 0.75], [0.335, 334, 0.7], [0.655, 334, 0.72], [0.955, 330, 0.75], [0.18, 130, 1.2], [0.5, 112, 1.3], [0.84, 130, 1.15]],
  pond: [[0.07, 300, 1.05], [0.15, 214, 1.15], [0.9, 304, 1.1], [0.83, 208, 1], [0.44, 138, 1.05], [0.62, 130, 1.2]],
  blossom: [[0.1, 306, 1.2], [0.3, 250, 1.3], [0.5, 312, 1.1], [0.7, 252, 1.3], [0.9, 308, 1.15], [0.2, 164, 1.1], [0.6, 160, 1.2], [0.82, 150, 1]],
  market: [[0.04, 214, 1], [0.35, 196, 1.1], [0.655, 196, 1.1], [0.96, 214, 1], [0.2, 120, 1.2], [0.8, 118, 1.2]],
  meadow: [[0.08, 236, 1.1], [0.93, 250, 1.15], [0.55, 150, 1]],
};
export const TINTS = { park: [[0.36, 0.72, 0.2], [0.48, 0.8, 0.22], [0.3, 0.66, 0.24]], blossom: [[1, 0.62, 0.78], [1, 0.72, 0.84], [0.96, 0.55, 0.72]], market: [[0.98, 0.62, 0.2], [0.93, 0.5, 0.18], [0.6, 0.76, 0.24]] };

const oval = (ctx, x, y, rx, ry, fill) => {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
};
const slab = (ctx, x, y, w, h, r, fill) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
};

function paintHouse(ctx, x, base, wide, tall, [top, front], u) {
  slab(ctx, x - wide / 2 + 5 * u, base - 6 * u, wide, 18 * u, 8 * u, 'rgba(30,40,80,.2)');
  slab(ctx, x - wide / 2, base - tall, wide, tall, 7 * u, shaded(ctx, 0, base - tall, 0, base, ['#fffaf0', '#e9e2d2']));
  const windows = Math.max(2, Math.round(wide / (34 * u)));
  for (let i = 0; i < windows; i++) {
    const at = x - wide / 2 + (wide * (i + 0.5)) / windows;
    const door = i === Math.floor(windows / 2);
    slab(ctx, at - 9 * u, base - (door ? 31 : 37) * u, 18 * u, (door ? 31 : 20) * u, 4 * u, door ? front : '#6fa9d6');
    if (!door) slab(ctx, at - 9 * u, base - 37 * u, 18 * u, 8 * u, 4 * u, 'rgba(255,255,255,.45)');
  }
  const deep = 58 * u;
  slab(ctx, x - wide / 2 - 8 * u, base - tall - deep + 14 * u, wide + 16 * u, deep, 10 * u, front);
  slab(ctx, x - wide / 2 - 8 * u, base - tall - deep + 6 * u, wide + 16 * u, deep, 10 * u, shaded(ctx, 0, base - tall - deep, 0, base - tall, [top, front]));
  slab(ctx, x - wide / 2 + 2 * u, base - tall - deep + 13 * u, wide - 4 * u, 5 * u, 2.5 * u, 'rgba(255,255,255,.35)');
}

function paintStall(ctx, x, base, color, u) {
  const wide = 124 * u;
  slab(ctx, x - wide / 2 + 6 * u, base - 4 * u, wide, 16 * u, 8 * u, 'rgba(60,40,20,.22)');
  slab(ctx, x - wide / 2 + 8 * u, base - 40 * u, wide - 16 * u, 40 * u, 5 * u, '#b9804e');
  slab(ctx, x - wide / 2 + 8 * u, base - 42 * u, wide - 16 * u, 13 * u, 5 * u, '#d9a06a');
  for (let i = 0; i < 9; i++) oval(ctx, x - wide / 2 + (18 + i * 11) * u, base - 42 * u, 6 * u, 5.4 * u, ['#ff7043', '#ffc62e', '#7cc142', '#ef5350'][i % 4]);
  const [top, deep, stripes] = [base - 112 * u, 50 * u, 6];
  for (let i = 0; i < stripes; i++) {
    const [from, w] = [x - wide / 2 + (wide * i) / stripes, wide / stripes];
    ctx.beginPath();
    ctx.moveTo(from, top);
    ctx.lineTo(from + w, top);
    ctx.lineTo(from + w, top + deep);
    ctx.arc(from + w / 2, top + deep, w / 2, 0, Math.PI);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? '#fff8ec' : color;
    ctx.fill();
  }
  ctx.fillStyle = shaded(ctx, 0, top, 0, top + deep, ['rgba(255,255,255,.28)', 'rgba(60,20,0,.12)']);
  ctx.fillRect(x - wide / 2, top, wide, deep);
}

function paintSight(ctx, sight, wide, u, seeds) {
  const at = (share) => share * wide;
  if (sight === 'park' || sight === 'blossom') {
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = '#fff';
    for (let x = 0, i = 0; x < wide; x += 52 * u, i++) if (i % 2) ctx.fillRect(x, 0, 52 * u, LAWN * u);
    ctx.globalAlpha = 1;
  }
  if (sight === 'town') {
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 15 * u;
    ctx.beginPath();
    ctx.moveTo(0, 318 * u);
    ctx.lineTo(wide, 318 * u);
    ctx.stroke();
    [[0.19, 128, 86], [0.5, 146, 74], [0.81, 128, 92]].forEach(([x, w, h], i) => paintHouse(ctx, at(x), 292 * u, w * u, h * u, ROOFS[(i + Math.floor(seeds[0] * 5)) % 5], u));
  }
  if (sight === 'pond') {
    const [x, y, rx, ry] = [at(0.5), 252 * u, 158 * u, 72 * u];
    oval(ctx, x, y + 5 * u, rx + 14 * u, ry + 12 * u, '#d9cf9e');
    oval(ctx, x, y, rx + 5 * u, ry + 4 * u, '#3b9bd6');
    oval(ctx, x, y + 5 * u, rx, ry, shaded(ctx, 0, y - ry, 0, y + ry, ['#58bdf0', '#7ed4fa']));
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 4 * u;
    ctx.lineCap = 'round';
    for (const [dx, dy, w] of [[-80, -22, 40], [54, -34, 54], [-22, 40, 48], [96, 26, 30]]) {
      ctx.beginPath();
      ctx.moveTo(x + dx * u, y + dy * u);
      ctx.lineTo(x + (dx + w) * u, y + dy * u);
      ctx.stroke();
    }
    for (const [dx, dy] of [[-98, 24], [-70, 36], [108, -8]]) oval(ctx, x + dx * u, y + dy * u, 14 * u, 9 * u, '#5fb54a');
    // A little sailing boat.
    slab(ctx, x - 4 * u, y - 4 * u, 62 * u, 17 * u, 8 * u, '#e8643f');
    slab(ctx, x + 2 * u, y - 4 * u, 50 * u, 6 * u, 3 * u, '#ffb38f');
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(x + 27 * u, y - 72 * u);
    ctx.lineTo(x + 27 * u, y - 10 * u);
    ctx.lineTo(x + 60 * u, y - 14 * u);
    ctx.fill();
    ctx.fillStyle = '#ffd24a';
    ctx.beginPath();
    ctx.moveTo(x + 22 * u, y - 60 * u);
    ctx.lineTo(x + 22 * u, y - 10 * u);
    ctx.lineTo(x + 0 * u, y - 14 * u);
    ctx.fill();
  }
  if (sight === 'market') [[0.19, '#ef5350'], [0.5, '#3b9be8'], [0.81, '#58b947']].forEach(([x, color]) => paintStall(ctx, at(x), 322 * u, color, u));
  if (sight === 'meadow') {
    // Rows of flowers.
    for (let row = 0; row < 5; row++) {
      const y = (196 + row * 36) * u;
      slab(ctx, at(0.16), y - 12 * u, at(0.7), 24 * u, 12 * u, 'rgba(70,120,30,.28)');
      const color = ['#ff6f91', '#ffd23f', '#fff', '#b06be8', '#ff9142'][(row + Math.floor(seeds[1] * 5)) % 5];
      for (let x = at(0.16) + 12 * u, i = 0; x < at(0.86) - 6 * u; x += 17 * u, i++) {
        const dy = (seeds[(i + row * 7) % seeds.length] - 0.5) * 5 * u;
        oval(ctx, x, y + dy, 7.4 * u, 7 * u, color);
        oval(ctx, x, y + dy - 0.6 * u, 2.6 * u, 2.5 * u, color === '#ffd23f' ? '#e8872c' : '#ffd23f');
      }
    }
  }
  if (sight === 'blossom' || sight === 'park' || sight === 'pond') {
    for (let i = 0; i < 26; i++) oval(ctx, seeds[i] * wide, (120 + seeds[i + 26] * 235) * u, 3.4 * u, 3 * u, sight === 'blossom' ? '#ffc3da' : i % 3 ? '#fff' : '#ffe14d');
  }
}

// `width` is how long this stretch is; it is painted for the screen that `renderer` is laid out for.
export function paintStreet(renderer, name, number, width) {
  const { height, u, theme, split, yardTop, yardBottom, outLane, ring, stage } = renderer;
  const look = lookOf(theme);
  const sight = sightOf(number);
  let seed = number * 7919 + 13;
  const seeds = Array.from({ length: 80 }, () => ((seed = (seed * 48271) % 2147483647) / 2147483647));
  const ratio = Math.min(2, renderer.ratio * 1.1, 4000 / width, 4000 / height);
  const [across, down] = [Math.round(width * ratio), Math.round(height * ratio)];

  // Where the yard's upper edge leaves the screen of the stop before.
  const ends = yardEdge({ left: split, right: renderer.width, cx: ring.cx, u, yardTop }).slice(-2);
  const share = Math.max(0, Math.min(1, (renderer.width - ends[0].x) / (ends[1].x - ends[0].x)));
  const top = ends[0].y + (ends[1].y - ends[0].y) * share;
  const rest = inStrips(stage, stage.openBackdrop(name, across, down), across, down, (ctx) => {
    ctx.scale(across / width, down / height);
    paintAll(ctx);
  });
  return { number, sight, seeds, top, rest };

  function paintAll(ctx) {
    paintTiles(ctx, 0, width, split ? height : yardBottom, u, look);

    if (split) paintLot(ctx, 0, yardBottom, width, height - yardBottom, look);
    const fill = shaded(ctx, 0, yardTop, 0, yardBottom, look.yard);
    const turn = width + BEND.x * u;
    const mid = (top + yardBottom) / 2;
    const half = (yardBottom - top) / 2;
    if (split) {
      // Along, then round to the right hand side and out of the picture at the bottom.
      const r = BEND.radius * u;
      const path = () => {
        ctx.beginPath();
        ctx.moveTo(-20, mid);
        ctx.lineTo(turn - r, mid);
        ctx.quadraticCurveTo(turn, mid, turn, mid + r * GROUND);
        ctx.lineTo(turn, height + 20);
      };
      ctx.lineJoin = 'round';
      for (const [style, wide, dy] of [[look.shadow, half * 2 + 13 * u, 4 * u], [look.kerbSide, half * 2 + 12 * u, 1.4 * u], [look.kerb, half * 2 + 11 * u, -0.8 * u], [fill, half * 2, 0]]) {
        ctx.save();
        ctx.translate(0, dy);
        path();
        ctx.strokeStyle = style;
        ctx.lineWidth = wide;
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.fillStyle = fill;
      ctx.fillRect(0, top, width, yardBottom - top);
      kerb(ctx, [{ x: -20, y: top - 6 * u }, { x: 0, y: top }, { x: 24 * u, y: top + 3 * u }, { x: width - 24 * u, y: top + 3 * u }, { x: width, y: top }, { x: width + 20, y: top - 6 * u }], look, u, 7);
    }
    ctx.fillStyle = theme === 'dark' ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.6)';
    for (let x = 34 * u; x < (split ? turn - 70 * u : width - 40 * u); x += 61 * u) {
      ctx.beginPath();
      ctx.roundRect(x, outLane + 34 * u, 34 * u, 5 * u, 2.5 * u);
      ctx.fill();
    }

    // The green (or, at the market, the square) behind the people.
    const [b, r] = [LAWN * u, CORNER * u];
    ctx.beginPath();
    ctx.roundRect(-1, -60 * u, width + 2, b + 60 * u, r);
    ctx.fillStyle = shaded(ctx, 0, 0, 0, b, (GREENS[theme] ?? GREENS.light)[sight]);
    ctx.fill();
    ctx.save();
    ctx.clip();
    paintSight(ctx, sight, width, u, seeds);
    if (theme === 'dark' && ['town', 'pond', 'market', 'meadow', 'blossom'].includes(sight)) {
      ctx.fillStyle = 'rgba(16,22,52,.5)';
      ctx.fillRect(0, 0, width, b);
    }
    ctx.restore();
    const corner = (cx, from) => [0, 1, 2, 3, 4, 5].map((i) => { const a = from + (i / 5) * (Math.PI / 2); return { x: cx + Math.cos(a) * r, y: b - r + Math.sin(a) * r }; });
    kerb(ctx, [{ x: 0, y: -60 * u }, ...corner(r, Math.PI / 2).reverse(), ...corner(width - r, 0).reverse(), { x: width, y: -60 * u }], look, u, 8);

    if (!split) {
      paintLot(ctx, 0, yardBottom, width, height - yardBottom, look);
      ctx.fillStyle = look.shadow;
      ctx.fillRect(0, yardBottom + 2 * u, width, 5 * u);
      ctx.fillStyle = look.kerbSide;
      ctx.fillRect(0, yardBottom - 3 * u, width, 6 * u);
      ctx.fillStyle = look.kerb;
      ctx.fillRect(0, yardBottom - 4 * u, width, 5 * u);
    } else {
      kerb(ctx, [{ x: 0, y: yardBottom + 8 * u }, { x: 0, y: height + 20 }], look, u, 8);
      // A rail towards the car park that stands right beside this stretch.
      kerb(ctx, [{ x: width - 1 * u, y: b - r }, { x: width - 1 * u, y: height + 20 }], look, u, 8);
    }
  }
}

// Open ground below every stop: the place where the levels can be chosen. Pale bays are marked on it.
export function paintField(renderer, name) {
  const { width, height, u, theme, stage } = renderer;
  const look = lookOf(theme);
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1.5, renderer.ratio);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / width, canvas.height / height);
  ctx.fillStyle = look.lot.at(-1);
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = theme === 'dark' ? 'rgba(200,210,255,.09)' : 'rgba(255,255,255,.42)';
  ctx.lineWidth = 5 * u;
  ctx.lineCap = 'round';
  // One row of bays along the bottom, where a few buses wait.
  const [w, h] = [84 * u, 122 * u];
  const y = height - h - 26 * u;
  ctx.beginPath();
  ctx.moveTo(-20, y + h);
  ctx.lineTo(width + 20, y + h);
  for (let x = (width / 2 + w / 2) % w; x < width + w; x += w) {
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + h);
  }
  ctx.stroke();
  stage.setBackdrop(canvas, name);
}
