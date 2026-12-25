import {
  PALETTE, PERSON_SIZE, paintBadge, paintCar, paintField, paintGarage, paintHelicopter, paintPerson, paintSeatCounter,
  paintSlot, roundRect,
} from './art.js';
import { ENTRY_ROW, LANES, RING_ROWS, STATUS } from './engine.js';
import { lotBounds } from './generator.js';
import { CAR_TYPES } from './geometry.js';

const MIN_LOT_SPAN = 52;
const SLOT_COLUMNS = 7;
const SLOT_TILT = 0.3;
const ROAD_ROWS = 14;
const EXIT_ANGLE = Math.PI / 2;

export const SLOT_HEADING = -Math.PI / 2 - SLOT_TILT;

const mix = (a, b, t) => a + (b - a) * t;

function buildRing(cx, cy, outerX, outerY) {
  const innerX = outerX * 0.55;
  const innerY = outerY * 0.42;
  const samples = [];
  let length = 0;
  const steps = 720;
  for (let i = 0; i <= steps; i++) {
    const angle = EXIT_ANGLE - (i / steps) * Math.PI * 2;
    const x = (Math.cos(angle) * (outerX + innerX)) / 2;
    const y = (Math.sin(angle) * (outerY + innerY)) / 2;
    if (i) length += Math.hypot(x - samples[i - 1].x, y - samples[i - 1].y);
    samples.push({ x, y, angle, length });
  }
  const angles = [];
  for (let i = 0, k = 0; i <= RING_ROWS * 16; i++) {
    const wanted = (i / (RING_ROWS * 16)) * length;
    while (k < steps && samples[k].length < wanted) k++;
    angles.push(samples[k].angle);
  }
  return { cx, cy, outerX, outerY, innerX, innerY, gate: outerX * 0.2, angles, spacing: length / RING_ROWS };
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
    const ringHeight = Math.min(200, Math.max(128, usable * 0.27));
    const outerY = ringHeight / 2 - 5;
    this.ring = buildRing(width / 2, top + ringHeight / 2, Math.min(width * 0.37, outerY * 1.72), outerY);
    this.road = this.buildRoad();
    this.personScale = Math.min(1.25, this.ring.spacing / 17);

    const yardTop = top + ringHeight + 4;
    const slotHeight = Math.min(66, Math.max(48, usable * 0.095));
    this.slotArea = { x: 30, y: yardTop + 14, w: width - 60, h: slotHeight };
    this.lane = this.slotArea.y + slotHeight + 38;
    const lotTop = this.lane + 14;
    this.lotArea = { x: 30, y: lotTop + 22, w: width - 60, h: bottom - lotTop - 46 };

    const b = lotBounds(level);
    const w = Math.max(MIN_LOT_SPAN, b.maxX - b.minX);
    const h = Math.max(MIN_LOT_SPAN, b.maxY - b.minY);
    this.scale = Math.min(this.lotArea.w / w, this.lotArea.h / h);
    this.originX = this.lotArea.x + this.lotArea.w / 2 - ((b.minX + b.maxX) / 2) * this.scale;
    this.originY = this.lotArea.y + this.lotArea.h / 2 - ((b.minY + b.maxY) / 2) * this.scale;
    this.carScale = Math.min(this.scale, (slotHeight + 2) / CAR_TYPES.l.length);
    this.background = this.paintLayer((ctx) => paintField(ctx, { width, height, ring: this.ring, road: this.road, yardTop, lotTop }));
  }

  lotPose(car) {
    return {
      x: this.originX + car.x * this.scale,
      y: this.originY + car.y * this.scale,
      heading: (car.angle * Math.PI) / 180,
      scale: this.scale,
    };
  }

  buildRoad() {
    const merge = this.ringSpot(ENTRY_ROW, (LANES - 1) / 2);
    const end = { x: this.width - 22, y: -70 };
    const bend = { x: this.width - 30, y: merge.y - 34 };
    const points = [];
    let length = 0;
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      const x = mix(mix(merge.x, bend.x, t), mix(bend.x, end.x, t), t);
      const y = mix(mix(merge.y, bend.y, t), mix(bend.y, end.y, t), t);
      if (i) length += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
      points.push({ x, y, length });
    }
    return { points, length, width: this.ring.outerX * 0.44 };
  }

  ringSpot(row, lane) {
    const { cx, cy, outerX, outerY, innerX, innerY, angles } = this.ring;
    const turn = (((row / RING_ROWS) % 1) + 1) % 1;
    const at = turn * (angles.length - 1);
    const low = Math.floor(at);
    const angle = mix(angles[low], angles[Math.min(low + 1, angles.length - 1)], at - low);
    const t = 0.15 + (0.7 * lane) / (LANES - 1);
    return { x: cx + Math.cos(angle) * mix(innerX, outerX, t), y: cy + Math.sin(angle) * mix(innerY, outerY, t) };
  }

  roadSpot(row, lane) {
    const { points, length, width } = this.road;
    const wanted = row * this.ring.spacing;
    if (wanted > length) return null;
    const i = Math.max(1, points.findIndex((p) => p.length >= wanted));
    const a = points[i - 1];
    const b = points[i];
    const t = (wanted - a.length) / (b.length - a.length);
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    const side = (lane / (LANES - 1) - 0.5) * width * 0.7;
    return { x: mix(a.x, b.x, t) - Math.sin(heading) * side, y: mix(a.y, b.y, t) + Math.cos(heading) * side };
  }

  slotCenter(index, count) {
    const columns = Math.max(SLOT_COLUMNS, count);
    const pitch = Math.min(54, this.slotArea.w / columns);
    return {
      x: this.width / 2 + (index - (columns - 1) / 2) * pitch,
      y: this.slotArea.y + this.slotArea.h / 2,
      w: Math.min(36, pitch * 0.72),
      h: this.slotArea.h,
      pitch,
    };
  }

  slotPose(index, count) {
    const { x, y, w } = this.slotCenter(index, count);
    return { x, y, heading: SLOT_HEADING, scale: Math.min(this.carScale, (w + 2) / CAR_TYPES.l.width) };
  }

  approach(target) {
    return { x: target.x + Math.tan(SLOT_TILT) * (this.lane - target.y), y: this.lane };
  }

  spareSlotAt(game, x, y) {
    for (let i = game.slots.length; i < SLOT_COLUMNS; i++) {
      const slot = this.slotCenter(i, game.slots.length);
      if (Math.abs(x - slot.x) < slot.pitch / 2 && Math.abs(y - slot.y) < slot.h / 2 + 4) return true;
    }
    return false;
  }

  driveRoute(start, slotIndex, slotCount) {
    const target = this.slotPose(slotIndex, slotCount);
    const lane = {
      left: this.lotArea.x - 12,
      right: this.lotArea.x + this.lotArea.w + 12,
      top: this.lane,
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
    points.push(this.approach(target), target);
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

  drawCar({ type, color, mystery }, pose, { cached = false } = {}) {
    const { heading, scale } = pose;
    const render = (ctx) => paintCar(ctx, { type, color, mystery, heading, scale });
    if (cached) {
      const size = (CAR_TYPES[type].length + 6) * scale + 14;
      const key = `${type}|${mystery ? 'x' : color}|${heading.toFixed(3)}|${scale.toFixed(3)}`;
      this.drawSprite(this.sprite(key, size, size, render), pose.x, pose.y);
      return;
    }
    this.ctx.save();
    this.ctx.translate(pose.x, pose.y);
    render(this.ctx);
    this.ctx.restore();
  }

  drawPerson(color, x, y, size = 1) {
    const grow = this.personScale;
    const width = PERSON_SIZE.width * grow;
    const height = PERSON_SIZE.height * grow;
    const entry = this.sprite(`person|${color}`, width, height, (ctx) => {
      ctx.scale(grow, grow);
      paintPerson(ctx, color);
    });
    this.ctx.drawImage(entry.canvas, x - (width * size) / 2, y - height * size * 0.62, width * size, height * size);
  }

  drawPassengers({ game, ringPhase, entering, roadOffset }) {
    const crowd = [];
    game.ring.forEach((color, cell) => {
      if (color < 0) return;
      const lane = cell % LANES;
      const row = (Math.floor(cell / LANES) - game.exitRow + RING_ROWS) % RING_ROWS;
      const spot = this.ringSpot(row - ringPhase, lane);
      if (entering.has(cell)) {
        const from = this.roadSpot(1, LANES - 1 - lane);
        spot.x = mix(from.x, spot.x, ringPhase);
        spot.y = mix(from.y, spot.y, ringPhase);
      }
      crowd.push({ color, ...spot });
    });
    const firstRow = Math.floor(game.head / LANES);
    const last = Math.min(game.queue.length, (firstRow + ROAD_ROWS) * LANES);
    for (let i = game.head; i < last; i++) {
      const spot = this.roadSpot(Math.floor(i / LANES) - firstRow + 1 + roadOffset, LANES - 1 - (i % LANES));
      if (spot) crowd.push({ color: game.queue[i], ...spot });
    }
    crowd.sort((a, b) => a.y - b.y);
    for (const p of crowd) this.drawPerson(p.color, p.x, p.y);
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

    this.drawPassengers(scene);
    const count = game.slots.length;
    for (let i = 0; i < Math.max(count, SLOT_COLUMNS); i++) {
      const { x, y, w, h } = this.slotCenter(i, count);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-SLOT_TILT);
      paintSlot(ctx, w, h, i >= count);
      ctx.restore();
    }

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
      this.drawCar(look(id), pose, { cached: true });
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
      ctx.translate(pose.x + 6, this.slotArea.y + this.slotArea.h + 13);
      paintSeatCounter(ctx, game.seatsLeft(id), game.colors[id], this.slotCenter(i, count).pitch - 3);
      ctx.restore();
    });
    for (const mover of scene.movers) {
      this.drawCar(look(mover.id), mover.pose);
      if (!mover.airlift) continue;
      ctx.save();
      ctx.translate(mover.pose.x, mover.pose.y - 14);
      paintHelicopter(ctx, time);
      ctx.restore();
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
