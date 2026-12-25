import { CAR_TYPES, GARAGE_SIZE } from './geometry.js';

export const PALETTE = [
  { light: '#ff8f8a', top: '#f2474f', side: '#b8232f', dark: '#7d1120' },
  { light: '#7fb8ff', top: '#2f7df0', side: '#1a50b4', dark: '#0f3179' },
  { light: '#ffe88a', top: '#ffc91f', side: '#d08f00', dark: '#8a5c00' },
  { light: '#86e5a4', top: '#2dba63', side: '#178044', dark: '#0b5129' },
  { light: '#c9a0ff', top: '#9450ec', side: '#6229ae', dark: '#3f1579' },
  { light: '#ffbd7a', top: '#ff861c', side: '#c25600', dark: '#823700' },
  { light: '#ffc0e2', top: '#ff79bf', side: '#cf3f8d', dark: '#8d215c' },
  { light: '#94f2f2', top: '#1cc7d3', side: '#0b8791', dark: '#04575f' },
];
const MYSTERY = { light: '#b9c1d0', top: '#838ca0', side: '#535b6e', dark: '#333a4a' };
const PAIR_COLORS = ['#ffd23f', '#dfe8f5', '#ffa264'];
const INK = '#27304a';
const SKIN = ['#ffd9b8', '#f3bd92', '#c98a5e'];
const HAIR = ['#4a3427', '#2b2530', '#8a5a2e'];

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fillRound(ctx, x, y, w, h, r, fill) {
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillCircle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function gradient(ctx, x0, y0, x1, y1, ...colors) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  return g;
}

function screenGradient(ctx, heading, reach, ...colors) {
  const x = -Math.sin(heading) * reach;
  const y = -Math.cos(heading) * reach;
  return gradient(ctx, x, y, -x, -y, ...colors);
}

const SHAPES = {
  s: { corner: 0.34, windshield: 0.2, rear: 0.36, windows: 1 },
  m: { corner: 0.24, windshield: 0.38, rear: 0.43, windows: 3 },
  l: { corner: 0.17, windshield: 0.44, rear: 0.465, windows: 6 },
};

