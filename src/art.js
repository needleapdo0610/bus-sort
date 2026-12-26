import { CAR_TYPES, GARAGE_SIZE } from './geometry.js';

export const PALETTE = [
  { light: '#ff8d88', top: '#f03e48', side: '#b51f30', dark: '#7d1120' },
  { light: '#7db9ff', top: '#2c80f5', side: '#1853bd', dark: '#0f3179' },
  { light: '#fff08f', top: '#ffd11f', side: '#d29500', dark: '#8a5c00' },
  { light: '#a6f77d', top: '#58dc31', side: '#2f9d15', dark: '#1b5f0b' },
  { light: '#d58bff', top: '#ab3cf7', side: '#7a1fc0', dark: '#4d0f80' },
  { light: '#ffb67c', top: '#f8812b', side: '#c25510', dark: '#823700' },
  { light: '#ffaeea', top: '#f56bcf', side: '#c23c9d', dark: '#85206a' },
  { light: '#94f2f2', top: '#1cc7d3', side: '#0b8791', dark: '#04575f' },
];
const MYSTERY = { light: '#b9c1d0', top: '#838ca0', side: '#535b6e', dark: '#333a4a' };
const HELD_ARROW = '#9ea4b4';
const PAIR_COLORS = ['#ffd23f', '#dfe8f5', '#ffa264'];
const INK = '#27304a';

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

const HATCHES = { s: [], m: [-0.3], l: [-0.37, -0.17] };
const ARROWS = { s: { at: 0, reach: 0.25 }, m: { at: 0.09, reach: 0.21 }, l: { at: 0.15, reach: 0.18 } };
const WINDOWS = { s: 2, m: 3, l: 5 };
const GLASS = '#262b4d';

function traceBody(ctx, L, W, mirrors) {
  const half = W * 0.46;
  const back = -L / 2;
  const front = L / 2;
  const r = W * 0.14;
  const nose = W * 0.2;
  const mirror = front - W * 0.4;
  ctx.beginPath();
  ctx.moveTo(back + r, -half);
  for (const side of [-1, 1]) {
    const y = side * half;
    const bulge = mirrors ? side * W * 0.085 : 0;
    const along = -side;
    const near = mirror - along * W * 0.19;
    const far = mirror + along * W * 0.19;
    if (side > 0) {
      ctx.lineTo(front, half - nose);
      ctx.quadraticCurveTo(front, half, front - nose, half);
    }
    ctx.lineTo(near, y);
    ctx.bezierCurveTo(near + along * W * 0.05, y + bulge, near + along * W * 0.08, y + bulge, mirror, y + bulge);
    ctx.bezierCurveTo(far - along * W * 0.08, y + bulge, far - along * W * 0.05, y + bulge, far, y);
    if (side < 0) {
      ctx.lineTo(front - nose, -half);
      ctx.quadraticCurveTo(front, -half, front, -half + nose);
    }
  }
  ctx.lineTo(back + r, half);
  ctx.quadraticCurveTo(back, half, back, half - r);
  ctx.lineTo(back, -half + r);
  ctx.quadraticCurveTo(back, -half, back + r, -half);
  ctx.closePath();
}

function paintLongSide(ctx, L, W, depth, type, paint) {
  const wheel = Math.min(W * 0.17, depth * 0.42);
  for (const place of [0.2, 0.78]) {
    ctx.beginPath();
    ctx.arc(L * place, depth * 0.96, wheel, Math.PI, 0);
    ctx.fillStyle = GLASS;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(L * place, depth * 0.96, wheel * 0.45, Math.PI, 0);
    ctx.fillStyle = '#c9cde0';
    ctx.fill();
  }
  const count = WINDOWS[type];
  const from = L * 0.09;
  const pitch = (L * 0.8) / count;
  for (let i = 0; i < count; i++) {
    fillRound(ctx, from + i * pitch, depth * 0.16, pitch * 0.84, depth * 0.34, depth * 0.1, GLASS);
    fillRound(ctx, from + i * pitch + pitch * 0.1, depth * 0.2, pitch * 0.3, depth * 0.1, depth * 0.05, 'rgba(255,255,255,.45)');
  }
  ctx.fillStyle = paint.light;
  ctx.globalAlpha = 0.4;
  ctx.fillRect(W * 0.1, depth * 0.03, L - W * 0.3, Math.max(0.8, depth * 0.07));
  ctx.globalAlpha = 1;
}

