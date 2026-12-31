// Everything that never moves: the tiled square, the ring road with its two feeders, the parking yard and the car park.
import { GROUND } from './gl.js';

const LOOKS = {
  light: {
    tile: ['#c3cfd8', '#bac6cf'], joint: 'rgba(118,134,150,.62)', jointLight: 'rgba(255,255,255,.22)', road: ['#65657f', '#5a5a76'], yard: ['#6d6d8a', '#8685a4'], yardLine: '#6a6a86',
    kerb: '#f3f3f1', kerbSide: '#b3b8c4', shadow: 'rgba(40,42,78,.34)', lot: ['#b4bfd3', '#c7d0e0', '#c3ccdd'], pole: ['#7d93a3', '#566b7c'], lamp: '#f2e58a',
    leaf: ['#c2ee3e', '#7db81a', '#4e8a12'], pot: ['#b6bfcb', '#7f8a9c'],
  },
  dark: {
    tile: ['#46506a', '#3b455f'], joint: 'rgba(20,26,42,.6)', jointLight: 'rgba(255,255,255,.05)', road: ['#2b2c42', '#25263a'], yard: ['#2f3049', '#3a3b57'], yardLine: '#26273c',
    kerb: '#a9b1cd', kerbSide: '#666f92', shadow: 'rgba(0,0,12,.45)', lot: ['#2a3150', '#333b5c', '#2f3757'], pole: ['#5f7085', '#3c4a5e'], lamp: '#ffe98a',
    leaf: ['#7fb23a', '#4f8420', '#325c12'], pot: ['#6a7388', '#454e63'],
  },
};
export const lookOf = (theme) => LOOKS[theme] ?? LOOKS.light;

export function shaded(ctx, x0, y0, x1, y1, colors) {
  const fill = ctx.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((color, i) => fill.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, color));
  return fill;
}

function trace(ctx, points) {
  ctx.beginPath();
  points.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

function arc(cx, cy, rx, ry, from, to) {
  const points = [];
  const steps = Math.ceil(Math.abs(to - from) * 24);
  for (let i = 0; i <= steps; i++) {
    const t = from + ((to - from) * i) / steps;
    points.push({ x: cx + Math.cos(t) * rx, y: cy + Math.sin(t) * ry });
  }
  return points;
}

// A round white rail standing on the ground: its shadow, its shaded side, then its lit top.
export function kerb(ctx, points, look, u, width = 6.5) {
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [color, dx, dy, wide] of [[look.shadow, 1.5, 4.5, width + 2], [look.kerbSide, 0, 1.2, width], [look.kerb, 0, -1, width - 1]]) {
    ctx.save();
    ctx.translate(dx * u, dy * u);
    trace(ctx, points);
    ctx.strokeStyle = color;
    ctx.lineWidth = wide * u;
    ctx.stroke();
    ctx.restore();
  }
}