export function paintCar(ctx, { type, color, mystery, heading, scale, showSeats }) {
  const paint = mystery ? MYSTERY : PALETTE[color];
  const spec = CAR_TYPES[type];
  const shape = SHAPES[type];
  const L = spec.length * scale;
  const W = spec.width * scale;
  const corner = W * shape.corner;
  const depth = Math.max(3, scale * { s: 1.2, m: 1.6, l: 2 }[type]);
  const at = (offset, draw) => {
    ctx.save();
    ctx.translate(0, offset);
    ctx.rotate(heading);
    draw();
    ctx.restore();
  };

  at(depth * 0.5 + 2, () => fillRound(ctx, -L / 2 - 1, -W / 2 - 1, L + 2, W + 2, corner + 1, 'rgba(25,30,55,.26)'));
  at(depth * 0.5, () => {
    const axles = type === 'l' ? [-0.34, -0.2, 0.32] : [-0.3, 0.3];
    for (const axle of axles) fillRound(ctx, axle * L - W * 0.15, -W / 2 - scale * 0.25, W * 0.3, W + scale * 0.5, W * 0.08, '#20263a');
  });
  for (let step = depth * 0.4; step > -depth * 0.5; step -= 0.7) {
    const height = 0.5 - step / depth;
    const glass = type !== 's' && height > 0.42 && height < 0.78;
    at(step, () => fillRound(ctx, -L / 2, -W / 2, L, W, corner, glass ? '#31456d' : height < 0.2 ? paint.dark : paint.side));
  }

  at(-depth * 0.5, () => {
    fillRound(ctx, -L / 2, -W / 2, L, W, corner, screenGradient(ctx, heading, W * 0.8, paint.light, paint.top, paint.top));
    roundRect(ctx, -L / 2 + 0.6, -W / 2 + 0.6, L - 1.2, W - 1.2, corner - 0.6);
    ctx.strokeStyle = screenGradient(ctx, heading, W * 0.7, 'rgba(255,255,255,.85)', 'rgba(255,255,255,.08)', 'rgba(0,0,0,.12)');
    ctx.lineWidth = Math.max(0.8, scale * 0.22);
    ctx.stroke();

    const glass = screenGradient(ctx, heading, W * 0.6, '#a8dcff', '#4c7fb4', '#2c4a7c');
    const front = shape.windshield * L;
    const pane = W * { s: 0.24, m: 0.19, l: 0.15 }[type];
    ctx.beginPath();
    ctx.moveTo(front - pane, -W * 0.33);
    ctx.quadraticCurveTo(front + pane * 0.1, -W * 0.42, front, -W * 0.4);
    ctx.quadraticCurveTo(front + pane * 0.55, 0, front, W * 0.4);
    ctx.quadraticCurveTo(front + pane * 0.1, W * 0.42, front - pane, W * 0.33);
    ctx.closePath();
    ctx.fillStyle = glass;
    ctx.fill();
    fillRound(ctx, -shape.rear * L, -W * 0.33, W * 0.11, W * 0.66, W * 0.05, glass);

    for (const side of [-1, 1]) {
      fillRound(ctx, L / 2 - W * 0.12, side * W * 0.31 - W * 0.09, W * 0.1, W * 0.18, W * 0.05, '#fffbd6');
      fillRound(ctx, -L / 2 + W * 0.02, side * W * 0.33 - W * 0.08, W * 0.07, W * 0.16, W * 0.03, '#ff5b52');
      fillRound(ctx, front - pane * 0.5, side * W * 0.56 - W * 0.05, W * 0.14, W * 0.1, W * 0.04, paint.dark);
    }

    if (type === 's') {
      fillRound(ctx, -L * 0.31, -W * 0.36, L * 0.44, W * 0.72, W * 0.2, screenGradient(ctx, heading, W * 0.5, paint.light, paint.top));
    } else {
      const from = -shape.rear * L + W * 0.17;
      const span = front - pane - W * 0.06 - from;
      const slot = span / shape.windows;
      for (let i = 0; i < shape.windows; i++) {
        for (const side of [-1, 1]) {
          fillRound(ctx, from + slot * i + slot * 0.1, side * W * 0.43 - W * 0.045, slot * 0.8, W * 0.09, W * 0.03, '#35507f');
        }
      }
      fillRound(ctx, from, -W * 0.34, span, W * 0.68, W * 0.13, screenGradient(ctx, heading, W * 0.5, paint.light, paint.top));
    }
    if (type === 'l') {
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      for (const side of [-1, 1]) ctx.fillRect(-L * 0.42, side * W * 0.29 - W * 0.018, L * 0.8, W * 0.036);
      fillRound(ctx, L * 0.25, -W * 0.18, W * 0.28, W * 0.36, W * 0.06, paint.side);
      for (let i = 0; i < 3; i++) fillRound(ctx, L * 0.25 + W * (0.05 + i * 0.075), -W * 0.13, W * 0.035, W * 0.26, 1, paint.light);
    }
    if (type === 'm') {
      ctx.strokeStyle = 'rgba(255,255,255,.8)';
      ctx.lineWidth = Math.max(0.8, W * 0.035);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-L * 0.36, side * W * 0.27);
        ctx.lineTo(L * 0.2, side * W * 0.27);
        ctx.stroke();
      }
    }

    paintArrow(ctx, L * { s: 0.09, m: 0.09, l: 0.06 }[type], W * { s: 0.25, m: 0.26, l: 0.25 }[type], L * { s: 0.14, m: 0.13, l: 0.13 }[type], paint.dark);
    if (showSeats) paintSeatLabel(ctx, -L * { s: 0.26, m: 0.25, l: 0.27 }[type], heading, W * { s: 0.48, m: 0.5, l: 0.5 }[type], mystery ? '?' : spec.capacity, paint.dark);
  });
}

function paintArrow(ctx, x, half, reach, outline) {
  ctx.beginPath();
  ctx.moveTo(x - reach, 0);
  ctx.lineTo(x + reach, 0);
  ctx.moveTo(x + reach - half * 0.75, -half * 0.78);
  ctx.lineTo(x + reach, 0);
  ctx.lineTo(x + reach - half * 0.75, half * 0.78);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = outline;
  ctx.globalAlpha *= 0.55;
  ctx.lineWidth = half * 0.95;
  ctx.stroke();
  ctx.globalAlpha /= 0.55;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = half * 0.52;
  ctx.stroke();
}