function paintEnd(ctx, W, depth, isFront, paint) {
  fillRound(ctx, W * 0.03, depth * 0.66, W * 0.86, depth * 0.2, depth * 0.1, paint.top);
  if (isFront) {
    fillRound(ctx, W * 0.12, depth * 0.1, W * 0.68, depth * 0.44, depth * 0.14, GLASS);
    fillRound(ctx, W * 0.18, depth * 0.16, W * 0.24, depth * 0.12, depth * 0.06, 'rgba(255,255,255,.5)');
  } else {
    for (const x of [0.16, 0.49]) fillRound(ctx, W * x, depth * 0.18, W * 0.27, depth * 0.28, depth * 0.1, GLASS);
  }
  for (const x of [0.13, 0.79]) fillCircle(ctx, W * x, depth * 0.76, Math.max(1, depth * 0.11), isFront ? '#fff6c2' : '#ff5a5a');
}

function paintSides(ctx, { L, W, depth, heading, type, paint }) {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  const half = W * 0.46;
  const face = (x, y, ux, uy, draw) => {
    ctx.save();
    ctx.transform(ux * cos - uy * sin, ux * sin + uy * cos, 0, 1, x * cos - y * sin, x * sin + y * cos);
    draw();
    ctx.restore();
  };
  if (cos > 0.2) face(-L / 2, half, 1, 0, () => paintLongSide(ctx, L, W, depth, type, paint));
  if (cos < -0.2) face(-L / 2, -half, 1, 0, () => paintLongSide(ctx, L, W, depth, type, paint));
  if (sin > 0.2) face(L / 2, half, 0, -1, () => paintEnd(ctx, W, depth, true, paint));
  if (sin < -0.2) face(-L / 2, -half, 0, 1, () => paintEnd(ctx, W, depth, false, paint));
}

