import { CAR_TYPES, CAR_WIDTH, GARAGE_SIZE } from './geometry.js';
import { STATUS } from './engine.js';
import { lotBounds } from './generator.js';

export const PALETTE = [
  { top: '#ff5a5f', side: '#b3262b' },
  { top: '#3b82ff', side: '#1c4bab' },
  { top: '#ffd43b', side: '#c08a00' },
  { top: '#37c26b', side: '#177a3d' },
  { top: '#a05bf0', side: '#5f28a5' },
  { top: '#ff922b', side: '#b35300' },
  { top: '#ff8ccf', side: '#c2418c' },
  { top: '#2fd4e0', side: '#0d838d' },
];
const MYSTERY = { top: '#8b93a3', side: '#4d5462' };
const PAIR_COLORS = ['#ffcf33', '#e8eef7', '#ff9d5c'];
const MIN_LOT_SPAN = 48;
const QUEUE_STEP = 6.6;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function pointOnPath(path, distance) {
  let left = Math.max(0, distance);
  for (const seg of path) {
    if (left <= seg.length) {
      const t = left / seg.length;
      if (seg.radius) {
        const a = seg.start + seg.sweep * t;
        const heading = a + (Math.sign(seg.sweep) * Math.PI) / 2;
        return { x: seg.cx + Math.cos(a) * seg.radius, y: seg.cy + Math.sin(a) * seg.radius, heading };
      }
      return {
        x: seg.x0 + (seg.x1 - seg.x0) * t,
        y: seg.y0 + (seg.y1 - seg.y0) * t,
        heading: Math.atan2(seg.y1 - seg.y0, seg.x1 - seg.x0),
      };
    }
    left -= seg.length;
  }
  return null;
}

const line = (x0, y0, x1, y1) => ({ x0, y0, x1, y1, length: Math.hypot(x1 - x0, y1 - y0) });
const arc = (cx, cy, radius, start, sweep) => ({ cx, cy, radius, start, sweep, length: Math.abs(sweep) * radius });