function paintSeatLabel(ctx, x, heading, size, label, outline) {
  ctx.save();
  ctx.translate(x, 0);
  ctx.rotate(-heading);
  ctx.font = `900 ${size}px ui-rounded, system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = size * 0.24;
  ctx.strokeText(label, 0, size * 0.05);
  ctx.fillStyle = '#fff';
  ctx.fillText(label, 0, size * 0.05);
  ctx.restore();
}

export const PERSON_SIZE = { width: 26, height: 34 };

export function paintPerson(ctx, color, look) {
  const paint = PALETTE[color];
  const skin = SKIN[look % SKIN.length];
  const hair = HAIR[look % HAIR.length];
  ctx.beginPath();
  ctx.ellipse(0, 13, 7.5, 2.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40,50,40,.25)';
  ctx.fill();
  fillRound(ctx, -4.3, 7, 3.7, 6.2, 1.6, INK);
  fillRound(ctx, 0.6, 7, 3.7, 6.2, 1.6, INK);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 5.2, 1.5);
    ctx.rotate(side * -0.28);
    fillRound(ctx, -1.6, 0, 3.2, 7.2, 1.6, paint.side);
    fillCircle(ctx, 0, 7.3, 1.5, skin);
    ctx.restore();
  }
  fillRound(ctx, -5.4, -0.5, 10.8, 10.6, 4, gradient(ctx, 0, 0, 0, 10, paint.light, paint.top, paint.top));
  roundRect(ctx, -5.4, -0.5, 10.8, 10.6, 4);
  ctx.strokeStyle = paint.side;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  if (look === 1) {
    fillCircle(ctx, -5.8, -5, 2.6, hair);
    fillCircle(ctx, 5.8, -5, 2.6, hair);
  }
  fillCircle(ctx, 0, -6, 6.5, skin);
  ctx.beginPath();
  ctx.arc(0, -7, 6.7, Math.PI * 1.02, Math.PI * 1.98);
  ctx.closePath();
  ctx.fillStyle = look === 1 ? hair : gradient(ctx, 0, -14, 0, -7, paint.light, paint.top);
  ctx.fill();
  if (look === 1) {
    ctx.beginPath();
    ctx.arc(0, -7.6, 6.9, Math.PI * 1.12, Math.PI * 1.88);
    ctx.strokeStyle = paint.top;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  } else {
    fillRound(ctx, -7.4, -8.4, 14.8, 2.3, 1.1, paint.side);
    if (look === 2) fillCircle(ctx, 0, -14, 2.1, '#fff');
  }
  for (const side of [-1, 1]) {
    fillCircle(ctx, side * 2.4, -4.4, 0.95, INK);
    fillCircle(ctx, side * 4.2, -2.6, 1.1, 'rgba(255,110,110,.38)');
  }
  ctx.beginPath();
  ctx.arc(0, -3.3, 1.7, 0.25, Math.PI - 0.25);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

export function paintBadge(ctx, kind, pair, r) {
  fillCircle(ctx, 0, 1.2, r, 'rgba(20,25,45,.35)');
  fillCircle(ctx, 0, 0, r, INK);
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.8, 0, Math.PI * 2);
  ctx.strokeStyle = ctx.fillStyle = PAIR_COLORS[pair];
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.lineWidth = r * 0.22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (kind === 'lock') {
    ctx.arc(0, -r * 0.14, r * 0.26, Math.PI, 0);
    ctx.stroke();
    fillRound(ctx, -r * 0.43, -r * 0.12, r * 0.86, r * 0.62, r * 0.14, PAIR_COLORS[pair]);
    fillCircle(ctx, 0, r * 0.17, r * 0.11, INK);
  } else {
    ctx.arc(-r * 0.28, 0, r * 0.23, 0, Math.PI * 2);
    ctx.moveTo(-r * 0.05, 0);
    ctx.lineTo(r * 0.55, 0);
    ctx.lineTo(r * 0.55, r * 0.26);
    ctx.moveTo(r * 0.28, 0);
    ctx.lineTo(r * 0.28, r * 0.2);
    ctx.stroke();
  }
}

export function paintGarage(ctx, angle, scale, remaining) {
  const size = GARAGE_SIZE * scale;
  const half = size / 2;
  const heading = (angle * Math.PI) / 180;
  const lift = scale * 1.6;
  const at = (offset, draw) => {
    ctx.save();
    ctx.translate(0, offset);
    ctx.rotate(heading);
    draw();
    ctx.restore();
  };
  at(lift * 0.5 + 2, () => fillRound(ctx, -half - 1, -half - 1, size + 2, size + 2, size * 0.12, 'rgba(25,30,55,.28)'));
  for (let step = lift * 0.5; step > -lift * 0.5; step -= 0.7) at(step, () => fillRound(ctx, -half, -half, size, size, size * 0.1, '#8a5141'));
  at(-lift * 0.5, () => {
    fillRound(ctx, -half, -half, size, size, size * 0.1, '#ffe9cc');
    fillRound(ctx, -half + size * 0.06, -half + size * 0.06, size * 0.72, size * 0.88, size * 0.07, screenGradient(ctx, heading, half, '#ff9c7a', '#e8633f'));
    ctx.strokeStyle = 'rgba(140,45,25,.35)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      const y = -half + size * (0.06 + 0.147 * i);
      ctx.beginPath();
      ctx.moveTo(-half + size * 0.06, y);
      ctx.lineTo(half - size * 0.22, y);
      ctx.stroke();
    }
    ctx.save();
    roundRect(ctx, half - size * 0.18, -half + size * 0.05, size * 0.14, size * 0.9, 2);
    ctx.clip();
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#27304a' : '#ffd23f';
      ctx.fillRect(half - size * 0.18, -half + (size * i) / 8, size * 0.14, size / 8);
    }
    ctx.restore();
  });
  const r = size * 0.27;
  fillCircle(ctx, 0, -lift * 0.5, r, '#fff');
  ctx.font = `900 ${r * 1.4}px ui-rounded, system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = INK;
  ctx.fillText(String(remaining), 0, -lift * 0.5 + r * 0.08);
}