export function paintCar(ctx, { type, color, mystery, held, heading, scale, arrow, theme = 'light' }) {
  const paint = mystery ? MYSTERY : PALETTE[color];
  const L = CAR_TYPES[type].length * scale;
  const W = CAR_TYPES[type].width * scale;
  const depth = Math.max(6, scale * 2.6);
  const at = (dx, dy, draw) => {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(heading);
    draw();
    ctx.restore();
  };
  const body = (fill, mirrors = true) => {
    traceBody(ctx, L, W, mirrors);
    ctx.fillStyle = fill;
    ctx.fill();
  };

  // A soft contact shadow grounds the car; cars in the lot are cached as sprites, so the blur is drawn once.
  // Shadow sizes are in device pixels, so scale them by the canvas's own zoom.
  const zoom = Math.hypot(ctx.getTransform().a, ctx.getTransform().b);
  ctx.save();
  ctx.shadowColor = SCENERY[theme === 'dark' ? 'dark' : 'light'].carShadow;
  ctx.shadowBlur = Math.max(4, W * 0.45) * zoom;
  ctx.shadowOffsetY = depth * 0.35 * zoom;
  at(-W * 0.08, depth * 0.5, () => body(paint.dark));
  ctx.restore();
  for (const reach of [0.1, 0.17]) at(-W * reach, depth * 0.5 + W * reach * 0.35, () => body('rgba(72,82,150,.1)'));
  for (let step = depth * 0.5; step > -depth * 0.5; step -= 0.6) {
    at(0, step, () => body(step > depth * 0.36 ? paint.dark : paint.side, step < -depth * 0.15));
  }
  ctx.save();
  ctx.translate(0, -depth * 0.5);
  paintSides(ctx, { L, W, depth, heading, type, paint });
  ctx.restore();

  at(0, -depth * 0.5, () => {
    body(paint.top);
    ctx.save();
    ctx.clip();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = screenGradient(ctx, heading, W * 0.5, paint.side, paint.top, paint.light);
    ctx.lineWidth = Math.max(1.8, W * 0.09);
    ctx.stroke();
    ctx.restore();

    for (const place of mystery ? [] : HATCHES[type]) {
      const size = W * 0.4;
      roundRect(ctx, place * L - size / 2, -size / 2, size, size, size * 0.18);
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = paint.side;
      ctx.lineWidth = Math.max(1, W * 0.035);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const { at: middle, reach } = ARROWS[type];
    // A car that can't drive out yet keeps its colour but shows a grey arrow.
    if (arrow) paintArrow(ctx, (mystery ? 0.12 : middle) * L, W * 0.2, reach * L, paint.dark, held ? HELD_ARROW : '#fff');
    if (mystery) paintQuestionMark(ctx, -L * 0.29, heading, W * 0.55, paint.dark);
  });
}

function paintArrow(ctx, x, half, reach, outline, fill = '#fff') {
  const neck = x + reach - half * 1.35;
  const shaft = half * 0.42;
  ctx.beginPath();
  ctx.moveTo(x - reach, -shaft);
  ctx.lineTo(neck, -shaft);
  ctx.lineTo(neck, -half);
  ctx.lineTo(x + reach, 0);
  ctx.lineTo(neck, half);
  ctx.lineTo(neck, shaft);
  ctx.lineTo(x - reach, shaft);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = Math.max(2.4, half * 0.72);
  ctx.stroke();
  ctx.strokeStyle = ctx.fillStyle = fill;
  ctx.lineWidth = half * 0.26;
  ctx.stroke();
  ctx.fill();
}

function paintQuestionMark(ctx, x, heading, size, outline, y = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-heading);
  ctx.font = `900 ${size}px ui-rounded, system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = size * 0.24;
  ctx.strokeText('?', 0, size * 0.05);
  ctx.fillStyle = '#fff';
  ctx.fillText('?', 0, size * 0.05);
  ctx.restore();
}

export const PERSON_SIZE = { width: 26, height: 36 };

export function paintPerson(ctx, color, step) {
  const paint = PALETTE[color] ?? MYSTERY;
  const swing = [0, 1, 0, -1][step];
  const bob = step % 2 ? -0.9 : 0;
  ctx.beginPath();
  ctx.ellipse(-1.5, 12, 9, 3.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(38,38,66,.34)';
  ctx.fill();

  for (const side of [-1, 1]) {
    const lift = side * swing;
    fillRound(ctx, side * 3.1 - 2.5, 5.5 - Math.max(0, lift) * 2.4, 5, 8 + Math.min(0, lift) * -0.8, 2.5, paint.side);
  }
  ctx.translate(0, bob);
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(side * 5.2, 1);
    ctx.rotate(side * (-0.55 - 0.35 * side * swing));
    fillRound(ctx, -2, 0, 4, 7.6, 2, gradient(ctx, 0, 0, 0, 8, paint.top, paint.side));
    ctx.restore();
  }
  fillRound(ctx, -5.8, -3, 11.6, 13, 5.2, gradient(ctx, 0, 0, 0, 10, paint.top, paint.side));

  const head = ctx.createRadialGradient(0.4, -8.2, 0.5, 0, -7.2, 9.6);
  head.addColorStop(0, paint.light);
  head.addColorStop(0.42, paint.light);
  head.addColorStop(0.78, paint.top);
  head.addColorStop(1, paint.side);
  fillRound(ctx, -8.1, -15.4, 16.2, 16, 6.6, head);
  if (paint === MYSTERY) paintQuestionMark(ctx, 0.2, 0, 12, MYSTERY.dark, -7.4);
}

export function paintPuff(ctx, r) {
  fillCircle(ctx, 0, r * 0.12, r, '#d9dbe8');
  fillCircle(ctx, -r * 0.08, -r * 0.06, r * 0.88, '#fff');
}

export function paintGoSign(ctx) {
  paintShoutText(ctx, 'GO!');
}

export function paintShoutText(ctx, text) {
  ctx.rotate(-0.08);
  ctx.font = '900 21px ui-rounded, system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#6b2408';
  ctx.lineWidth = 7;
  ctx.strokeText(text, 0, 1.5);
  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 2.5;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = gradient(ctx, 0, -9, 0, 9, '#ffc93d', '#f4701f');
  ctx.fillText(text, 0, 0);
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

export function paintIce(ctx, { length, width, heading, left }) {
  ctx.save();
  ctx.rotate(heading);
  const [w, h] = [length + 5, width + 5];
  fillRound(ctx, -w / 2, -h / 2, w, h, width * 0.22, 'rgba(160,220,255,.5)');
  ctx.strokeStyle = '#f2fbff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  for (const x of [-0.36, -0.24, 0.3]) {
    ctx.moveTo(w * x, -h * 0.34);
    ctx.lineTo(w * (x + 0.1), h * 0.3);
  }
  ctx.strokeStyle = 'rgba(255,255,255,.75)';
  ctx.lineWidth = Math.max(1.5, width * 0.07);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
  const r = Math.max(8.5, width * 0.36);
  fillCircle(ctx, 0, 0, r, '#fff');
  fillCircle(ctx, 0, 0, r - 1.8, '#1f7fd1');
  ctx.font = `900 ${r * 1.25}px ui-rounded, system-ui`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(String(left), 0, r * 0.08);
}

export function paintChain(ctx, from, to, size) {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const links = Math.max(2, Math.round(length / (size * 2.1)));
  ctx.save();
  ctx.translate(from.x, from.y);
  ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
  for (const [color, line] of [[INK, size * 1.15], ['#ffd23f', size * 0.55]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = line;
    for (let i = 0; i < links; i++) {
      const flat = i % 2 ? 0.25 : 0.62;
      ctx.beginPath();
      ctx.ellipse(((i + 0.5) / links) * length, 0, size * 1.3, size * flat, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  for (const x of [0, length]) {
    fillCircle(ctx, x, 0, size * 1.35, INK);
    fillCircle(ctx, x, 0, size * 0.85, '#ffd23f');
  }
  ctx.restore();
}

export function paintBarrier(ctx, wide) {
  const w = wide + 8;
  fillRound(ctx, -w / 2, -1, w, 10, 5, 'rgba(30,35,60,.35)');
  ctx.save();
  roundRect(ctx, -w / 2, -5, w, 10, 5);
  ctx.clip();
  ctx.fillStyle = '#fff';
  ctx.fillRect(-w / 2, -5, w, 10);
  ctx.fillStyle = '#ee3f49';
  for (let x = -w / 2 - 6; x < w / 2; x += 18) {
    ctx.beginPath();
    ctx.moveTo(x, 5);
    ctx.lineTo(x + 6, -5);
    ctx.lineTo(x + 15, -5);
    ctx.lineTo(x + 9, 5);
    ctx.fill();
  }
  ctx.restore();
  roundRect(ctx, -w / 2, -5, w, 10, 5);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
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


function paintBush(ctx, x, y, r) {
  const blobs = [[-1.1, 0.1, 0.55], [-0.5, -0.2, 0.62], [0.2, -0.28, 0.66], [0.8, -0.05, 0.58], [1.25, 0.2, 0.42], [0, 0.25, 0.6]];
  ctx.beginPath();
  ctx.ellipse(x, y + r * 0.62, r * 1.7, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(60,110,20,.3)';
  ctx.fill();
  for (const [dx, dy, s] of blobs) fillCircle(ctx, x + dx * r, y + dy * r + 2, s * r, '#4c9a1c');
  for (const [dx, dy, s] of blobs) fillCircle(ctx, x + dx * r, y + dy * r, s * r * 0.94, '#6cc02b');
  [[-1, 0], [-0.35, -0.35], [0.3, 0.1], [0.75, -0.3], [1.15, 0.2]].forEach(([dx, dy], i) => {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      fillCircle(ctx, x + dx * r + Math.cos(a) * 2, y + dy * r + Math.sin(a) * 2, 1.7, i % 2 ? '#ffc4b8' : '#fff');
    }
    fillCircle(ctx, x + dx * r, y + dy * r, 1.2, '#ffc93d');
  });
}

function traceYard(ctx, left, right, top, bottom) {
  ctx.beginPath();
  ctx.moveTo(left - 6, bottom);
  ctx.lineTo(left - 6, top + 46);
  ctx.quadraticCurveTo(left + 5, top + 44, left + 11, top + 31);
  ctx.lineTo(left + 22, top + 10);
  ctx.quadraticCurveTo(left + 27, top, left + 39, top);
  ctx.lineTo(right - 39, top);
  ctx.quadraticCurveTo(right - 27, top, right - 22, top + 10);
  ctx.lineTo(right - 11, top + 31);
  ctx.quadraticCurveTo(right - 5, top + 44, right + 6, top + 46);
  ctx.lineTo(right + 6, bottom);
  ctx.closePath();
}

const SCENERY = {
  light: {
    grass: ['#b9dc3f', '#a9d233'], dot: '#f6ffe0', tuft: '#7fb021', rim: 'rgba(95,130,20,.5)', road: '#8b8a9e', edge: '#fdfcff', slot: '#6d7187',
    lot: ['#d9dce6', '#c6cad7'], kerb: '#fff6ea', kerbShade: '#77768c',
    paving: 'rgba(255,255,255,.5)', poolLight: 'rgba(255,255,255,.45)', poolEdge: 'rgba(60,64,100,.12)', lotLine: 'rgba(255,255,255,.95)',
    carShadow: 'rgba(52,44,110,.32)',
  },
  dark: {
    grass: ['#2c5a35', '#234a2f'], dot: '#8fc79a', tuft: '#4c8a4f', rim: 'rgba(8,24,14,.55)', road: '#3b3f57', edge: '#aab3d2', slot: '#2a2e45',
    lot: ['#2d3150', '#20233a'], kerb: '#8b93b5', kerbShade: '#1a1d30',
    paving: 'rgba(170,180,230,.07)', poolLight: 'rgba(120,135,210,.16)', poolEdge: 'rgba(0,0,10,.25)', lotLine: 'rgba(170,180,225,.35)',
    carShadow: 'rgba(0,0,8,.5)',
  },
};

export function paintField(ctx, { width, height, ring, roads, yardTop, yardBottom, lotBottom = height, split = 0, theme }) {
  const look = SCENERY[theme];
  const field = split ? height : yardBottom;
  const grass = gradient(ctx, 0, 0, 0, field, ...look.grass);
  ctx.fillStyle = grass;
  ctx.fillRect(split, 0, width - split, field);
  for (let i = 0; i < (split ? 48 : 26); i++) {
    const x = split + ((i * 83 + 17) % (width - split));
    const y = (i * 137 + 29) % (split ? height : yardTop + 20);
    if (i % 3) fillCircle(ctx, x, y, 1.3, look.dot);
    else {
      ctx.strokeStyle = look.tuft;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const lean of [-3, 0, 3]) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + lean, y - 4);
      }
      ctx.stroke();
    }
  }
  const { cx, cy, outerX, outerY, innerX, innerY, gate } = ring;
  const paintAsphalt = (grow, fill) => {
    ctx.fillStyle = ctx.strokeStyle = fill;
    ctx.beginPath();
    ctx.ellipse(cx, cy, outerX + grow, outerY + grow, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(cx - gate - grow, cy + outerY * 0.8, (gate + grow) * 2, yardTop - cy - outerY * 0.8 + 8);
    for (const road of roads) {
      ctx.beginPath();
      road.points.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineWidth = road.width + grow * 2;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    traceYard(ctx, split, width, yardTop, yardBottom);
    if (grow) {
      ctx.lineWidth = grow * 2;
      ctx.stroke();
    }
    ctx.fill();
  };
  ctx.save();
  ctx.translate(0, 3);
  paintAsphalt(3.5, look.rim);
  ctx.restore();
  paintAsphalt(3.5, look.edge);
  paintAsphalt(0, look.road);
  ctx.beginPath();
  ctx.ellipse(cx, cy, innerX, innerY, 0, 0, Math.PI * 2);
  ctx.fillStyle = grass;
  ctx.fill();
  ctx.strokeStyle = look.edge;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  paintBush(ctx, split + 34, yardTop - 14, 12);
  paintBush(ctx, width - 34, yardTop - 14, 12);

  if (split) return paintSideLot(ctx, { split, height, gateTop: yardTop + 46, gateBottom: yardBottom, look });
  const lotTop = yardBottom;
  ctx.fillStyle = gradient(ctx, 0, lotTop, 0, height, ...look.lot);
  ctx.fillRect(0, lotTop, width, height - lotTop);
  paintPaving(ctx, width, lotTop, height, lotBottom, look);
  ctx.fillStyle = look.kerbShade;
  ctx.fillRect(0, lotTop - 3, width, 3);
  ctx.fillStyle = look.kerb;
  ctx.fillRect(0, lotTop, width, 4);
  ctx.fillStyle = 'rgba(110,105,140,.25)';
  ctx.fillRect(0, lotTop + 4, width, 2);
}

// On a wide screen the car park stands left of the road, with a gap in its kerb where the buses drive out.
function paintSideLot(ctx, { split, height, gateTop, gateBottom, look }) {
  ctx.fillStyle = gradient(ctx, 0, 0, 0, height, ...look.lot);
  ctx.fillRect(0, 0, split, height);
  paintPaving(ctx, split, -4, height, height - 6, look, true);
  for (const [from, to] of [[-10, gateTop], [gateBottom, height + 10]]) {
    ctx.fillStyle = look.kerbShade;
    ctx.fillRect(split, from, 3, to - from);
    ctx.fillStyle = look.kerb;
    ctx.fillRect(split - 4, from, 4, to - from);
    ctx.fillStyle = 'rgba(110,105,140,.25)';
    ctx.fillRect(split - 6, from, 2, to - from);
  }
}

// The car park under the buses: soft paving with a light pool in the middle and a painted border, so it belongs with the road above.
function paintPaving(ctx, width, top, bottom, edge, look, wide = false) {
  const tile = 26;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, width, bottom - top);
  ctx.clip();
  ctx.strokeStyle = look.paving;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let y = top + tile; y < bottom; y += tile) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    const row = Math.round((y - top) / tile);
    for (let x = (row % 2) * (tile / 2); x < width; x += tile) {
      ctx.moveTo(x + 0.5, y);
      ctx.lineTo(x + 0.5, y + tile);
    }
  }
  ctx.stroke();
  const cx = width / 2;
  const cy = (top + bottom) / 2;
  const reach = Math.max(width, bottom - top) * 0.62;
  const pool = ctx.createRadialGradient(cx, cy, reach * 0.1, cx, cy, reach);
  pool.addColorStop(0, look.poolLight);
  if (wide) {
    // On a big area a fade through transparent black shows up as a grey ring.
    pool.addColorStop(0.55, look.poolLight.replace(/[^,]+\)$/, '0)'));
    pool.addColorStop(0.56, look.poolEdge.replace(/[^,]+\)$/, '0)'));
  } else pool.addColorStop(0.55, 'rgba(0,0,0,0)');
  pool.addColorStop(1, look.poolEdge);
  ctx.fillStyle = pool;
  ctx.fillRect(0, top, width, bottom - top);
  ctx.setLineDash([12, 9]);
  ctx.lineCap = 'round';
  ctx.strokeStyle = look.lotLine;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(10, top + 14, width - 20, Math.max(40, edge - top - 18), 18);
  ctx.stroke();
  ctx.restore();
}

export function paintSlot(ctx, w, h, { spare, reserved, theme }) {
  ctx.save();
  roundRect(ctx, -w / 2, -h / 2, w, h, 5);
  ctx.fillStyle = spare ? 'rgba(75,95,110,.55)' : reserved ? '#8a5262' : SCENERY[theme].slot;
  ctx.fill();
  ctx.strokeStyle = spare ? '#86d9a8' : SCENERY[theme].edge;
  ctx.lineWidth = 2.4;
  ctx.stroke();
  if (spare) {
    ctx.fillStyle = '#5be43a';
    const arm = w * 0.24;
    ctx.fillRect(-arm, -arm * 0.32, arm * 2, arm * 0.64);
    ctx.fillRect(-arm * 0.32, -arm, arm * 0.64, arm * 2);
  }
  ctx.restore();
}

export function paintSeatCounter(ctx, seats, color, wide) {
  const w = Math.min(30, wide);
  fillRound(ctx, -w / 2, -8, w, 18, 5, PALETTE[color].side);
  fillRound(ctx, -w / 2, -9.5, w, 18, 5, PALETTE[color].top);
  ctx.font = '900 13px ui-rounded, system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PALETTE[color].dark;
  ctx.lineWidth = 3;
  ctx.strokeText(String(seats), 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillText(String(seats), 0, 0);
}