function buildQueuePath(area) {
  const middle = area.x + area.w / 2;
  const rows = Math.max(3, Math.floor((area.h - 26) / 30));
  const gap = (area.h - 26) / rows;
  const radius = gap / 2;
  const left = area.x + 16 + radius;
  const right = area.x + area.w - 16 - radius;
  const bottom = area.y + area.h - 24;
  const path = [line(middle, area.y + area.h, middle, bottom + radius)];
  path.push(arc(middle + radius, bottom + radius, radius, Math.PI, Math.PI / 2));
  path.push(line(middle + radius, bottom, right, bottom));
  let y = bottom;
  for (let row = 1; row < rows; row++) {
    const goingRight = row % 2 === 0;
    const edge = goingRight ? left : right;
    path.push(arc(edge, y - radius, radius, Math.PI / 2, goingRight ? Math.PI : -Math.PI));
    y -= gap;
    path.push(goingRight ? line(left, y, right, y) : line(right, y, left, y));
  }
  return path;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sprites = new Map();
  }

  layout({ width, height, top, bottom }, level) {
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    this.ratio = ratio;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.sprites.clear();

    const usable = bottom - top;
    const queueHeight = Math.min(210, Math.max(112, usable * 0.27));
    const slotHeight = Math.min(92, Math.max(66, usable * 0.13));
    this.queueArea = { x: 0, y: top, w: width, h: queueHeight };
    this.slotArea = { x: 8, y: top + queueHeight + 26, w: width - 16, h: slotHeight };
    const lotTop = this.slotArea.y + slotHeight + 26;
    this.lotArea = { x: 26, y: lotTop, w: width - 52, h: bottom - lotTop - 24 };
    this.queuePath = buildQueuePath(this.queueArea);
    this.queueSpots = this.queuePath.reduce((sum, s) => sum + s.length, 0);

    const b = lotBounds(level);
    const w = Math.max(MIN_LOT_SPAN, b.maxX - b.minX);
    const h = Math.max(MIN_LOT_SPAN, b.maxY - b.minY);
    this.scale = Math.min(this.lotArea.w / w, this.lotArea.h / h);
    this.originX = this.lotArea.x + this.lotArea.w / 2 - ((b.minX + b.maxX) / 2) * this.scale;
    this.originY = this.lotArea.y + this.lotArea.h / 2 - ((b.minY + b.maxY) / 2) * this.scale;
    this.carScale = Math.min(this.scale, (slotHeight - 14) / CAR_TYPES.l.length);
    this.background = this.paintBackground();
  }

  lotPose(car) {
    return {
      x: this.originX + car.x * this.scale,
      y: this.originY + car.y * this.scale,
      heading: (car.angle * Math.PI) / 180,
      scale: this.scale,
    };
  }

  slotRect(index, count) {
    const pitch = Math.min(66, this.slotArea.w / count);
    const x = this.slotArea.x + this.slotArea.w / 2 + (index - count / 2) * pitch;
    return { x: x + 2, y: this.slotArea.y, w: pitch - 4, h: this.slotArea.h };
  }

  slotPose(index, count) {
    const r = this.slotRect(index, count);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2, heading: -Math.PI / 2, scale: Math.min(this.carScale, (r.w - 2) / CAR_WIDTH) };
  }

  queueHead() {
    return { x: this.width / 2, y: this.queueArea.y + this.queueArea.h };
  }

  driveRoute(start, slotIndex, slotCount) {
    const target = this.slotPose(slotIndex, slotCount);
    const lane = {
      left: this.lotArea.x - 13,
      right: this.lotArea.x + this.lotArea.w + 13,
      top: this.lotArea.y - 13,
      bottom: this.lotArea.y + this.lotArea.h + 12,
    };
    const dx = Math.cos(start.heading);
    const dy = Math.sin(start.heading);
    const reach = (edge, from, step) => (Math.abs(step) < 1e-3 ? Infinity : (edge - from) / step);
    const tx = reach(dx > 0 ? lane.right : lane.left, start.x, dx);
    const ty = reach(dy > 0 ? lane.bottom : lane.top, start.y, dy);
    const t = Math.max(0, Math.min(tx, ty));
    const exit = { x: start.x + dx * t, y: start.y + dy * t };
    const points = [start, exit];
    if (ty < tx && dy > 0) {
      const side = exit.x < this.width / 2 ? lane.left : lane.right;
      points.push({ x: side, y: lane.bottom }, { x: side, y: lane.top });
    } else if (tx <= ty) {
      points.push({ x: exit.x, y: lane.top });
    }
    points.push({ x: target.x, y: lane.top }, target);
    return points.map(({ x, y }) => ({ x, y }));
  }

  paintBackground() {
    const layer = document.createElement('canvas');
    layer.width = this.canvas.width;
    layer.height = this.canvas.height;
    const ctx = layer.getContext('2d');
    ctx.scale(this.ratio, this.ratio);
    const { queueArea: q, slotArea: s, lotArea: l } = this;

    ctx.fillStyle = '#a8d672';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#9acb63';
    for (let i = 0; i < 90; i++) {
      const x = (i * 137.5) % this.width;
      const y = (i * 71.3) % (q.y + q.h);
      ctx.fillRect(x, y, 5, 2);
    }

    ctx.lineCap = 'round';
    for (const [color, width] of [['#d8c9a5', 28], ['#f3e8cc', 24]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      const total = this.queueSpots;
      for (let d = 0; d <= total; d += 4) {
        const p = pointOnPath(this.queuePath, d);
        if (p) ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }

    const stationTop = q.y + q.h + 4;
    ctx.fillStyle = '#5d6673';
    ctx.fillRect(0, stationTop, this.width, this.height - stationTop);
    ctx.fillStyle = '#e8ecf1';
    ctx.fillRect(0, stationTop, this.width, 4);

    ctx.strokeStyle = 'rgba(255,255,255,.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    roundRect(ctx, l.x - 13, l.y - 13, l.w + 26, l.h + 25, 14);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#c9d0d8';
    roundRect(ctx, l.x - 3, l.y - 3, l.w + 6, l.h + 6, 12);
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = '#bcc4cd';
    ctx.lineWidth = 1;
    for (let y = l.y - 3, row = 0; y < l.y + l.h; y += 26, row++) {
      ctx.beginPath();
      ctx.moveTo(l.x - 3, y);
      ctx.lineTo(l.x + l.w + 3, y);
      for (let x = l.x + (row % 2) * 26; x < l.x + l.w; x += 52) {
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 26);
      }
      ctx.stroke();
    }
    ctx.restore();
    return layer;
  }

  sprite(key, width, height, paint) {
    let entry = this.sprites.get(key);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(width * this.ratio);
      canvas.height = Math.ceil(height * this.ratio);
      const ctx = canvas.getContext('2d');
      ctx.scale(this.ratio, this.ratio);
      ctx.translate(width / 2, height / 2);
      paint(ctx);
      entry = { canvas, width, height };
      this.sprites.set(key, entry);
    }
    return entry;
  }

  drawSprite(entry, x, y) {
    this.ctx.drawImage(entry.canvas, x - entry.width / 2, y - entry.height / 2, entry.width, entry.height);
  }

  drawCar({ type, color, mystery }, pose, { cached = false, alpha = 1 } = {}) {
    const paint = mystery ? MYSTERY : PALETTE[color];
    const render = (ctx) => this.paintCar(ctx, type, paint, pose.heading, pose.scale, mystery);
    if (cached) {
      const size = (CAR_TYPES[type].length + 4) * pose.scale + 12;
      const key = `${type}|${mystery ? 'x' : color}|${pose.heading.toFixed(3)}|${pose.scale.toFixed(3)}`;
      this.drawSprite(this.sprite(key, size, size, render), pose.x, pose.y);
      return;
    }
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.translate(pose.x, pose.y);
    render(this.ctx);
    this.ctx.restore();
  }

  paintCar(ctx, type, paint, heading, scale, mystery) {
    const length = CAR_TYPES[type].length * scale;
    const width = CAR_WIDTH * scale;
    const depth = Math.max(2, scale * 0.9);
    const layer = (offset, grow, fill) => {
      ctx.save();
      ctx.translate(0, offset);
      ctx.rotate(heading);
      ctx.fillStyle = fill;
      roundRect(ctx, -length / 2 - grow, -width / 2 - grow, length + grow * 2, width + grow * 2, width * 0.24);
      ctx.fill();
      ctx.restore();
    };
    layer(depth + 1.5, 0.6, 'rgba(20,28,40,.28)');
    for (let i = depth; i > 0; i -= 1) layer(i - depth / 2, 0, paint.side);
    layer(-depth / 2, 0, paint.top);

    ctx.save();
    ctx.translate(0, -depth / 2);
    ctx.rotate(heading);
    ctx.fillStyle = 'rgba(30,45,70,.78)';
    roundRect(ctx, length / 2 - width * 0.34, -width * 0.38, width * 0.2, width * 0.76, width * 0.08);
    ctx.fill();
    ctx.fillStyle = 'rgba(30,45,70,.5)';
    roundRect(ctx, -length / 2 + width * 0.09, -width * 0.34, width * 0.12, width * 0.68, width * 0.05);
    ctx.fill();
    const windows = { s: 2, m: 3, l: 5 }[type];
    const span = length - width * 0.75;
    for (let i = 0; i < windows; i++) {
      const x = -length / 2 + width * 0.32 + (span / windows) * i;
      for (const y of [-width * 0.44, width * 0.33]) {
        roundRect(ctx, x, y, (span / windows) * 0.74, width * 0.11, 1);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,.24)';
    roundRect(ctx, -length / 2 + width * 0.32, -width * 0.27, span, width * 0.54, width * 0.12);
    ctx.fill();
    ctx.fillStyle = '#fff7c2';
    for (const y of [-width * 0.36, width * 0.22]) ctx.fillRect(length / 2 - width * 0.08, y, width * 0.08, width * 0.14);

    if (mystery) {
      const arrow = width * 0.2;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = width * 0.13;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(width * 0.2, -arrow);
      ctx.lineTo(width * 0.2 + arrow, 0);
      ctx.lineTo(width * 0.2, arrow);
      ctx.stroke();
      ctx.translate(-width * 0.2, 0);
      ctx.rotate(-heading);
      ctx.fillStyle = '#fff';
      ctx.font = `900 ${width * 0.66}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 0);
    } else {
      const reach = Math.min(length * 0.26, width * 0.75);
      const head = width * 0.24;
      ctx.beginPath();
      ctx.moveTo(-reach, 0);
      ctx.lineTo(reach - head * 0.6, 0);
      ctx.moveTo(reach - head, -head);
      ctx.lineTo(reach, 0);
      ctx.lineTo(reach - head, head);
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(20,30,50,.35)';
      ctx.lineWidth = width * 0.24;
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = width * 0.14;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawPerson(color, x, y, size = 1) {
    const paint = PALETTE[color];
    const entry = this.sprite(`person|${color}`, 18, 22, (ctx) => {
      ctx.fillStyle = 'rgba(20,28,40,.2)';
      ctx.beginPath();
      ctx.ellipse(0, 7.5, 5, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = paint.side;
      ctx.fillStyle = paint.top;
      roundRect(ctx, -4, -1.5, 8, 9, 3.6);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -4.4, 3.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath();
      ctx.arc(-1.3, -5.8, 1.1, 0, Math.PI * 2);
      ctx.fill();
    });
    if (size === 1) return this.drawSprite(entry, x, y);
    this.ctx.drawImage(entry.canvas, x - (entry.width * size) / 2, y - (entry.height * size) / 2, entry.width * size, entry.height * size);
  }

  drawQueue(game, offset) {
    const visible = [];
    for (let i = 0; i + game.head < game.queue.length; i++) {
      const spot = pointOnPath(this.queuePath, 4 + (i + offset) * QUEUE_STEP);
      if (!spot) break;
      const side = (i + game.head) % 2 ? 5 : -5;
      visible.push({
        x: spot.x - Math.sin(spot.heading) * side,
        y: spot.y + Math.cos(spot.heading) * side - 4,
        color: game.queue[game.head + i],
      });
    }
    visible.sort((a, b) => a.y - b.y);
    for (const p of visible) this.drawPerson(p.color, p.x, p.y);
  }

  drawSlots(count) {
    const { ctx } = this;
    for (let i = 0; i < count; i++) {
      const r = this.slotRect(i, count);
      ctx.fillStyle = '#4b5360';
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 2;
      roundRect(ctx, r.x, r.y, r.w, r.h, 7);
      ctx.fill();
      ctx.stroke();
    }
  }

  drawSeats(pose, seats) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.font = '800 13px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = Math.max(22, ctx.measureText(String(seats)).width + 10);
    ctx.fillStyle = 'rgba(18,24,38,.86)';
    roundRect(ctx, -w / 2, -9, w, 18, 9);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(String(seats), 0, 0.5);
    ctx.restore();
  }

  drawBadge(car, pose, kind) {
    const { ctx } = this;
    const r = Math.max(6.5, this.scale * 2.1);
    const back = (CAR_TYPES[car.type].length * this.scale) / 2 - r * 0.7;
    ctx.save();
    ctx.translate(pose.x - Math.cos(pose.heading) * back, pose.y - Math.sin(pose.heading) * back - 1);
    ctx.fillStyle = 'rgba(18,24,38,.9)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = PAIR_COLORS[car.pair];
    ctx.lineWidth = r * 0.22;
    if (kind === 'lock') {
      roundRect(ctx, -r * 0.45, -r * 0.1, r * 0.9, r * 0.65, r * 0.12);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -r * 0.12, r * 0.29, Math.PI, 0);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-r * 0.3, 0, r * 0.25, 0, Math.PI * 2);
      ctx.moveTo(-r * 0.05, 0);
      ctx.lineTo(r * 0.62, 0);
      ctx.moveTo(r * 0.5, 0);
      ctx.lineTo(r * 0.5, r * 0.32);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawGarage(garage, remaining) {
    const { ctx } = this;
    const size = GARAGE_SIZE * this.scale;
    ctx.save();
    ctx.translate(this.originX + garage.x * this.scale, this.originY + garage.y * this.scale);
    ctx.rotate((garage.angle * Math.PI) / 180);
    ctx.fillStyle = 'rgba(20,28,40,.25)';
    roundRect(ctx, -size / 2 - 1, -size / 2 - 1, size + 3, size + 4, 5);
    ctx.fill();
    ctx.fillStyle = '#39465c';
    roundRect(ctx, -size / 2, -size / 2, size, size, 5);
    ctx.fill();
    ctx.fillStyle = '#54658a';
    roundRect(ctx, -size / 2, -size / 2, size * 0.8, size, 5);
    ctx.fill();
    ctx.fillStyle = '#ffcf33';
    for (let i = 0; i < 4; i++) ctx.fillRect(size * 0.36, -size / 2 + size * (0.08 + i * 0.24), size * 0.1, size * 0.13);
    ctx.rotate((-garage.angle * Math.PI) / 180);
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${size * 0.46}px system-ui`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(remaining), 0, 1);
    ctx.restore();
  }

  drawHelicopter(x, y, time) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#26324a';
    ctx.fillRect(-3, 6, 6, 24);
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 15, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#f04e4e';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, -5, 7, 6, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#bfe6ff';
    ctx.fill();
    ctx.rotate(time / 28);
    ctx.fillStyle = 'rgba(30,38,55,.6)';
    ctx.fillRect(-27, -2, 54, 4);
    ctx.fillRect(-2, -27, 4, 54);
    ctx.restore();
  }

  highlightCar(car, time) {
    const { ctx } = this;
    const pose = this.lotPose(car);
    const pad = 2 + Math.sin(time / 160) * 1.5;
    const length = CAR_TYPES[car.type].length * this.scale + pad * 2;
    const width = CAR_WIDTH * this.scale + pad * 2;
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.heading);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    roundRect(ctx, -length / 2, -width / 2, length, width, width * 0.25);
    ctx.stroke();
    ctx.restore();
  }

  drawScene(scene) {
    const { ctx } = this;
    const { game, time } = scene;
    const { level } = game;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background, 0, 0);
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);

    this.drawQueue(game, scene.queueOffset);
    this.drawSlots(game.slots.length);
    level.garages.forEach((garage, i) => this.drawGarage(garage, game.garageRemaining(i)));

    const look = (id) => ({ type: level.cars[id].type, color: game.colors[id], mystery: !game.revealed[id] });
    level.cars.forEach((car, id) => {
      if (game.status[id] !== STATUS.LOT) return;
      const pose = this.lotPose(car);
      const nudge = scene.nudges.get(id) ?? 0;
      pose.x += Math.cos(pose.heading) * nudge;
      pose.y += Math.sin(pose.heading) * nudge;
      this.drawCar(look(id), pose, { cached: true });
      if (game.isLocked(id)) this.drawBadge(car, pose, 'lock');
      else if (car.keyFor !== undefined && game.status[car.keyFor] <= STATUS.LOT) this.drawBadge(car, pose, 'key');
      if (scene.picking) this.highlightCar(car, time);
    });
    if (scene.hintCar >= 0) this.highlightCar(level.cars[scene.hintCar], time);

    game.slots.forEach((id, i) => {
      if (id < 0 || game.status[id] !== STATUS.PARKED) return;
      const pose = this.slotPose(i, game.slots.length);
      this.drawCar(look(id), pose, { cached: true });
      this.drawSeats(pose, game.seatsLeft(id));
    });
    for (const mover of scene.movers) {
      this.drawCar(look(mover.id), mover.pose, { alpha: mover.alpha ?? 1 });
      if (mover.airlift) this.drawHelicopter(mover.pose.x, mover.pose.y - 14, time);
    }
    for (const w of scene.walkers) this.drawPerson(w.color, w.x, w.y, w.size);
    for (const c of scene.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.spin);
      ctx.fillStyle = PALETTE[c.color].top;
      ctx.fillRect(-4, -2.5, 8, 5);
      ctx.restore();
    }
  }

  carAt(game, x, y) {
    let best = -1;
    let bestDistance = 14;
    game.level.cars.forEach((car, id) => {
      if (game.status[id] !== STATUS.LOT) return;
      const pose = this.lotPose(car);
      const dx = x - pose.x;
      const dy = y - pose.y;
      const along = Math.abs(dx * Math.cos(pose.heading) + dy * Math.sin(pose.heading));
      const across = Math.abs(-dx * Math.sin(pose.heading) + dy * Math.cos(pose.heading));
      const outside = Math.hypot(
        Math.max(0, along - (CAR_TYPES[car.type].length * this.scale) / 2),
        Math.max(0, across - (CAR_WIDTH * this.scale) / 2),
      );
      if (outside < bestDistance) {
        bestDistance = outside;
        best = id;
      }
    });
    return best;
  }
}
