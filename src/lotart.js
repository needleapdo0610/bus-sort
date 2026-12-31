// How the special car parks look: painted ground that never moves, and the few parts that do.
import { GROUND } from './gl.js';
import { lookOf } from './backdrop.js';

const PADS = {
  light: { pad: ['#98a1ba', '#a4adc4'], road: ['#74748f', '#82819e'], line: 'rgba(255,255,255,.62)', plate: ['#dfe6f1', '#b9c4d8'], plateEdge: '#5b62a8', stripe: '#c9d3e4', pit: '#3a3d63', garden: ['#9fd64a', '#6fae2a'] },
  dark: { pad: ['#3a4262', '#414a6c'], road: ['#2b2c46', '#33344f'], street: ['#1b1c30', '#222338'], line: 'rgba(200,210,255,.4)', plate: ['#66708f', '#4c5675'], plateEdge: '#363b78', stripe: '#59637f', pit: '#14162c', garden: ['#4f7a2a', '#365a1c'] },
};

const trace = (ctx, points, close = true) => {
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  if (close) ctx.closePath();
};

function grow(line, by) {
  // Pushes a closed line outwards along the direction its neighbours give it.
  const area = line.reduce((sum, [x, y], i) => { const [a, b] = line[(i + 1) % line.length]; return sum + x * b - a * y; }, 0);
  const way = area > 0 ? 1 : -1;
  return line.map(([x, y], i) => {
    const [ax, ay] = line[(i - 1 + line.length) % line.length];
    const [bx, by_] = line[(i + 1) % line.length];
    const unit = (dx, dy) => { const d = Math.hypot(dx, dy) || 1; return [dx / d, dy / d]; };
    const [p, q] = [unit(x - ax, y - ay), unit(bx - x, by_ - y)];
    const n = [p[1] + q[1], -(p[0] + q[0])];
    const size = Math.max(0.55, (n[0] ** 2 + n[1] ** 2) / 2);
    return [x + (n[0] / size) * by * way, y + (n[1] / size) * by * way];
  });
}

// A white kerb round a piece of ground, as round the yard above.
function kerb(ctx, draw, look, scale, u, wide = 5) {
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const [color, dy, extra] of [[look.shadow, 3.4, 2.4], [look.kerbSide, 1, 0], [look.kerb, -0.8, -0.8]]) {
    ctx.save();
    ctx.translate(0, (dy * u) / GROUND);
    ctx.beginPath();
    draw(ctx);
    ctx.restore();
    ctx.strokeStyle = color;
    ctx.lineWidth = (wide + extra) * u;
    ctx.stroke();
  }
}

// The road round the flower bed with its four ways out, which show wherever nobody is parked on them.
function paintRoundabout(ctx, lot, lines, tint, look, scale, u, shade) {
  const { bed, middle } = lot.round;
  const half = 3.9;
  const ways = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2);
  ctx.save();
  ctx.beginPath();
  trace(ctx, lines[0]);
  ctx.clip();
  ctx.fillStyle = shade(tint.road, -60, 60);
  ctx.beginPath();
  ctx.arc(0, 0, (middle + half) * scale, 0, Math.PI * 2);
  ctx.fill();
  for (const a of ways) {
    ctx.save();
    ctx.rotate(a);
    ctx.fillRect(0, (middle - half) * scale, 200 * scale, half * 2 * scale);
    // Arrows on the road show which way everybody goes.
    ctx.strokeStyle = tint.line;
    ctx.lineWidth = 0.9 * scale;
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const at of [10, 22, 34, 46]) {
      ctx.beginPath();
      ctx.moveTo((at - 1.5) * scale, (middle - 1.9) * scale);
      ctx.lineTo((at + 0.6) * scale, middle * scale);
      ctx.lineTo((at - 1.5) * scale, (middle + 1.9) * scale);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
  const draw = (c) => { c.moveTo(bed * scale, 0); c.arc(0, 0, bed * scale, 0, Math.PI * 2); };
  ctx.beginPath();
  draw(ctx);
  ctx.fillStyle = shade(tint.garden, -10, 10);
  ctx.fill();
  kerb(ctx, draw, look, scale, u);
}

