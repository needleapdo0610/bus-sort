import {
  PALETTE, PERSON_SIZE, paintBadge, paintBarrier, paintCar, paintChain, paintField, paintGarage, paintGoSign, paintShoutText, paintHelicopter, paintIce, paintPerson, paintPuff,
  paintSeatCounter, paintSlot, roundRect,
} from './art.js';
import { ENTRY_ROW, LANES, LEFT_ENTRY_ROW, RING_ROWS, STATUS } from './engine.js';
import { lotBounds } from './generator.js';
import { CAR_TYPES } from './geometry.js';

const LOT_FILL = 0.94;
const MAX_LOT_SCALE = 4;
const MAX_WIDE_LOT_SCALE = 5.2;
const MAX_PIXELS = 9e6;
const WIDE_LOT_MARGIN = 30;
const TIP_ROOM = 50;
const SLOT_COLUMNS = 7;
const SLOT_TILT = 0.3;
export const ROAD_ROWS = 18;
const EXIT_ANGLE = Math.PI / 2 - 0.35;
const CORNER = 26;
const STEP_TIME = 90;
const WAITING_ROW = 2.6;
const RING_HEADROOM = 18;
const HIDDEN_COLOR = -1;

export const SLOT_HEADING = -Math.PI / 2 - SLOT_TILT;

const mix = (a, b, t) => a + (b - a) * t;

// Damped spring (stiffness 520, damping 15) starting squashed: the landing bounce of a parked car.
const SPRING_W = Math.sqrt(520);
const SPRING_ZETA = 15 / (2 * SPRING_W);
const SPRING_WD = SPRING_W * Math.sqrt(1 - SPRING_ZETA ** 2);
const settleSpring = (t) => 0.08 * Math.exp(-SPRING_ZETA * SPRING_W * t) * Math.cos(SPRING_WD * t);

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
  return { cx, cy, outerX, outerY, innerX, innerY, gate: outerX * 0.27, angles, spacing: length / RING_ROWS };
}

export function smoothPath(corners) {
  const path = [];
  let length = 0;
  const add = (x, y) => {
    const last = path.at(-1);
    const step = last ? Math.hypot(x - last.x, y - last.y) : 0;
    if (last && step < 0.01) return;
    length += step;
    path.push({ x, y, length });
  };
  corners.forEach((corner, i) => {
    const before = corners[i - 1];
    const after = corners[i + 1];
    if (!before || !after) return add(corner.x, corner.y);
    const into = Math.hypot(corner.x - before.x, corner.y - before.y);
    const out = Math.hypot(after.x - corner.x, after.y - corner.y);
    if (!into || !out) return;
    const cut = Math.min(CORNER, into / 2, out / 2);
    const from = { x: mix(corner.x, before.x, cut / into), y: mix(corner.y, before.y, cut / into) };
    const to = { x: mix(corner.x, after.x, cut / out), y: mix(corner.y, after.y, cut / out) };
    for (let k = 0; k <= 8; k++) {
      const t = k / 8;
      add(mix(mix(from.x, corner.x, t), mix(corner.x, to.x, t), t), mix(mix(from.y, corner.y, t), mix(corner.y, to.y, t), t));
    }
  });
  return { path, length };
}

export function pointOn(path, travelled) {
  const next = path.findIndex((p) => p.length >= travelled);
  const i = next < 0 ? path.length - 1 : Math.max(1, next);
  const a = path[i - 1];
  const b = path[i];
  const t = Math.min(1, Math.max(0, (travelled - a.length) / (b.length - a.length)));
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), heading: Math.atan2(b.y - a.y, b.x - a.x) };
}

export class Renderer {
  constructor(canvas) {
    this.theme = 'light';
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sprites = new Map();
  }