export function paintHelicopter(ctx, time) {
  ctx.save();
  ctx.strokeStyle = 'rgba(39,48,74,.7)';
  ctx.lineWidth = 1.5;
  fillRound(ctx, -2.5, 8, 5, 25, 2.5, '#d64545');
  fillRound(ctx, -8, 28, 16, 4.5, 2, '#ffd23f');
  for (const side of [-1, 1]) fillRound(ctx, side * 13 - 1.5, -11, 3, 23, 1.5, INK);
  ctx.beginPath();
  ctx.moveTo(-13, 0);
  ctx.lineTo(13, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, 10.5, 15, 0, 0, Math.PI * 2);
  ctx.fillStyle = gradient(ctx, -9, 0, 9, 0, '#ff8d80', '#ee4b4b', '#c62f3b');
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -6.5, 7.2, 6.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = gradient(ctx, 0, -13, 0, 0, '#e4f7ff', '#74bdea');
  ctx.fill();
  ctx.rotate(time / 26);
  fillCircle(ctx, 0, 0, 30, 'rgba(255,255,255,.16)');
  fillRound(ctx, -30, -2, 60, 4, 2, 'rgba(39,48,74,.72)');
  fillRound(ctx, -2, -30, 4, 60, 2, 'rgba(39,48,74,.72)');
  fillCircle(ctx, 0, 0, 3.4, '#ffd23f');
  ctx.restore();
}