export function paintLot(ctx, view) {
  const { lot } = view.level;
  if (!lot) return;
  const { scale, u, theme, originX, originY } = view;
  const look = lookOf(theme);
  const tint = PADS[theme] ?? PADS.light;
  const at = (points) => points.map(([x, y]) => [x * scale, y * scale]);
  const shade = (colors, from, to) => {
    const fill = ctx.createLinearGradient(0, from * scale, 0, to * scale);
    colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
    return fill;
  };
  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(1, GROUND);
  if (lot.kind === 'outline') {
    const lines = lot.lines.map((line, i) => at(grow(line, i ? -2 : 2)));
    ctx.beginPath();
    for (const line of lines) trace(ctx, line);
    ctx.fillStyle = shade(tint.pad, -60, 60);
    ctx.fill('evenodd');
    if (lot.round) paintRoundabout(ctx, lot, lines, tint, look, scale, u, shade);
    else if (lines[1]) {
      ctx.beginPath();
      trace(ctx, lines[1]);
      ctx.fillStyle = shade(tint.garden, -20, 20);
      ctx.fill();
    }
    for (const line of lot.round ? lines.slice(0, 1) : lines) kerb(ctx, (c) => trace(c, line), look, scale, u);
  }
  if (lot.kind === 'streets') {
    const top = ((view.split ? 0 : view.yardBottom + 6 * u) - originY) / GROUND / scale;
    const half = lot.street / 2;
    const far = 200;
    // Streets run out of the picture on every side; the one going up meets the road.
    const b = (view.height - originY) / GROUND / scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-far * scale, top * scale, far * 2 * scale, 400 * scale);
    ctx.clip();
    const roads = (c) => { for (const x of lot.xs) c.rect((x - half) * scale, (top - 5) * scale, half * 2 * scale, (b - top + 5) * scale); for (const y of lot.ys) c.rect(-far * scale, (y - half) * scale, far * 2 * scale, half * 2 * scale); };
    ctx.beginPath();
    roads(ctx);
    ctx.fillStyle = shade(tint.street ?? tint.road, -60, 60);
    ctx.fill();
    ctx.setLineDash([3.4 * scale, 3 * scale]);
    ctx.strokeStyle = tint.line;
    ctx.lineWidth = 0.7 * scale;
    ctx.beginPath();
    const clear = half + 1;
    for (const x of lot.xs) for (const [from, to] of [[top, lot.ys[0] - clear], ...lot.ys.map((y, i) => [y + clear, (lot.ys[i + 1] ?? b + clear) - clear])]) { ctx.moveTo(x * scale, from * scale); ctx.lineTo(x * scale, to * scale); }
    for (const y of lot.ys) for (const side of [-1, 1]) { ctx.moveTo(side * clear * scale, y * scale); ctx.lineTo(side * far * scale, y * scale); }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
    for (const [x0, y0, x1, y1] of lot.pads) {
      const draw = (c) => c.roundRect((x0 - 0.4) * scale, (y0 - 0.4) * scale, (x1 - x0 + 0.8) * scale, (y1 - y0 + 0.8) * scale, 3.4 * scale);
      ctx.beginPath();
      draw(ctx);
      ctx.fillStyle = shade(tint.pad, -60, 60);
      ctx.fill();
      kerb(ctx, draw, look, scale, u);
    }
  }
  if (lot.kind === 'lanes') {
    const half = lot.pitch / 2;
    const [l, r, b] = [lot.xs[0] - half, lot.xs.at(-1) + half, lot.depth + 1];
    const draw = (c) => c.roundRect(l * scale, -2.6 * scale, (r - l) * scale, (b + 2.6) * scale, 3.4 * scale);
    ctx.beginPath();
    draw(ctx);
    ctx.fillStyle = shade(tint.pad, 0, lot.depth);
    ctx.fill();
    ctx.strokeStyle = tint.line;
    ctx.lineWidth = 0.75 * scale;
    ctx.beginPath();
    lot.xs.slice(1).forEach((x) => { ctx.moveTo((x - half) * scale, -1 * scale); ctx.lineTo((x - half) * scale, (b - 1) * scale); });
    ctx.stroke();
    kerb(ctx, draw, look, scale, u);
  }
  if (lot.kind === 'train') {
    const lane = at(lot.lane);
    for (const [color, wide] of [[look.shadow, 12.6], [look.kerb, 11.4], [tint.road[1], 9.8]]) {
      ctx.beginPath();
      trace(ctx, lane, false);
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = color;
      ctx.lineWidth = wide * scale;
      ctx.stroke();
    }
    // The end the last bus came from is closed; the other one leads out.
    const [[ex, ey], [bx, by]] = [lane.at(-1), lane.at(-2)];
    const half = (5.2 * scale) / Math.hypot(ex - bx, ey - by);
    kerb(ctx, (c) => { c.moveTo(ex - (ey - by) * half, ey + (ex - bx) * half); c.lineTo(ex + (ey - by) * half, ey - (ex - bx) * half); }, look, scale, u, 4);
    ctx.lineCap = 'butt';
    ctx.setLineDash([2.4 * scale, 3.4 * scale]);
    ctx.beginPath();
    trace(ctx, lane, false);
    ctx.strokeStyle = tint.line;
    ctx.lineWidth = 0.6 * scale;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (lot.kind === 'lift') {
    const draw = (c) => c.roundRect((-lot.w - 1.6) * scale, (-lot.h - 1.6) * scale, (lot.w * 2 + 3.2) * scale, (lot.h * 2 + 3.2) * scale, 3 * scale);
    ctx.beginPath();
    draw(ctx);
    ctx.fillStyle = tint.pit;
    ctx.fill();
    kerb(ctx, draw, look, scale, u);
  }
  ctx.restore();
}