  // Everything is laid out in phone-sized units; `zoom` is how many screen pixels one of them takes.
  // `split` is only given on wide screens: the car park fills everything left of it, the ring and parking slots go right of it.
  layout({ width, height, top, bottom, zoom = 1, split = 0 }, level) {
    const ratio = Math.min(Math.min(3, window.devicePixelRatio || 1) * zoom, Math.sqrt(MAX_PIXELS / (width * height)));
    this.ratio = ratio;
    this.zoom = zoom;
    this.split = split;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.sprites.clear();

    if (split) this.placeWide(top, bottom);
    else this.placeTall(top, bottom);
    this.personScale = Math.min(1.25, (this.ring.outerX - this.ring.innerX) / 54);
    this.queueTop = top;
    this.roads = { right: this.buildRoad('right') };
    if (level.leftCount) this.roads.left = this.buildRoad('left');

    const b = lotBounds(level);
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    this.scale = Math.min(split ? MAX_WIDE_LOT_SCALE : MAX_LOT_SCALE, LOT_FILL * Math.min(this.lotArea.w / w, this.lotArea.h / h));
    this.originX = this.lotArea.x + this.lotArea.w / 2 - ((b.minX + b.maxX) / 2) * this.scale;
    this.originY = this.lotArea.y + this.lotArea.h / 2 - ((b.minY + b.maxY) / 2) * this.scale;
    this.carScale = Math.min(this.scale, (this.slotArea.h + 2) / CAR_TYPES.l.length);
    this.background = this.paintLayer((ctx) => paintField(ctx, {
      width, height, ring: this.ring, roads: Object.values(this.roads), yardTop: this.yardTop, yardBottom: this.yardBottom, lotBottom: bottom, split, theme: this.theme,
    }));
  }

  placeTall(top, bottom) {
    const { width } = this;
    const usable = bottom - top;
    const ringHeight = Math.min(200, Math.max(128, usable * 0.27));
    const outerY = ringHeight / 2 - 5;
    // Heads of the passengers on the far side of the ring stand above its edge, so keep them clear of the buttons.
    const ringTop = top + RING_HEADROOM;
    this.ring = buildRing(width / 2, ringTop + ringHeight / 2, Math.min(width * 0.37, outerY * 1.72), outerY);
    this.yardTop = ringTop + ringHeight + 4;
    const slotHeight = Math.min(58, Math.max(44, usable * 0.085));
    this.slotArea = { x: 30, y: this.yardTop + 10, w: width - 60, h: slotHeight };
    this.lane = this.slotArea.y + slotHeight + 26;
    this.yardBottom = this.lane + 8;
    this.lotArea = { x: 20, y: this.yardBottom + 12, w: width - 40, h: bottom - this.yardBottom - 26 };
  }

  placeWide(top, bottom) {
    const { split } = this;
    const column = this.width - split;
    const slotHeight = 68;
    const yardHeight = slotHeight + 58;
    const room = bottom - TIP_ROOM - top - RING_HEADROOM - 4 - yardHeight;
    const outerX = Math.min(column * 0.37, (Math.min(250, Math.max(128, room)) / 2 - 5) * 1.72);
    const outerY = outerX / 1.72;
    const spare = Math.max(0, room - outerY * 2 - 10);
    const cy = top + RING_HEADROOM + spare * 0.55 + outerY + 5;
    this.ring = buildRing(split + column / 2, cy, outerX, outerY);
    this.yardTop = cy + outerY + 9;
    this.slotArea = { x: split + 30, y: this.yardTop + 10, w: column - 60, h: slotHeight };
    this.lane = this.slotArea.y + slotHeight + 26;
    this.yardBottom = this.yardTop + yardHeight;
    this.lotArea = { x: WIDE_LOT_MARGIN, y: WIDE_LOT_MARGIN, w: split - WIDE_LOT_MARGIN * 2, h: this.height - WIDE_LOT_MARGIN * 2 };
  }

  lotPose(car) {
    return {
      x: this.originX + car.x * this.scale,
      y: this.originY + car.y * this.scale,
      heading: (car.angle * Math.PI) / 180,
      scale: this.scale,
    };
  }