function paintTree(ctx, x, y, r) {
  ctx.beginPath();
  ctx.ellipse(x + r * 0.15, y + r * 0.95, r * 0.95, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(35,85,45,.28)';
  ctx.fill();
  fillRound(ctx, x - r * 0.13, y + r * 0.3, r * 0.26, r * 0.7, 2, '#8a5a38');
  const blobs = [[-0.5, 0.15, 0.55], [0.5, 0.15, 0.55], [0, 0.25, 0.6], [0, -0.35, 0.68]];
  for (const [dx, dy, s] of blobs) fillCircle(ctx, x + dx * r, y + dy * r + 2, s * r, '#2f8f4e');
  for (const [dx, dy, s] of blobs) fillCircle(ctx, x + dx * r, y + dy * r, s * r * 0.95, '#48b563');
  fillCircle(ctx, x - r * 0.2, y - r * 0.5, r * 0.36, '#77d483');
}

function paintFlower(ctx, x, y, color) {
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    fillCircle(ctx, x + Math.cos(a) * 2, y + Math.sin(a) * 2, 1.5, color);
  }
  fillCircle(ctx, x, y, 1.3, '#ffd23f');
}

export function paintLawn(ctx, width, height, top) {
  ctx.fillStyle = gradient(ctx, 0, 0, 0, height, '#b9eb8b', '#8fd36b');
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.13)';
  for (let x = -height; x < width; x += 56) {
    ctx.beginPath();
    ctx.moveTo(x, height);
    ctx.lineTo(x + height, 0);
    ctx.lineTo(x + height + 28, 0);
    ctx.lineTo(x + 28, height);
    ctx.fill();
  }
  ctx.restore();
  const petals = ['#ffffff', '#ff9ccb', '#fff0a3'];
  [[0.56, 0.12], [0.68, 0.08], [0.8, 0.14], [0.95, 0.5], [0.06, 0.93], [0.22, 0.9], [0.36, 0.95], [0.93, 0.95]].forEach(
    ([fx, fy], i) => paintFlower(ctx, fx * width, top + fy * (height - top), petals[i % 3]),
  );
}