export function paintTiles(ctx, left, width, height, u, look) {
  ctx.fillStyle = shaded(ctx, 0, 0, 0, height, look.tile);
  ctx.fillRect(left, 0, width, height);
  const middle = left + width / 2;
  // Square slabs seen at an angle: rows grow taller and columns spread out towards the viewer.
  const spread = (y) => 25.4 * u + y * 0.012;
  const columns = Math.ceil(width / 2 / (25 * u)) + 1;
  for (const [color, shift, line] of [[look.jointLight, 1, 1.1], [look.joint, 0, 0.95]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = line * Math.max(0.7, u);
    ctx.beginPath();
    for (let y = 5 * u; y < height; y += 14.6 * u + y * 0.027) {
      ctx.moveTo(left, y + shift);
      ctx.lineTo(left + width, y + shift);
    }
    for (let i = -columns; i <= columns; i++) {
      ctx.moveTo(middle + i * spread(0) + shift, 0);
      ctx.lineTo(middle + i * spread(height) + shift, height);
    }
    ctx.stroke();
  }
}

function paintLamp(ctx, x, y, side, u, look) {
  const px = (v) => v * u;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(side, 1);
  ctx.beginPath();
  ctx.ellipse(px(2), px(2), px(13), px(5), 0, 0, Math.PI * 2);
  ctx.fillStyle = look.shadow;
  ctx.fill();
  ctx.lineCap = 'round';
  for (const [color, wide, dx] of [[look.pole[1], 7, 0], [look.pole[0], 3.6, -1]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = px(wide);
    ctx.beginPath();
    ctx.moveTo(px(dx), 0);
    ctx.lineTo(px(dx - 10), px(-68));
    ctx.lineTo(px(dx + 14), px(-69));
    ctx.stroke();
  }
  ctx.fillStyle = look.pole[1];
  ctx.beginPath();
  ctx.roundRect(px(-7), px(-9), px(14), px(12), px(4));
  ctx.fill();
  ctx.fillStyle = look.pole[0];
  ctx.beginPath();
  ctx.roundRect(px(8), px(-74), px(23), px(8), px(4));
  ctx.fill();
  ctx.fillStyle = look.lamp;
  ctx.beginPath();
  ctx.roundRect(px(13), px(-67.5), px(15), px(3), px(1.5));
  ctx.fill();
  ctx.restore();
}

export function paintPlant(ctx, x, y, u, look) {
  const oval = (dx, dy, rx, ry, fill) => {
    ctx.beginPath();
    ctx.ellipse(x + dx * u, y + dy * u, rx * u, ry * u, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  oval(3, 10, 21, 12, look.shadow);
  ctx.fillStyle = shaded(ctx, x - 17 * u, 0, x + 17 * u, 0, look.pot);
  ctx.beginPath();
  ctx.moveTo(x - 17 * u, y - 1 * u);
  ctx.lineTo(x - 13 * u, y + 12 * u);
  ctx.quadraticCurveTo(x, y + 18 * u, x + 13 * u, y + 12 * u);
  ctx.lineTo(x + 17 * u, y - 1 * u);
  ctx.fill();
  oval(0, -1, 17, 8, look.pot[0]);
  oval(0, -1.5, 13.5, 6, look.leaf[2]);
  // One clipped, egg-shaped bush.
  const fill = ctx.createRadialGradient(x - 4 * u, y - 20 * u, 1 * u, x, y - 10 * u, 21 * u);
  look.leaf.forEach((color, i) => fill.addColorStop(i * 0.5, color));
  oval(0, -11, 12.2, 15.5, fill);
}

// Where the top edge of the yard runs: level under the ring, falling away to both sides of the screen.
export function yardEdge({ left, right, cx, u, yardTop }) {
  const at = (dx, dy) => ({ x: cx + dx * u, y: yardTop + dy * u });
  const points = [{ x: Math.min(left, cx - 294 * u) - 20, y: yardTop + 144 * u }, at(-294, 110), at(-245, 28)];
  const curve = (a, b, c) => {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      points.push({ x: (1 - t) ** 2 * a.x + 2 * t * (1 - t) * b.x + t * t * c.x, y: (1 - t) ** 2 * a.y + 2 * t * (1 - t) * b.y + t * t * c.y });
    }
  };
  curve(at(-245, 28), at(-226, 0), at(-186, 0));
  curve(at(186, 0), at(226, 0), at(245, 28));
  points.push(at(294, 110), { x: Math.max(right, cx + 294 * u) + 20, y: yardTop + 144 * u });
  return points;
}

export function paintBackdrop(ctx, { width, height, u, ring, roads, yardTop, yardBottom, split, theme }) {
  const look = lookOf(theme);
  const { cx, cy, outer, hole, gate } = ring;
  const left = split;
  paintTiles(ctx, left, width - left, split ? height : yardBottom, u, look);
  const edge = yardEdge({ left, right: width, cx, u, yardTop });

  // Asphalt first: feeders, ring and the short apron in front of the opening.
  const road = shaded(ctx, 0, cy - outer * GROUND, 0, yardTop, look.road);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, 0, width - left, height);
  ctx.clip();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  for (const { points, width: wide } of roads) {
    trace(ctx, points);
    ctx.strokeStyle = road;
    ctx.lineWidth = wide;
    ctx.stroke();
  }
  // Rails along the feeders are drawn before the ring's asphalt, which then opens the way in.
  for (const { inside, outside } of roads) {
    kerb(ctx, inside, look, u, 5);
    kerb(ctx, outside, look, u);
  }
  ctx.fillStyle = road;
  ctx.beginPath();
  ctx.ellipse(cx, cy, outer, outer * GROUND, 0, 0, Math.PI * 2);
  ctx.fill();

  // The yard.
  const bottom = split ? yardBottom : yardBottom + 2;
  ctx.beginPath();
  edge.forEach(({ x, y }, i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.lineTo(edge.at(-1).x, bottom);
  ctx.lineTo(edge[0].x, bottom);
  ctx.closePath();
  ctx.save();
  ctx.shadowColor = look.shadow;
  ctx.fillStyle = shaded(ctx, 0, yardTop, 0, yardBottom, look.yard);
  ctx.fill();
  ctx.restore();
  kerb(ctx, edge, look, u, 7);

  // The apron covers the kerb where the ring meets the yard.
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - gate * 1.2, cy + outer * GROUND * 0.6, gate * 2.4, outer * GROUND * 0.6);
  ctx.clip();
  ctx.fillStyle = look.shadow;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 5 * u, outer + 3 * u, (outer + 3 * u) * GROUND, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = road;
  ctx.beginPath();
  ctx.ellipse(cx, cy, outer + 3 * u, (outer + 3 * u) * GROUND, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // The ring's rail runs from each feeder down to the opening; the middle is an island of tiles.
  const reach = outer + 1 * u;
  for (const { side, outside } of roads) {
    const from = Math.atan2((outside[0].y - cy) / GROUND, Math.abs(outside[0].x - cx));
    const turn = (angle) => (side > 0 ? angle : Math.PI - angle);
    kerb(ctx, [outside[1], ...arc(cx, cy, reach, reach * GROUND, turn(from), turn(Math.PI / 2 - ring.gateAngle))], look, u);
  }
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy, hole, hole * GROUND, 0, 0, Math.PI * 2);
  ctx.clip();
  paintTiles(ctx, left, width - left, cy + outer, u, look);
  ctx.restore();
  kerb(ctx, arc(cx, cy, hole, hole * GROUND, 0, Math.PI * 2), look, u, 8);

  for (const side of [-1, 1]) {
    paintLamp(ctx, cx + side * 242 * u, yardTop - 2 * u, -side, u, look);
    paintPlant(ctx, cx + side * 270 * u, yardTop + 27 * u, u, look);
  }
  ctx.restore();

  if (split) {
    paintLot(ctx, 0, 0, split, height, look);
    kerb(ctx, [{ x: split, y: -20 }, { x: split, y: yardBottom - 92 * u }], look, u, 8);
    kerb(ctx, [{ x: split, y: yardBottom - 4 * u }, { x: split, y: height + 20 }], look, u, 8);
    kerb(ctx, [{ x: split, y: yardBottom }, { x: width + 20, y: yardBottom }], look, u, 7);
    return;
  }
  paintLot(ctx, 0, yardBottom, width, height - yardBottom, look);
  ctx.fillStyle = look.shadow;
  ctx.fillRect(0, yardBottom + 2 * u, width, 5 * u);
  ctx.fillStyle = look.kerbSide;
  ctx.fillRect(0, yardBottom - 3 * u, width, 6 * u);
  ctx.fillStyle = look.kerb;
  ctx.fillRect(0, yardBottom - 4 * u, width, 5 * u);
}

export function paintLot(ctx, x, y, width, height, look) {
  ctx.fillStyle = shaded(ctx, 0, y, 0, y + height, look.lot);
  ctx.fillRect(x, y, width, height);
}

// Paints something big in strips. The answer is a list of steps, one for each, to be taken whenever there is time.
const STRIP = 150000;
export function inStrips(stage, whole, width, height, paint) {
  const tall = Math.max(1, Math.ceil(height / Math.ceil((width * height) / STRIP)));
  return Array.from({ length: Math.ceil(height / tall) }, (_, i) => () => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.min(tall, height - i * tall);
    const ctx = canvas.getContext('2d');
    ctx.translate(0, -i * tall);
    paint(ctx);
    stage.strip(whole, canvas, i * tall);
  });
}

// Takes the steps at once, or puts them on the list `later`. `rest` always knows which ones are still to come.
export function takeSteps(rest, later) {
  if (later) later.push(...rest.map(() => () => rest.shift()?.()));
  else for (const step of rest.splice(0)) step();
}