function plate(ctx, wide, tint, radius) {
  const fill = ctx.createRadialGradient(-radius * 0.3, -radius * 0.4, radius * 0.1, 0, 0, radius);
  fill.addColorStop(0, tint.plate[0]);
  fill.addColorStop(1, tint.plate[1]);
  ctx.fillStyle = fill;
  ctx.fill();
}

// The moving ground under the buses. `turn` is how far the round table has come, `sunk` how deep the platform is.
export function drawLot(view, { turn = 0, sunk = 0, coming = [] } = {}) {
  const { stage, scale, theme } = view;
  const { lot } = view.level;
  const tint = PADS[theme] ?? PADS.light;
  const { x, y } = view.lotPose({ x: 0, y: 0, angle: 0 });
  if (lot.kind === 'carousel') {
    // Painted in one size for every level and drawn a little smaller or larger.
    const own = 5.4 * view.u;
    const size = (lot.radius * 2 + 3) * own;
    const grow = scale / own;
    const fine = Math.min(view.ratio, 900 / size);
    view.shadow(x, y + 3 * scale, size * grow * 1.12, size * grow * 1.12, 0, 0.5);
    const rim = stage.picture(`table-rim|${lot.seats}|${lot.radius}`, size, size, (ctx) => {
      for (const [color, r] of [['#fff', lot.radius + 1.2], [tint.plateEdge, lot.radius + 0.3]]) { ctx.beginPath(); ctx.arc(0, 0, r * own, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); }
    }, fine * 0.6);
    stage.drawPicture('ground', rim, x, y + 1.4 * scale, { scaleX: grow, flat: true });
    stage.drawPicture('ground', rim, x, y, { scaleX: grow, flat: true });
    const top = stage.picture(`table|${lot.seats}|${lot.radius}`, size, size, (ctx) => {
      const r = (lot.radius - 1) * own;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      plate(ctx, size, tint, r);
      // One bay for every bus, so that the turning shows.
      ctx.strokeStyle = tint.plateEdge;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.6 * own;
      for (let i = 0; i < lot.seats; i++) {
        const a = ((i + 0.5) / lot.seats) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 9 * own, Math.sin(a) * 9 * own);
        ctx.lineTo(Math.cos(a) * (lot.radius - 2) * own, Math.sin(a) * (lot.radius - 2) * own);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }, fine);
    stage.drawPicture('ground', top, x, y, { scaleX: grow, turn: (turn * Math.PI) / 180, flat: true });
    stage.drawShape('hub', x, y, 0, (turn * Math.PI) / 180, scale, scale, scale, [1, 1, 1]);
  }
  if (lot.kind === 'outline' && lot.lines[1]) {
    const wide = (lot.round?.bed ?? Math.max(...lot.lines[1].map(([a]) => a))) / 8.6;
    const long = (lot.round?.bed ?? Math.max(...lot.lines[1].map(([, b]) => b))) / 8.6;
    stage.drawShape('hub', x, y, 0, 0, wide * scale, long * scale, Math.min(wide, 1.3) * scale, [1, 1, 1]);
  }
  if (lot.kind === 'lift') {
    // Going down it gets darker and a little smaller, so that it stays inside its frame.
    const near = (1 - 0.16 * sunk) * scale;
    stage.drawShape('platform', x, y, -5.2 * sunk * scale, 0, lot.w * near, lot.h * near, scale, [1, 1, 1].map((c) => c * (1 - 0.62 * sunk)));
    // The roofs of the next load show in the front edge of the frame.
    if (coming.length) {
      const [wide, high, pitch] = [3.7, 2.3, 4.5];
      const strip = stage.picture(`load|${coming.join()}|${scale.toFixed(2)}`, (coming.length * pitch + 2) * scale, (high + 2) * scale, (ctx) => {
        ctx.beginPath();
        ctx.roundRect((-(coming.length * pitch) / 2 - 0.4) * scale, (-high / 2 - 0.8) * scale, (coming.length * pitch + 0.8) * scale, (high + 1.6) * scale, 1.6 * scale);
        ctx.fillStyle = tint.pit;
        ctx.fill();
        coming.forEach((color, i) => {
          ctx.beginPath();
          ctx.roundRect((i * pitch - ((coming.length - 1) * pitch) / 2 - wide / 2) * scale, (-high / 2) * scale, wide * scale, high * scale, 0.8 * scale);
          ctx.fillStyle = color;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,.75)';
          ctx.lineWidth = 0.35 * scale;
          ctx.stroke();
        });
      });
      stage.drawPicture('top', strip, x, y + (lot.h + 1.4) * scale * GROUND);
    }
  }
}