  buildRoad(side) {
    const left = side === 'left';
    const merge = this.ringSpot(left ? LEFT_ENTRY_ROW : ENTRY_ROW, (LANES - 1) / 2);
    // The queue leaves the screen sideways below the buttons, so nobody waits under them.
    const width = this.ring.outerX * 0.44;
    const head = PERSON_SIZE.height * 0.62 * this.personScale;
    const level = Math.min(merge.y, this.queueTop + width * 0.35 + head + 8);
    const out = left ? -1 : 1;
    let end = { x: left ? -90 : this.width + 90, y: level };
    let bend = { x: merge.x + out * Math.max(24, (merge.y - level) * 1.2), y: level };
    if (left && this.split) {
      // The car park is on that side of a wide screen, so this queue comes in from the top instead.
      end = { x: this.split + 9 + width / 2, y: -90 };
      bend = { x: end.x, y: merge.y - 20 };
    }
    const points = [];
    let length = 0;
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      const x = mix(mix(merge.x, bend.x, t), mix(bend.x, end.x, t), t);
      const y = mix(mix(merge.y, bend.y, t), mix(bend.y, end.y, t), t);
      if (i) length += Math.hypot(x - points[i - 1].x, y - points[i - 1].y);
      points.push({ x, y, length });
    }
    // The queue waits outside the ring, behind the point where its road leaves the ring's asphalt.
    const { cx, cy, outerX, outerY, spacing } = this.ring;
    const outside = (p) => ((p.x - cx) / (outerX + 4)) ** 2 + ((p.y - cy) / (outerY + 4)) ** 2 > 1;
    const edge = points.find(outside) ?? points.at(-1);
    const wait = Math.max(WAITING_ROW, edge.length / spacing + 0.9);
    return { points, length, width, wait };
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

  roadSpot(side, row, ringLane) {
    const lane = side === 'left' ? ringLane : LANES - 1 - ringLane;
    const { points, length, width } = this.roads[side];
    const wanted = row * this.ring.spacing;
    if (wanted > length) return null;
    const i = Math.max(1, points.findIndex((p) => p.length >= wanted));
    const a = points[i - 1];
    const b = points[i];
    const t = (wanted - a.length) / (b.length - a.length);
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    const shift = (lane / (LANES - 1) - 0.5) * width * 0.7;
    return { x: mix(a.x, b.x, t) - Math.sin(heading) * shift, y: mix(a.y, b.y, t) + Math.cos(heading) * shift, heading };
  }

  boardingRoute(lane, slotIndex, slotCount) {
    const start = this.ringSpot(0, lane);
    const seat = this.slotPose(slotIndex, slotCount);
    const ahead = CAR_TYPES.l.length * seat.scale * 0.2;
    const end = { x: seat.x + Math.cos(seat.heading) * ahead, y: seat.y + Math.sin(seat.heading) * ahead };
    const gateX = this.ring.cx + Math.max(-1, Math.min(1, (end.x - this.ring.cx) / 90)) * this.ring.gate * 0.6;
    return { start, via: { x: gateX, y: this.ring.cy + this.ring.outerY }, end };
  }