export function paintPath(ctx, points) {
  for (const [color, width, offset] of [['rgba(60,110,50,.3)', 38, 3], ['#d9b98a', 36, 0], ['#fbe8c6', 30, 0]]) {
    ctx.beginPath();
    points.forEach((p) => ctx.lineTo(p.x, p.y + offset));
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  points.forEach((p, i) => i % 5 === 2 && fillRound(ctx, p.x - 5 + (i % 3) * 3, p.y - 9 + (i % 4) * 5, 7, 3.4, 1.7, 'rgba(205,168,115,.4)'));
}

export function paintStation(ctx, { x, y, w, h }) {
  const wall = y + h * 0.42;
  fillRound(ctx, x + 3, y + 8, w + 2, h - 2, 8, 'rgba(40,80,45,.28)');
  fillRound(ctx, x + 4, wall - 4, w - 8, y + h - wall + 4, 4, gradient(ctx, 0, wall, 0, y + h, '#fff6e2', '#f0dcb8'));
  ctx.fillStyle = '#c9a775';
  ctx.fillRect(x + 4, y + h - 5, w - 8, 5);

  const doorWidth = Math.min(36, w * 0.28);
  const doorX = x + w - doorWidth - 6;
  fillRound(ctx, doorX, wall + 4, doorWidth, y + h - wall - 4, [8, 0, 0, 0], '#4a3a55');
  fillRound(ctx, doorX + 4, wall + 9, doorWidth - 4, y + h - wall - 9, [6, 0, 0, 0], '#2f2740');
  const panes = Math.max(1, Math.floor((doorX - x - 14) / 26));
  for (let i = 0; i < panes; i++) {
    const px = x + 13 + i * 26;
    const ph = Math.max(10, (y + h - wall) * 0.42);
    fillRound(ctx, px, wall + 9, 20, ph, 3, '#fff');
    fillRound(ctx, px + 2, wall + 11, 16, ph - 4, 2, gradient(ctx, px, wall, px + 16, wall + ph, '#c9efff', '#74bfe6'));
  }

  fillRound(ctx, x - 3, y, w + 6, wall - y + 2, [12, 12, 5, 5], '#a8323f');
  fillRound(ctx, x - 3, y, w + 6, wall - y - 2, [12, 12, 5, 5], gradient(ctx, 0, y, 0, wall, '#ff8078', '#df4550'));
  const stripe = (w + 6) / 12;
  for (let i = 0; i < 12; i++) {
    fillRound(ctx, x - 3 + i * stripe, wall - 5, stripe, 11, [0, 0, stripe / 2, stripe / 2], i % 2 ? '#fff' : '#ff6b69');
  }
  const signHeight = Math.min(24, (wall - y) * 0.68);
  const signWidth = signHeight * 3.4;
  const sx = x + w / 2 - signWidth / 2;
  const sy = y + (wall - y - 5 - signHeight) / 2;
  fillRound(ctx, sx, sy + 2, signWidth, signHeight, signHeight / 2, 'rgba(110,20,35,.4)');
  fillRound(ctx, sx, sy, signWidth, signHeight, signHeight / 2, '#fffaf0');
  ctx.fillStyle = '#b32d3c';
  ctx.font = `900 ${signHeight * 0.62}px ui-rounded, system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('候車站', sx + signWidth / 2, sy + signHeight * 0.54);
}

export function paintTrees(ctx, spots) {
  for (const [x, y, r] of spots) paintTree(ctx, x, y, r);
}

export function paintRoads(ctx, width, top, bottom, lot) {
  ctx.fillStyle = gradient(ctx, 0, top, 0, bottom, '#6d7690', '#5a627c');
  ctx.fillRect(0, top, width, bottom - top);
  ctx.fillStyle = '#4c536b';
  ctx.fillRect(0, top, width, 8);
  for (let x = 0; x < width; x += 22) {
    fillRound(ctx, x + 0.5, top, 21, 6, 1.5, (x / 22) % 2 ? '#fff' : '#ff7b72');
  }
  ctx.strokeStyle = 'rgba(255,230,140,.75)';
  ctx.lineWidth = 2;
  ctx.setLineDash([9, 9]);
  roundRect(ctx, lot.x - 13, lot.y - 13, lot.w + 26, lot.h + 25, 16);
  ctx.stroke();
  ctx.setLineDash([]);

  fillRound(ctx, lot.x - 4, lot.y - 2, lot.w + 8, lot.h + 8, 16, '#444b62');
  fillRound(ctx, lot.x - 4, lot.y - 4, lot.w + 8, lot.h + 8, 16, '#f6efe2');
  fillRound(ctx, lot.x, lot.y, lot.w, lot.h, 13, gradient(ctx, 0, lot.y, 0, lot.y + lot.h, '#dfe3ee', '#cbd1e0'));
  ctx.save();
  roundRect(ctx, lot.x, lot.y, lot.w, lot.h, 13);
  ctx.clip();
  const tile = 28;
  for (let row = 0; row * tile < lot.h; row++) {
    for (let col = 0; col * tile < lot.w; col++) {
      if ((row + col) % 2) continue;
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      ctx.fillRect(lot.x + col * tile, lot.y + row * tile, tile, tile);
    }
  }
  ctx.restore();
}

export function paintSlot(ctx, r) {
  fillRound(ctx, r.x, r.y + 2, r.w, r.h, 9, 'rgba(25,30,55,.35)');
  fillRound(ctx, r.x, r.y, r.w, r.h, 9, '#fff');
  fillRound(ctx, r.x + 2.5, r.y + 2.5, r.w - 5, r.h - 5, 7, gradient(ctx, 0, r.y, 0, r.y + r.h, '#434b68', '#596280'));
  const size = Math.min(15, r.w * 0.3);
  fillRound(ctx, r.x + r.w / 2 - size, r.y + r.h / 2 - size, size * 2, size * 2, size * 0.5, 'rgba(255,255,255,.13)');
  ctx.fillStyle = 'rgba(255,255,255,.5)';
  ctx.font = `900 ${size * 1.35}px ui-rounded, system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P', r.x + r.w / 2, r.y + r.h / 2 + 1);
}

export function paintSeatCounter(ctx, seats) {
  ctx.font = '900 14px ui-rounded, system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.max(24, ctx.measureText(String(seats)).width + 12);
  fillRound(ctx, -w / 2, -9, w, 20, 10, 'rgba(25,30,55,.35)');
  fillRound(ctx, -w / 2, -10.5, w, 20, 10, '#fff');
  ctx.fillStyle = INK;
  ctx.fillText(String(seats), 0, 0);
}
