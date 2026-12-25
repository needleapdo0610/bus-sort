import {
  PALETTE, PERSON_SIZE, paintBadge, paintCar, paintGarage, paintHelicopter, paintLawn, paintPath, paintPerson,
  paintRoads, paintSeatCounter, paintSlot, paintStation, paintTrees, roundRect,
} from './art.js';
import { STATUS, VISIBLE_PASSENGERS } from './engine.js';
import { lotBounds } from './generator.js';
import { CAR_TYPES } from './geometry.js';

const MIN_LOT_SPAN = 52;
const QUEUE_START = 14;
const PERSON_LOOKS = 3;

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
  const low = area.y + area.h - 27;
  const radius = Math.min(27, (area.h - 70) / 2);
  const bend = 14;
  const right = area.x + area.w - 24 - radius;
  const station = area.x + area.w * 0.46;
  return [
    line(middle, area.y + area.h, middle, low + bend),
    arc(middle + bend, low + bend, bend, Math.PI, Math.PI / 2),
    line(middle + bend, low, right, low),
    arc(right, low - radius, radius, Math.PI / 2, -Math.PI),
    line(right, low - radius * 2, station, low - radius * 2),
  ];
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
    const queueHeight = Math.min(178, Math.max(124, usable * 0.24));
    const slotHeight = Math.min(92, Math.max(66, usable * 0.13));
    this.queueArea = { x: 0, y: top, w: width, h: queueHeight };
    this.slotArea = { x: 8, y: top + queueHeight + 26, w: width - 16, h: slotHeight };
    const lotTop = this.slotArea.y + slotHeight + 26;
    this.lotArea = { x: 26, y: lotTop, w: width - 52, h: bottom - lotTop - 24 };
    this.queuePath = buildQueuePath(this.queueArea);
    this.queueLength = this.queuePath.reduce((sum, s) => sum + s.length, 0);
    this.queueStep = (this.queueLength - QUEUE_START) / VISIBLE_PASSENGERS;
    const rowTop = this.queuePath.at(-1).y1;
    this.station = { x: 12, y: top + 4, w: width * 0.46 - 4, h: rowTop + 20 - top - 4 };

    const b = lotBounds(level);
    const w = Math.max(MIN_LOT_SPAN, b.maxX - b.minX);
    const h = Math.max(MIN_LOT_SPAN, b.maxY - b.minY);
    this.scale = Math.min(this.lotArea.w / w, this.lotArea.h / h);
    this.originX = this.lotArea.x + this.lotArea.w / 2 - ((b.minX + b.maxX) / 2) * this.scale;
    this.originY = this.lotArea.y + this.lotArea.h / 2 - ((b.minY + b.maxY) / 2) * this.scale;
    this.carScale = Math.min(this.scale, (slotHeight - 10) / CAR_TYPES.l.length);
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
    return { x: r.x + r.w / 2, y: r.y + r.h / 2, heading: -Math.PI / 2, scale: Math.min(this.carScale, (r.w - 6) / CAR_TYPES.l.width) };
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

  paintLayer(paint) {
    const layer = document.createElement('canvas');
    layer.width = this.canvas.width;
    layer.height = this.canvas.height;
    const ctx = layer.getContext('2d');
    ctx.scale(this.ratio, this.ratio);
    paint(ctx);
    return layer;
  }

  paintBackground() {
    const { queueArea: q, lotArea, width } = this;
    const curb = q.y + q.h + 4;
    return this.paintLayer((ctx) => {
      paintLawn(ctx, width, curb, q.y);
      const points = [{ x: width / 2, y: curb }];
      for (let d = 0; d <= this.queueLength; d += 4) points.push(pointOnPath(this.queuePath, d));
      paintPath(ctx, points);
      paintTrees(ctx, [[22, curb - 30, 15], [54, curb - 20, 11], [width - 14, q.y + 12, 13]]);
      paintRoads(ctx, width, curb, this.height, lotArea);
    });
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

  drawCar({ type, color, mystery }, pose, { cached = false, showSeats = false }) {
    const { heading, scale } = pose;
    const render = (ctx) => paintCar(ctx, { type, color, mystery, heading, scale, showSeats });
    if (cached) {
      const size = (CAR_TYPES[type].length + 6) * scale + 14;
      const key = `${type}|${mystery ? 'x' : color}|${heading.toFixed(3)}|${scale.toFixed(3)}|${showSeats}`;
      this.drawSprite(this.sprite(key, size, size, render), pose.x, pose.y);
      return;
    }
    this.ctx.save();
    this.ctx.translate(pose.x, pose.y);
    render(this.ctx);
    this.ctx.restore();
  }

  drawPerson(color, index, x, y, size = 1) {
    const look = index % PERSON_LOOKS;
    const { width, height } = PERSON_SIZE;
    const entry = this.sprite(`person|${color}|${look}`, width, height, (ctx) => paintPerson(ctx, color, look));
    this.ctx.drawImage(entry.canvas, x - (width * size) / 2, y - (height * size) / 2, width * size, height * size);
  }

  drawQueue(game, offset) {
    const visible = [];
    const count = Math.min(VISIBLE_PASSENGERS, game.queue.length - game.head);
    for (let i = 0; i < count; i++) {
      const spot = pointOnPath(this.queuePath, QUEUE_START + (i + offset) * this.queueStep);
      if (!spot) break;
      visible.push({ x: spot.x, y: spot.y - 9, index: game.head + i });
    }
    visible.sort((a, b) => a.y - b.y);
    for (const p of visible) this.drawPerson(game.queue[p.index], p.index, p.x, p.y);
    const { x, y, w, h } = this.station;
    const station = this.sprite('station', w + 20, h + 24, (ctx) => paintStation(ctx, { x: -w / 2, y: -h / 2, w, h }));
    this.drawSprite(station, x + w / 2, y + h / 2);
  }

  drawBadge(car, pose, kind) {
    const { ctx } = this;
    const r = Math.max(8, this.scale * 2.3);
    const back = (CAR_TYPES[car.type].length * this.scale) / 2 - r * 0.6;
    ctx.save();
    ctx.translate(pose.x - Math.cos(pose.heading) * back, pose.y - Math.sin(pose.heading) * back - 2);
    paintBadge(ctx, kind, car.pair, r);
    ctx.restore();
  }

  highlightCar(car, time) {
    const { ctx } = this;
    const pose = this.lotPose(car);
    const pad = 3 + Math.sin(time / 160) * 1.5;
    const spec = CAR_TYPES[car.type];
    const length = spec.length * this.scale + pad * 2;
    const width = spec.width * this.scale + pad * 2;
    ctx.save();
    ctx.translate(pose.x, pose.y);
    ctx.rotate(pose.heading);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    roundRect(ctx, -length / 2, -width / 2, length, width, width * 0.28);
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
    for (let i = 0; i < game.slots.length; i++) paintSlot(ctx, this.slotRect(i, game.slots.length));

    const look = (id) => ({ type: level.cars[id].type, color: game.colors[id], mystery: !game.revealed[id] });
    const parkedInLot = level.garages.map((garage, i) => ({ y: garage.y, garage, remaining: game.garageRemaining(i) }));
    level.cars.forEach((car, id) => game.status[id] === STATUS.LOT && parkedInLot.push({ y: car.y, car, id }));
    parkedInLot.sort((a, b) => a.y - b.y);
    for (const { garage, remaining, car, id } of parkedInLot) {
      if (garage) {
        const entry = this.sprite(`garage|${garage.angle}|${remaining}`, this.scale * 16 + 14, this.scale * 16 + 14, (c) =>
          paintGarage(c, garage.angle, this.scale, remaining));
        this.drawSprite(entry, this.originX + garage.x * this.scale, this.originY + garage.y * this.scale);
        continue;
      }
      const pose = this.lotPose(car);
      const nudge = scene.nudges.get(id) ?? 0;
      pose.x += Math.cos(pose.heading) * nudge;
      pose.y += Math.sin(pose.heading) * nudge;
      this.drawCar(look(id), pose, { cached: true, showSeats: true });
      if (game.isLocked(id)) this.drawBadge(car, pose, 'lock');
      else if (car.keyFor !== undefined && game.status[car.keyFor] <= STATUS.LOT) this.drawBadge(car, pose, 'key');
    }
    if (scene.picking) for (const { car } of parkedInLot) if (car) this.highlightCar(car, time);
    if (scene.hintCar >= 0) this.highlightCar(level.cars[scene.hintCar], time);

    game.slots.forEach((id, i) => {
      if (id < 0 || game.status[id] !== STATUS.PARKED) return;
      const pose = this.slotPose(i, game.slots.length);
      this.drawCar(look(id), pose, { cached: true });
      ctx.save();
      ctx.translate(pose.x, this.slotArea.y + this.slotArea.h - 6);
      paintSeatCounter(ctx, game.seatsLeft(id));
      ctx.restore();
    });
    for (const mover of scene.movers) {
      this.drawCar(look(mover.id), mover.pose, { showSeats: mover.arriving });
      if (!mover.airlift) continue;
      ctx.save();
      ctx.translate(mover.pose.x, mover.pose.y - 14);
      paintHelicopter(ctx, time);
      ctx.restore();
    }
    for (const w of scene.walkers) this.drawPerson(w.color, w.index, w.x, w.y, w.size);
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
        Math.max(0, across - (CAR_TYPES[car.type].width * this.scale) / 2),
      );
      if (outside < bestDistance) {
        bestDistance = outside;
        best = id;
      }
    });
    return best;
  }
}