  slotCenter(index, count) {
    const columns = Math.max(SLOT_COLUMNS, count);
    const pitch = Math.min(this.split ? 60 : 54, this.slotArea.w / columns);
    return {
      x: this.slotArea.x + this.slotArea.w / 2 + (index - (columns - 1) / 2) * pitch,
      y: this.slotArea.y + this.slotArea.h / 2,
      w: Math.min(this.split ? 42 : 36, pitch * 0.72),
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
    const aside = this.split ? 8 : 12;
    const edges = {
      left: this.lotArea.x - aside,
      right: this.lotArea.x + this.lotArea.w + aside,
      top: this.split ? this.lotArea.y - aside : this.lane,
      bottom: this.lotArea.y + this.lotArea.h + aside,
    };
    const dx = Math.cos(start.heading);
    const dy = Math.sin(start.heading);
    const reach = (edge, from, step) => (Math.abs(step) < 1e-3 ? Infinity : (edge - from) / step);
    const tx = reach(dx > 0 ? edges.right : edges.left, start.x, dx);
    const ty = reach(dy > 0 ? edges.bottom : edges.top, start.y, dy);
    const t = Math.max(0, Math.min(tx, ty));
    const exit = { x: start.x + dx * t, y: start.y + dy * t };
    const points = [start, exit];
    if (this.split) {
      // Follow the edge of the car park round to its gate on the right.
      if (tx <= ty && dx < 0) {
        const around = (y) => Math.abs(exit.y - y) + Math.abs(this.lane - y);
        exit.y = Math.max(edges.top, Math.min(edges.bottom, exit.y));
        const y = around(edges.top) < around(edges.bottom) ? edges.top : edges.bottom;
        points.push({ x: exit.x, y }, { x: edges.right, y });
      } else if (ty < tx) points.push({ x: edges.right, y: exit.y });
      points.push({ x: edges.right, y: this.lane });
    } else if (ty < tx && dy > 0) {
      const side = exit.x < this.width / 2 ? edges.left : edges.right;
      points.push({ x: side, y: edges.bottom }, { x: side, y: edges.top });
    } else if (tx <= ty) {
      points.push({ x: exit.x, y: edges.top });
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

  drawCar({ type, color, mystery, held = false }, pose, { cached = false, arrow = true } = {}) {
    const { heading, scale } = pose;
    const render = (ctx) => paintCar(ctx, { type, color, mystery, held, heading, scale, arrow, theme: this.theme });
    if (cached) {
      const size = (CAR_TYPES[type].length + 6) * scale + 30;
      const key = `${type}|${mystery ? 'x' : color}|${held}|${this.theme}|${heading.toFixed(3)}|${scale.toFixed(3)}|${arrow}`;
      this.drawSprite(this.sprite(key, size, size, render), pose.x, pose.y);
      return;
    }
    this.ctx.save();
    this.ctx.translate(pose.x, pose.y);
    render(this.ctx);
    this.ctx.restore();
  }

  drawPerson(color, x, y, step, { size = 1, lean = 0, alpha = 1 } = {}) {
    const { ctx } = this;
    const grow = this.personScale;
    const width = PERSON_SIZE.width * grow;
    const height = PERSON_SIZE.height * grow;
    const entry = this.sprite(`person|${color}|${step}`, width, height, (c) => {
      c.scale(grow, grow);
      paintPerson(c, color, step);
    });
    if (!lean && alpha === 1) {
      ctx.drawImage(entry.canvas, x - width / 2, y - height * 0.62, width, height);
      return;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(lean);
    ctx.globalAlpha = alpha;
    ctx.drawImage(entry.canvas, (-width * size) / 2, -height * size * 0.62, width * size, height * size);
    ctx.restore();
  }

  drawPassengers({ game, ringPhase, entering, roadSide, roadOffset, leadCell, time }) {
    const crowd = [];
    const stepOf = (seed) => (Math.floor(time / STEP_TIME) + seed) % 4;
    let sign = null;
    game.ring.forEach((color, cell) => {
      if (color < 0) return;
      const lane = cell % LANES;
      const row = (Math.floor(cell / LANES) - game.exitRow + RING_ROWS) % RING_ROWS;
      const spot = this.ringSpot(row - ringPhase, lane);
      if (entering.has(cell)) {
        const from = this.roadSpot(roadSide, this.roads[roadSide].wait, lane);
        spot.x = mix(from.x, spot.x, ringPhase);
        spot.y = mix(from.y, spot.y, ringPhase);
      }
      if (cell === leadCell) sign = spot;
      crowd.push({ color, step: stepOf(cell * 3), ...spot });
    });
    const line = (side, from, to) => {
      const firstRow = Math.floor(from / LANES);
      const offset = game.head === 0 || side === roadSide ? roadOffset : 0;
      for (let i = from; i < Math.min(to, (firstRow + ROAD_ROWS) * LANES); i++) {
        const spot = this.roadSpot(side, Math.floor(i / LANES) - firstRow + this.roads[side].wait + offset, i % LANES);
        if (!spot) continue;
        if (game.head === 0 && i === 1) sign = spot;
        crowd.push({ color: game.isMasked(i) ? HIDDEN_COLOR : game.queue[i], step: offset > 0 ? stepOf(i * 3) : 0, ...spot });
      }
    };
    if (game.fromLeft()) line('left', game.head, game.leftEnd);
    line('right', Math.max(game.head, game.leftEnd ?? 0), game.queue.length);
    crowd.sort((a, b) => a.y - b.y);
    for (const p of crowd) this.drawPerson(p.color, p.x, p.y, p.step);
    if (game.fromLeft()) {
      const spot = this.roadSpot('right', this.roads.right.wait - 0.7, (LANES - 1) / 2);
      this.ctx.save();
      this.ctx.translate(spot.x, spot.y);
      this.ctx.rotate(spot.heading + Math.PI / 2);
      paintBarrier(this.ctx, this.roads.right.width);
      this.ctx.restore();
    }
    if (!sign) return;
    this.ctx.save();
    this.ctx.translate(sign.x, sign.y - 8);
    paintGoSign(this.ctx);
    this.ctx.restore();
  }

  drawPuff({ x, y, r, age, life }) {
    const size = r * (age < 60 ? 0.5 + age / 120 : 1 - (age - 60) / (life - 60));
    if (size <= 0.2) return;
    this.ctx.save();
    this.ctx.translate(x, y);
    paintPuff(this.ctx, size);
    this.ctx.restore();
  }

  drawShout({ x, y, text, size, color, age, life }) {
    const { ctx } = this;
    const t = age / life;
    const fade = Math.min(1, (1 - t) * 3);
    const bounce = age < 140 ? (age / 140) * 1.25 : Math.max(1, 1.25 - (age - 140) / 480);
    ctx.save();
    ctx.translate(x, y);
    const wave = Math.min(1, age / 420);
    if (wave < 1) {
      ctx.globalAlpha = 1 - wave;
      ctx.strokeStyle = PALETTE[color].light;
      ctx.lineWidth = 9 * (1 - wave) + 1;
      ctx.beginPath();
      ctx.arc(0, 0, 12 + 52 * wave * size, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = fade;
    ctx.translate(Math.max(56 * size - x, Math.min(this.width - 56 * size - x, 0)), -34 - 26 * t);
    ctx.scale(bounce * size, bounce * size);
    paintShoutText(ctx, text);
    ctx.restore();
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

  drawIce(car, pose, left) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(pose.x, pose.y);
    paintIce(ctx, { length: CAR_TYPES[car.type].length * this.scale, width: CAR_TYPES[car.type].width * this.scale, heading: pose.heading, left });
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
      paintSlot(ctx, w, h, { spare: i >= count, reserved: i < count && game.status[game.slots[i]] === STATUS.TRANSIT, theme: this.theme });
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
      // A bus that gets bumped rocks away and back with a shrinking wobble.
      for (const shove of scene.shoves ?? []) {
        if (shove.id !== id || shove.t < shove.delay) continue;
        const t = shove.t - shove.delay;
        const push = Math.max(3.5, this.scale * 1.8) * Math.exp(-t / 75) * Math.sin(t * 0.05);
        pose.x += shove.dx * push;
        pose.y += shove.dy * push;
      }
      // Cars that can't drive out yet get a grey arrow, so the ones you can tap stand out.
      const held = !scene.picking && !game.canMove(id);
      this.drawCar({ ...look(id), held }, pose, { cached: true });
      if (game.iceLeft(id)) this.drawIce(car, pose, game.iceLeft(id));
      if (game.isLocked(id)) this.drawBadge(car, pose, 'lock');
      else if (car.keyFor !== undefined && game.status[car.keyFor] <= STATUS.LOT) this.drawBadge(car, pose, 'key');
    }
    for (const { car, id } of parkedInLot) {
      const partner = car ? game.partnerOf(id) : -1;
      if (partner > id) paintChain(ctx, this.lotPose(car), this.lotPose(level.cars[partner]), Math.max(3, this.scale * 0.9));
    }
    if (scene.picking) for (const { car } of parkedInLot) if (car) this.highlightCar(car, time);
    if (scene.hintCar >= 0) this.highlightCar(level.cars[scene.hintCar], time);

    game.slots.forEach((id, i) => {
      if (id < 0 || game.status[id] !== STATUS.PARKED) return;
      const pose = this.slotPose(i, game.slots.length);
      const bounce = scene.settles?.get(id);
      const grow = bounce ? 1 + bounce.amp * settleSpring(bounce.age / 1000) : 1;
      if (grow === 1) this.drawCar(look(id), pose, { cached: true, arrow: false });
      else {
        // A parked car lands with a small damped squash and rebound, and dips a little as each passenger gets on.
        ctx.save();
        ctx.translate(pose.x, pose.y);
        ctx.scale(grow, 2 - grow);
        ctx.translate(-pose.x, -pose.y);
        this.drawCar(look(id), pose, { cached: true, arrow: false });
        ctx.restore();
      }
      ctx.save();
      ctx.translate(pose.x + 6, this.slotArea.y + this.slotArea.h + 13);
      if (grow !== 1) ctx.scale(1 + (grow - 1) * 2.5, 1 + (grow - 1) * 2.5);
      paintSeatCounter(ctx, game.seatsLeft(id) + (scene.boarding.get(id) ?? 0), game.colors[id], this.slotCenter(i, count).pitch - 3);
      ctx.restore();
    });
    for (const p of scene.puffs) if (!p.above) this.drawPuff(p);
    for (const { id, slot, pose } of scene.leaving) {
      this.drawCar(look(id), pose, { arrow: false });
      const seats = scene.boarding.get(id) ?? 0;
      if (!seats) continue;
      ctx.save();
      ctx.translate(pose.x + 6, this.slotArea.y + this.slotArea.h + 13);
      paintSeatCounter(ctx, seats, game.colors[id], this.slotCenter(slot, count).pitch - 3);
      ctx.restore();
    }
    for (const mover of scene.movers) {
      const { x, y, heading } = mover.pose;
      const lean = (mover.lean ?? 0) * 3;
      const stretch = mover.stretch ?? 0;
      ctx.save();
      // Swing out in turns (sideways shift) and stretch on launch / squat on braking along the body.
      ctx.translate(x - Math.sin(heading) * lean, y + Math.cos(heading) * lean);
      ctx.rotate(heading);
      ctx.scale(1 + stretch, 1 - stretch * 0.6);
      ctx.rotate(-heading);
      ctx.translate(-x, -y);
      this.drawCar(look(mover.id), mover.pose);
      ctx.restore();
      if (!mover.airlift) continue;
      ctx.save();
      ctx.translate(mover.pose.x, mover.pose.y - 14);
      paintHelicopter(ctx, time);
      ctx.restore();
    }
    for (const w of scene.walkers) this.drawPerson(w.color, w.x, w.y, Math.floor(time / 60 + w.seed) % 4, w);
    for (const p of scene.puffs) if (p.above) this.drawPuff(p);
    for (const c of scene.confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.spin);
      ctx.scale(c.size, c.size * Math.cos(c.spin * 1.7));
      ctx.fillStyle = PALETTE[c.color].top;
      ctx.fillRect(-4, -2.5, 8, 5);
      ctx.restore();
    }
    for (const shout of scene.shouts) this.drawShout(shout);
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
