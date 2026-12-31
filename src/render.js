import { PALETTE, paintBadge, paintCount, paintNoted, paintPlus, paintQuestion, paintSeatDigit, paintTag, paintVip, rgbOf, seatDigitWidth } from './art.js';
import { inStrips, paintBackdrop, takeSteps } from './backdrop.js';
import { ENTRY_ROW, beltOf, LANES, LEFT_ENTRY_ROW, RING_ROWS, STATUS, VIP_SLOT } from './engine.js';
import { BELT, lotBounds } from './generator.js';
import { CAR_TYPES, OLD_CAR_SIZES } from './geometry.js';
import { GROUND, RISE, STAND } from './gl.js';
import { openStage } from './stage.js';
import { drawLot, paintLot } from './lotart.js';

// Sizes and places are written for a screen 588 wide; `u` is how many points one of those takes on this screen.
export const DESIGN = { width: 588, height: 1280, tools: 142 };
const MIN_SQUEEZE = 0.72;
const WIDE_DESIGN_HEIGHT = 745;
const MAX_LOT_SCALE = 6.2;
const MAX_PIXELS = 7e6;
const WIDE_LOT_MARGIN = 34;
const SLOT_COLUMNS = 7;
const SLOT_TILT = (15 * Math.PI) / 180;
const BAY_SCALE = 4.75;
const ROOF = 6.1;
// Design units per second, measured on screen so that every level's belt looks equally unhurried.
const BELT_SPEED = 28.5;
// One turn of the round table, in milliseconds: about half as fast as the ring of passengers.
const TABLE_TIME = 12500;
const HIDDEN_COLOR = -1;
const TUNNEL_TURN = 0;
const ROW_GAP = 20.5;
const LANE_GAP = 18;
const PERSON = 1.32;

const mix = (a, b, t) => a + (b - a) * t;

// Directions on screen and on the ground differ, because the ground is seen at an angle.
export const groundHeading = (dx, dy) => Math.atan2(dy / GROUND, dx);
export const SLOT_HEADING = groundHeading(-Math.sin(SLOT_TILT), -Math.cos(SLOT_TILT));

export function unitFor(width, height, split) {
  if (split) return Math.min((width - split) / DESIGN.width, height / WIDE_DESIGN_HEIGHT);
  const squeeze = Math.min(1, Math.max(MIN_SQUEEZE, height / width / (DESIGN.height / DESIGN.width)));
  return (width / DESIGN.width) * squeeze;
}

export function smoothPath(corners, radius = 26) {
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
    const cut = Math.min(radius, into / 2, out / 2);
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
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), heading: groundHeading(b.x - a.x, b.y - a.y) };
}

export const LIGHT = { light: { sky: [1.09, 1.09, 1.1], shade: [0.78, 0.77, 0.9] }, dark: { sky: [0.92, 0.94, 1.04], shade: [0.56, 0.57, 0.76] } };

export class Renderer {
  constructor(canvas) {
    this.theme = 'light';
    this.canvas = canvas;
  }

  // The drawing part starts on its first picture, so that layouts can be worked out without a screen.
  get stage() {
    if (!this.glStage) {
      this.glStage = openStage(this.canvas);
      this.glStage.onRestore = () => {
        this.painted = null;
        this.paint();
      };
    }
    return this.glStage;
  }

  // Everything is laid out in phone-sized units; `zoom` is how many screen pixels one of them takes.
  // `split` is only given on wide screens: the car park fills everything left of it, the ring and parking slots go right of it.
  layout({ width, height, bottom, zoom = 1, split = 0 }, level) {
    this.ratio = Math.min(Math.min(3, window.devicePixelRatio || 1) * zoom, Math.sqrt(MAX_PIXELS / (width * height)));
    Object.assign(this, { width, height, zoom, split, level });
    const u = (this.u = unitFor(width, height, split));
    const cx = split ? split + (width - split) / 2 : width / 2;
    this.ring = { cx, cy: 253 * u, outer: 141 * u, hole: 61 * u, gate: 74 * u, gateAngle: 0.575 };
    this.yardTop = 355 * u;
    this.yardBottom = 549 * u;
    this.slotLine = { y: 438 * u, first: cx - 204 * u, pitch: 61 * u, w: 48.5 * u, h: 71 * u };
    this.outLane = 487 * u;
    this.lane = split ? this.outLane : 567 * u;
    this.roads = { left: this.buildRoad(-1), right: this.buildRoad(1) };
    this.bottom = bottom;
    // A resize or another theme lays out the car park that is being played, whose buses may have rolled on already.
    Object.assign(this, this.arrangeLot(level), { motion: this.motion ?? null });
    this.paint();
  }

  // Works out where a car park goes. Everything that belongs to one car park is in the answer, so that a second one can be
  // got ready while the first is still being played; see `prepareLot` and `drawCarPark`.
  arrangeLot(level) {
    const { width, height, split, u, yardBottom, bottom } = this;
    const margin = split ? WIDE_LOT_MARGIN : 8;
    const area = split
      ? { x: margin, y: margin, w: split - margin * 2, h: height - margin * 2 }
      : { x: margin, y: yardBottom + 27 * u, w: width - margin * 2, h: bottom - yardBottom - 31 * u };
    const b = lotBounds(level);
    const tall = (b.maxY - b.minY) * GROUND + ROOF * RISE;
    const scale = Math.min(MAX_LOT_SCALE * u * (split ? 1.5 : 1), area.w / (b.maxX - b.minX + (split ? 14 : 5)), area.h / (tall + (split ? 10 : 0)));
    const originX = area.x + area.w / 2 - ((b.minX + b.maxX) / 2) * scale;
    const originY = area.y + area.h / 2 - ((b.minY + b.maxY) / 2) * scale * GROUND + (ROOF * RISE * scale) / 2;
    // Buses drive round the block just outside the outermost vehicles.
    const reach = CAR_TYPES.s.width * 0.62;
    const around = {
      left: Math.max(reach * scale * 0.7, originX + (b.minX - reach) * scale),
      right: Math.min((split || width) - reach * scale * 0.7, originX + (b.maxX + reach) * scale),
      top: split ? Math.max(12, originY + (b.minY - reach) * scale * GROUND) : this.lane,
      bottom: Math.min(height - 4, originY + (b.maxY + reach) * scale * GROUND),
    };
    return { level, motion: null, u, scale, originX, originY, around, lotArea: area };
  }

  // Gets the next car park ready ahead of time: its places and its painted ground. Draw it with `drawCarPark` and, once it
  // is the one being played, call `layout` with its level, which finds everything done. Given a list `later`, the painting is
  // left on it in small steps.
  prepareLot(level, later) {
    const lot = this.arrangeLot(level);
    this.paintSheet(lot, later);
    return lot;
  }

  // Makes a car park that was got ready the one being played, without painting anything.
  adopt(lot) {
    Object.assign(this, lot);
  }

  // The painted ground of a car park, on a sheet of its own that can be moved about. The two newest are kept.
  paintSheet(lot, later) {
    const { width, height, split, u, ratio, theme, yardBottom, stage } = this;
    this.sheets ??= new Map();
    const { level } = lot;
    if (!level.lot) return;
    if (this.sheets.has(level)) return takeSteps(this.sheets.get(level).rest, later);
    // It reaches past the sides of the screen, where streets fade out, so that no cut edge shows while it moves.
    const [over, top] = split ? [0, 0] : [70 * u, yardBottom + 5 * u];
    const left = -over;
    const [w, h] = [(split ? split - 4 * u : width) + over * 2, height - top];
    const [across, down] = [Math.round(w * ratio), Math.round(h * ratio)];
    const key = `lot${(this.sheetCount = (this.sheetCount ?? 0) + 1)}`;
    const rest = inStrips(stage, stage.openSheet(key, across, down), across, down, (ctx) => {
      ctx.scale(across / w, down / h);
      ctx.save();
      ctx.translate(-left, -top);
      paintLot(ctx, { ...lot, split, theme, yardBottom, height });
      ctx.restore();
      // Counted from the corner of the sheet: both sides, and the bottom, where the open ground goes on.
      ctx.globalCompositeOperation = 'destination-out';
      const low = level.lot.kind === 'streets' ? 46 * u : 0;
      for (const [x0, y0, x1, y1, ...box] of [[over, 0, 0, 0, 0, 0, over, h], [w - over, 0, w, 0, w - over, 0, over, h], [0, h - low, 0, h, 0, h - low, w, low]]) {
        if (!box[2] || !box[3]) continue;
        const fade = ctx.createLinearGradient(x0, y0, x1, y1);
        fade.addColorStop(0, 'rgba(0,0,0,0)');
        fade.addColorStop(1, '#000');
        ctx.fillStyle = fade;
        ctx.fillRect(...box);
      }
    });
    this.sheets.set(level, { key, x: left, y: top, w, h, rest });
    takeSteps(rest, later);
    while (this.sheets.size > 2) {
      const [oldest, { key: gone }] = this.sheets.entries().next().value;
      stage.dropSheet(gone);
      this.sheets.delete(oldest);
    }
  }

  // Draws a car park with everything that stands on it, `x` and `y` away from its place. `lot` comes from `prepareLot`;
  // without one it is the car park being played. `brink` is how much shows of what reaches past its left edge.
  drawCarPark(scene, { lot = null, x = 0, y = 0, alpha = 1, brink = 1 } = {}) {
    const now = lot ?? this;
    const { level, motion, scale, originX, originY } = this;
    Object.assign(this, { level: now.level, motion: scene.motion ?? null, scale: now.scale, originX: now.originX + x, originY: now.originY + y });
    const sheet = this.sheets?.get(this.level);
    if (sheet) {
      const cut = brink < 1 ? Math.max(0, -sheet.x / sheet.w) : 0;
      if (cut && brink > 0) this.stage.drawSheet(sheet.key, sheet.x + x, sheet.y + y, sheet.w, sheet.h, alpha * brink, 0, cut);
      this.stage.drawSheet(sheet.key, sheet.x + x, sheet.y + y, sheet.w, sheet.h, alpha, cut, 1);
    }
    this.drawVehicles(scene);
    Object.assign(this, { level, motion, scale, originX, originY });
  }

  // A feeder comes down from above the screen and bends into the side of the ring. Everything is measured on the ground.
  buildRoad(side) {
    const { u } = this;
    const { cx, cy } = this.ring;
    // The points are given from the ring's middle, in design units on the ground, and run from the ring outwards.
    const anchors = [[112, 5], [150, -15], [183, -52], [206, -100], [219, -152], [227, -210], [229, -270], [229, -340], [229, -440]];
    const points = [];
    const at = (i) => anchors[Math.max(0, Math.min(anchors.length - 1, i))];
    for (let i = 0; i < anchors.length - 1; i++) {
      for (let k = 0; k < 10; k++) {
        const t = k / 10;
        const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const curve = (a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t * t * t);
        points.push({ gx: curve(0) * side, gy: curve(1) });
      }
    }
    let length = 0;
    points.forEach((p, i) => {
      const [before, after] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      if (i) length += Math.hypot(p.gx - before.gx, p.gy - before.gy);
      const size = Math.hypot(after.gx - before.gx, after.gy - before.gy);
      // Unit vector to the left of the way in.
      Object.assign(p, { length, nx: (after.gy - before.gy) / size, ny: -(after.gx - before.gx) / size });
    });
    const place = (p, shift = 0) => ({ x: cx + (p.gx + p.nx * shift) * u, y: cy + (p.gy + p.ny * shift) * GROUND * u });
    // The rails begin where they touch the ring's own rail.
    const rails = (shift) => points.filter((p) => Math.hypot(p.gx + p.nx * shift, p.gy + p.ny * shift) >= 141).map((p) => place(p, shift));
    // Positive shifts lie on the outer side of the bend for the right road and on the inner side for the left one.
    const out = side;
    return {
      side, points: points.map((p) => place(p)), track: points, length, place, width: 81 * u,
      outside: rails(41 * out), inside: rails(-41.5 * out),
    };
  }

  // Row 0 stands in the middle of the opening; higher rows have yet to reach it.
  ringSpot(row, lane) {
    const { cx, cy } = this.ring;
    const angle = Math.PI / 2 - (row / RING_ROWS) * Math.PI * 2;
    const r = (73 + 18.6 * lane) * this.u;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r * GROUND, heading: angle + Math.PI / 2 };
  }

  // How far a foot reaches on this lane when one round of steps takes the ring `rows` further: just so far that it doesn't slide.
  ringStride(lane, rows) {
    return (this.ringStep(lane) * rows * STAND) / 2 / PERSON / this.u;
  }

  // From one row to the next, on the ground.
  ringStep(lane) {
    return ((73 + 18.6 * lane) * this.u * Math.PI * 2) / RING_ROWS;
  }

  // Row 0 is the first one waiting outside the ring.
  roadSpot(side, row, lane) {
    const { track, length, place } = this.roads[side];
    const wanted = 52 + row * ROW_GAP;
    if (wanted > length) return null;
    const i = Math.max(1, track.findIndex((p) => p.length >= wanted));
    const [a, b] = [track[i - 1], track[i]];
    const t = (wanted - a.length) / (b.length - a.length);
    const p = { gx: mix(a.gx, b.gx, t), gy: mix(a.gy, b.gy, t), nx: mix(a.nx, b.nx, t), ny: mix(a.ny, b.ny, t) };
    return { ...place(p, (side === 'left' ? -1 : 1) * (lane - (LANES - 1) / 2) * LANE_GAP), heading: Math.atan2(a.gy - b.gy, a.gx - b.gx) };
  }

  entryRow(side) {
    return side === 'left' ? LEFT_ENTRY_ROW : ENTRY_ROW;
  }

  slotCenter(index, count) {
    const { slotLine } = this;
    // More than seven open slots share the same strip.
    const squeeze = Math.min(1, SLOT_COLUMNS / Math.max(SLOT_COLUMNS, count));
    const x = index === VIP_SLOT ? slotLine.first : slotLine.first + slotLine.pitch * (0.5 + (index + 0.5) * squeeze);
    return { x, y: slotLine.y, w: slotLine.w * squeeze, h: slotLine.h, pitch: slotLine.pitch * squeeze };
  }

  slotPose(index, count) {
    const { x, y, w } = this.slotCenter(index, count);
    return { x: x + this.u, y: y + 6 * this.u, z: 0, heading: SLOT_HEADING, scale: BAY_SCALE * this.u * Math.min(1, w / (40 * this.u)) };
  }

  approach(target, lane = this.lane) {
    return { x: target.x + Math.tan(SLOT_TILT) * (lane - target.y), y: lane };
  }

  sizeOf(type) {
    if (!this.level.old) return { length: 1, width: 1 };
    return { length: OLD_CAR_SIZES[type].length / CAR_TYPES[type].length, width: OLD_CAR_SIZES[type].width / CAR_TYPES[type].width };
  }

  // Where a vehicle of the car park is at this moment, in car park units.
  placeOf(id, beltTime) {
    const car = this.level.cars[id];
    const place = this.motion?.placeOf(id);
    if (place) return { ...car, ...place };
    if (car.carousel) {
      const angle = car.seat + this.tableTurn(beltTime);
      const { seat } = this.level.lot;
      return { ...car, x: Math.cos((angle * Math.PI) / 180) * seat, y: Math.sin((angle * Math.PI) / 180) * seat, angle };
    }
    return car.belt ? { ...car, x: this.beltPlace(car, beltTime).x } : car;
  }

  lotPose(car) {
    return { x: this.originX + car.x * this.scale, y: this.originY + car.y * this.scale * GROUND, z: 0, heading: (car.angle * Math.PI) / 180, scale: this.scale, street: car.street, way: car.way };
  }

  // The other way round: where in the car park a pose is.
  lotPlace({ x, y, heading, street, way }) {
    return { x: (x - this.originX) / this.scale, y: (y - this.originY) / this.scale / GROUND, angle: (heading * 180) / Math.PI, street, way };
  }

  beltShift(beltTime) {
    return ((beltTime / 1000) * BELT_SPEED * this.u) / this.scale;
  }

  tableTurn(beltTime) {
    return ((beltTime / TABLE_TIME) % 1) * 360;
  }

  // Where the belt has carried a bus to, in car park units, or null while it is inside a tunnel.
  beltPlace(car, beltTime) {
    const belt = beltOf(this.level, car);
    const loop = belt.slots * BELT.pitch;
    const x = ((((car.slot * BELT.pitch + this.beltShift(beltTime) * (belt.way ?? 1)) % loop) + loop) % loop) - loop / 2;
    return { x, inside: Math.abs(x) > belt.reach - CAR_TYPES.s.width * 0.4, hidden: Math.abs(x) > belt.reach + 9, depth: Math.max(0, Math.min(1, (Math.abs(x) - belt.reach + 0.5) / 7)) };
  }

  beltPose(car, beltTime) {
    const { x, hidden, inside, depth } = this.beltPlace(car, beltTime);
    return { ...this.lotPose({ x, y: car.y, angle: car.angle }), hidden, inside, depth, lotX: x };
  }

  carPose(id, beltTime) {
    const car = this.level.cars[id];
    if (car.belt) return this.beltPose(car, beltTime);
    const place = this.placeOf(id, beltTime);
    const pose = this.lotPose(place);
    if (car.layer !== undefined) {
      const { z = 2.2, near = 1, light = 1, hidden = false } = place;
      return { ...pose, z: z * this.scale, scale: this.scale * near, light, hidden };
    }
    return pose;
  }

  // Whether a spot belongs to a bay, with a bus on it or not.
  bayAt(game, x, y) {
    for (let i = VIP_SLOT; i < Math.max(game.slots.length, SLOT_COLUMNS); i++) {
      const slot = this.slotCenter(i, game.slots.length);
      if (Math.abs(x - slot.x) < slot.pitch / 2 && Math.abs(y - slot.y) < slot.h / 2 + 4) return true;
    }
    return false;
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
    if (start.street) return this.streetRoute(start, target);
    if (start.way?.points.length) {
      const points = start.way.points.map(([x, y]) => this.lotPose({ x, y, angle: start.way.angle }));
      return [{ x: start.x, y: start.y }, ...points.slice(0, -1).map(({ x, y }) => ({ x, y })), ...this.driveRoute(points.at(-1), slotIndex, slotCount)];
    }
    const edges = this.around;
    const dx = Math.cos(start.heading);
    const dy = Math.sin(start.heading) * GROUND;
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
    const straight = this.approach(target, target.y + 62 * this.u);
    if (!this.split) points.push({ x: straight.x, y: this.lane });
    points.push(straight, target);
    return points.map(({ x, y }) => ({ x, y }));
  }

  // Onto the street ahead, along it, and up the street in the middle to the road.
  streetRoute(start, target) {
    const { street } = start;
    const spot = (x, y) => ({ x: this.originX + x * this.scale, y: this.originY + y * this.scale * GROUND });
    const points = [start, street.along ? { x: spot(street.at, 0).x, y: start.y } : { x: start.x, y: spot(0, street.at).y }];
    const { x, y } = points[1];
    if (this.split) {
      const { right, top } = this.around;
      if (street.along) points.push({ x, y: top }, { x: right, y: top });
      else points.push({ x: right, y });
      points.push({ x: right, y: this.lane });
    } else {
      const middle = spot(this.level.lot.xs[0], 0).x;
      if (!street.along) points.push({ x: middle, y });
      points.push({ x: middle, y: this.lane });
    }
    const straight = this.approach(target, target.y + 62 * this.u);
    if (!this.split) points.push({ x: straight.x, y: this.lane });
    points.push(straight, target);
    return points.map((p) => ({ x: p.x, y: p.y }));
  }

  // Off the ring, through the opening, and up onto the bus.
  boardingRoute(start, slotIndex, slotCount) {
    const { cx, cy, outer, gate } = this.ring;
    const seat = this.slotPose(slotIndex, slotCount);
    const pull = Math.max(-1, Math.min(1, (seat.x - cx) / (150 * this.u)));
    const door = { x: seat.x - 1 * this.u, y: seat.y - 4 * this.u };
    const via = { x: mix(Math.max(cx - gate, Math.min(cx + gate, start.x)), cx + pull * gate * 0.9, 0.55), y: cy + outer * GROUND + 6 * this.u };
    return { start, via, end: door, lift: ROOF * seat.scale * 0.8 };
  }

  paint() {
    const { width, height, ratio, u, split, stage, ring, yardTop, yardBottom, theme } = this;
    if (!stage) return;
    // The square, the road and the yard are the same on every level, so they are painted once for a screen.
    const look = [width, height, ratio, u, split, theme].join();
    if (look === this.painted) {
      this.paintSheet(this);
      return;
    }
    this.painted = look;
    for (const { key } of this.sheets?.values() ?? []) stage.dropSheet(key);
    this.sheets = new Map();
    stage.resize(width, height, ratio);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    paintBackdrop(ctx, { width, height, u, ring, roads: Object.values(this.roads), yardTop, yardBottom, split, theme });
    stage.setBackdrop(canvas);
    this.paintSheet(this);
    this.onPaint?.();
    this.ready = true;
  }

  shadow(x, y, wide, long, heading, strength) {
    const disc = this.stage.picture('shadow', 64, 64, (ctx) => {
      const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 32);
      fill.addColorStop(0, 'rgba(16,16,44,1)');
      fill.addColorStop(0.45, 'rgba(16,16,44,.72)');
      fill.addColorStop(1, 'rgba(16,16,44,0)');
      ctx.fillStyle = fill;
      ctx.fillRect(-32, -32, 64, 64);
    }, 1);
    this.stage.drawPicture('ground', disc, x, y, { scaleX: long / 64, scaleY: wide / 64, turn: heading, alpha: strength, flat: true });
  }

  carShadow(type, pose, size) {
    const spec = CAR_TYPES[type];
    const long = (spec.length * size.length + 5) * 4;
    const wide = (spec.width * size.width + 5) * 4;
    const entry = this.stage.picture(`car-shadow|${type}|${size.length}`, long, wide, (ctx) => {
      ctx.fillStyle = 'rgba(24,24,62,.085)';
      for (let i = 0; i < 9; i++) {
        const cut = i * 1.9;
        ctx.beginPath();
        ctx.roundRect(-long / 2 + cut, -wide / 2 + cut, long - cut * 2, wide - cut * 2, Math.max(2, 18 - cut));
        ctx.fill();
      }
    }, 1);
    const k = pose.scale / 4;
    const fade = 1 / (1 + (pose.z ?? 0) / (14 * pose.scale));
    this.stage.drawPicture('ground', entry, pose.x + 0.35 * pose.scale, pose.y + 0.7 * pose.scale, { scaleX: k, turn: pose.heading, alpha: fade, flat: true });
  }

  drawCar(type, color, pose, { arrow = true, grow = 1, squash = 1, tilt = 0, light = 1, shadow = true } = {}) {
    const size = this.sizeOf(type);
    const paint = color === HIDDEN_COLOR ? [0.56, 0.6, 0.7] : rgbOf(PALETTE[color].bus);
    const k = pose.scale * grow;
    if (shadow) this.carShadow(type, pose, size);
    this.stage.drawShape(arrow ? `${type}Arrow` : type, pose.x, pose.y, pose.z ?? 0, pose.heading, k * size.length, k * size.width, k * squash, paint.map((c) => c * light), { tilt });
  }

  drawPerson(color, x, y, { z = 0, size = 1, tilt = 0, heading = Math.PI / 2, shadow = true, step = 0, stride = 0 } = {}) {
    const k = PERSON * this.u * size;
    const paint = color === HIDDEN_COLOR ? [0.6, 0.64, 0.74] : rgbOf(PALETTE[color].person);
    if (shadow) this.shadow(x, y + 3 * this.u, 27 * this.u * size, 27 * this.u * size, 0, 0.62);
    this.stage.drawShape('person', x, y + 2 * this.u * size, z, heading, k, k, k, paint, { tilt, step, stride });
  }

  drawCrowd(crowd) {
    const { u } = this;
    for (const p of crowd.people) {
      const spread = p.pop;
      if (spread <= 0) continue;
      this.drawPerson(p.color, p.x, p.y, { size: spread, heading: p.heading, step: p.step, stride: p.stride > 0.2 ? p.stride : 0, tilt: p.stride * 0.008 });
      if (p.color === HIDDEN_COLOR && p.lane !== undefined && p.row % 2 === 0 && (p.lane === 1)) {
        const mark = this.stage.picture('question', 26 * u, 26 * u, (ctx) => paintQuestion(ctx, 20 * u));
        this.stage.drawPicture('top', mark, p.x + 9 * u, p.y - 24 * u);
      }
    }
  }

  drawSlots(count) {
    const { stage, u } = this;
    const frame = (key, w, h, paint) => stage.picture(`${key}|${w.toFixed(1)}`, w + 8 * u, h + 8 * u, paint);
    for (let i = VIP_SLOT; i < Math.max(count, SLOT_COLUMNS); i++) {
      const { x, y, w, h } = this.slotCenter(i, count);
      const kind = i === VIP_SLOT ? 'vip' : i >= count ? 'spare' : 'open';
      const entry = frame(kind, w, h, (ctx) => (kind === 'vip' ? paintVip : paintPlus)(ctx, { w, h, u, spare: kind === 'spare', theme: this.theme }));
      stage.drawPicture('ground', entry, x, y, { turn: -SLOT_TILT });
    }
  }

  // With more than eight bays open they stand so close that the tags have to get a little smaller.
  drawTag(x, y, seats, color, count, bounce = 1) {
    const { u, stage } = this;
    const grow = bounce * Math.min(1, (1.22 * SLOT_COLUMNS) / Math.max(SLOT_COLUMNS, count));
    stage.drawPicture('top', stage.picture(`tag|${color}`, 50 * u, 32 * u, (ctx) => paintTag(ctx, PALETTE[color], u)), x, y, { scaleX: grow });
    // Digit by digit, so that a new number needs no new picture: all the edges first, then what lies on them.
    const digits = [...String(seats)];
    const wide = digits.map((digit) => this.digitWidth(digit));
    const all = wide.reduce((sum, w) => sum + w, 0);
    for (const edge of [true, false]) {
      let at = -all / 2;
      digits.forEach((digit, i) => {
        const entry = stage.picture(edge ? `edge|${color}|${digit}` : `digit|${digit}`, 20 * u, 30 * u, (ctx) => paintSeatDigit(ctx, digit, edge && PALETTE[color].dark, u));
        stage.drawPicture('top', entry, x + (at + wide[i] / 2) * grow, y, { scaleX: grow });
        at += wide[i];
      });
    }
  }

  digitWidth(digit) {
    this.digitWidths ??= new Map();
    if (!this.digitWidths.has(digit)) this.digitWidths.set(digit, seatDigitWidth(document.createElement('canvas').getContext('2d'), digit));
    return this.digitWidths.get(digit) * this.u;
  }

  drawBadge(pose, car, kind) {
    const r = Math.max(8, this.scale * 2.1);
    const back = CAR_TYPES[car.type].length * this.scale * 0.33;
    const entry = this.stage.picture(`badge|${kind}|${car.pair}|${r.toFixed(1)}`, r * 2 + 6, r * 2 + 6, (ctx) => paintBadge(ctx, kind, car.pair, r));
    this.stage.drawPicture('top', entry, pose.x - Math.cos(pose.heading) * back, pose.y - Math.sin(pose.heading) * back * GROUND - ROOF * RISE * this.scale);
  }

  drawChain(a, b) {
    const { scale, stage } = this;
    const z = 6.6 * scale;
    const heading = groundHeading(b.x - a.x, b.y - a.y);
    const length = Math.hypot(b.x - a.x, (b.y - a.y) / GROUND);
    const links = Math.max(3, Math.round(length / (scale * 2.9)));
    for (let i = 0; i < links; i++) {
      const t = (i + 0.5) / links;
      const sag = Math.sin(t * Math.PI) * 0.5 * scale;
      stage.drawShape('link', mix(a.x, b.x, t), mix(a.y, b.y, t), z - sag, heading, scale * 1.12, scale * (i % 2 ? 0.42 : 1.05), scale * (i % 2 ? 2.4 : 1.1), [1, 0.76, 0.16]);
    }
  }

  drawBelt(belt) {
    const { scale, stage } = this;
    const { x, y } = this.lotPose({ x: 0, y: belt.y, angle: 0 });
    const long = belt.reach * 2 + 26;
    const strip = stage.picture(`belt|${belt.reach}|${scale.toFixed(2)}`, long * scale, BELT.height * scale * GROUND, (ctx) => {
      const [w, h] = [long * scale, BELT.height * scale * GROUND];
      const fill = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
      [['#a2a5a9', 0], ['#a2a5a9', 0.05], ['#7f8286', 0.06], ['#898c90', 0.5], ['#85888c', 0.93], ['#a6a9ad', 0.94], ['#94979c', 1]].forEach(([color, at]) => fill.addColorStop(at, color));
      ctx.fillStyle = fill;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      // It gets dark inside the tunnels.
      const night = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      const mouth = 12 / long;
      [[0, 0.8], [mouth * 0.75, 0.62], [mouth * 1.25, 0], [1 - mouth * 1.25, 0], [1 - mouth * 0.75, 0.62], [1, 0.8]].forEach(([at, dark]) => night.addColorStop(at, `rgba(22,22,58,${dark})`));
      ctx.fillStyle = night;
      ctx.fillRect(-w / 2, -h / 2, w, h);
    });
    stage.drawPicture('ground', strip, x, y);
    const stretch = (belt.outer - belt.reach) / BELT.tunnel;
    for (const side of [-1, 1]) {
      const mouth = x + side * belt.reach * scale;
      this.shadow(mouth + side * 13 * scale, y + 2 * scale, 38 * scale, 33 * scale, 0, 0.5);
      stage.drawShape('tunnel', mouth, y, 0, side < 0 ? TUNNEL_TURN : Math.PI - TUNNEL_TURN, scale * stretch, scale, scale, [1, 1, 1]);
    }
  }

  // The belts and platforms of a car park and the vehicles that have not left it yet.
  drawVehicles(scene) {
    const { stage } = this;
    const { game, time } = scene;
    const { level } = game;
    const look = (id) => (game.revealed[id] ? game.colors[id] : HIDDEN_COLOR);
    for (const belt of level.lot?.belts ?? (level.belt ? [level.belt] : [])) this.drawBelt(belt);
    if (level.lot) drawLot(this, { turn: level.lot.kind === 'carousel' ? this.tableTurn(scene.beltTime) : 0, sunk: this.motion?.sunk ?? 0, coming: this.motion?.nextLoad().map((id) => PALETTE[game.colors[id]].bus) ?? [] });

    level.garages.forEach((garage, i) => {
      const pose = this.lotPose(garage);
      this.shadow(pose.x, pose.y + this.scale, 17 * this.scale, 17 * this.scale, 0, 0.55);
      stage.drawShape('garage', pose.x, pose.y, 0, pose.heading, this.scale, this.scale, this.scale, [1, 1, 1]);
      const r = 2.7 * this.scale;
      const left = game.garageRemaining(i);
      const entry = stage.picture(`left|${left}|${r.toFixed(1)}`, r * 2 + 6, r * 2 + 6, (ctx) => paintCount(ctx, left, r, '#27304a'));
      stage.drawPicture('top', entry, pose.x, pose.y - 7 * RISE * this.scale);
    });

    const poses = new Map();
    level.cars.forEach((car, id) => {
      if (game.status[id] !== STATUS.LOT) return;
      const pose = this.carPose(id, scene.beltTime);
      if (pose.hidden) return;
      scene.entering?.(id, pose);
      poses.set(id, pose);
      const nudge = scene.nudges.get(id) ?? 0;
      pose.x += Math.cos(pose.heading) * nudge;
      pose.y += Math.sin(pose.heading) * nudge * GROUND;
      // A bus that gets bumped rocks away and back with a shrinking wobble.
      for (const shove of scene.shoves) {
        if (shove.id !== id || shove.t < shove.delay) continue;
        const t = shove.t - shove.delay;
        const push = Math.max(3, this.scale * 1.5) * Math.exp(-t / 75) * Math.sin(t * 0.05);
        pose.x += shove.dx * push;
        pose.y += shove.dy * push * GROUND;
      }
      const waiting = scene.beltCalls?.includes(id) ?? false;
      const called = scene.picking || waiting || id === scene.hintCar;
      const lift = called ? (0.5 + 0.5 * Math.sin(time / 170 + (scene.picking ? id : 0))) : 0;
      pose.z = (pose.z ?? 0) + lift * 2 * this.scale;
      const pop = scene.pops?.get(id);
      this.drawCar(car.type, look(id), pose, { arrow: !pose.inside, light: (pose.light ?? 1) * (1 + lift * 0.16) * (1 - 0.6 * (pose.depth ?? 0)), shadow: !pose.inside, grow: pop === undefined ? 1 : 1 + 0.16 * Math.sin(Math.min(1, pop / 260) * Math.PI) });
      if (waiting && !pose.inside) {
        const r = 2.5 * this.scale;
        stage.drawPicture('top', stage.picture(`noted|${r.toFixed(1)}`, r * 2 + 6, r * 2 + 6, (ctx) => paintNoted(ctx, r)), pose.x + (Math.cos(pose.heading) * CAR_TYPES[car.type].length * 0.4 - Math.sin(pose.heading) * 2.6) * this.scale, pose.y - pose.z * RISE + (Math.sin(pose.heading) * CAR_TYPES[car.type].length * 0.4 + Math.cos(pose.heading) * 2.6) * this.scale * GROUND - ROOF * RISE * this.scale);
      }
      if (!game.revealed[id]) {
        const s = 5 * this.scale;
        const mark = stage.picture(`lot-question|${s.toFixed(1)}`, s * 1.4, s * 1.4, (ctx) => paintQuestion(ctx, s));
        const back = CAR_TYPES[car.type].length * this.scale * 0.3;
        stage.drawPicture('top', mark, pose.x - Math.cos(pose.heading) * back, pose.y - Math.sin(pose.heading) * back * GROUND - ROOF * RISE * this.scale);
      }
      const frozen = game.iceLeft(id);
      if (frozen) {
        const spec = CAR_TYPES[car.type];
        stage.drawShape('ice', pose.x, pose.y, pose.z, pose.heading, (spec.length + 0.9) * this.scale, (spec.width + 0.7) * this.scale, 6 * this.scale, [0.62, 0.86, 1], { alpha: 0.55 });
        const r = Math.max(8.5, this.scale * 2.4);
        const entry = stage.picture(`ice|${frozen}|${r.toFixed(1)}`, r * 2 + 6, r * 2 + 6, (ctx) => paintCount(ctx, frozen, r, '#1f7fd1'));
        stage.drawPicture('top', entry, pose.x, pose.y - 6 * RISE * this.scale);
      }
      if (game.isLocked(id)) this.drawBadge(pose, car, 'lock');
      else if (car.keyFor !== undefined && game.status[car.keyFor] <= STATUS.LOT) this.drawBadge(pose, car, 'key');
    });
    for (const [id, pose] of poses) {
      const partner = game.partnerOf(id);
      if (partner > id && poses.has(partner)) this.drawChain(pose, poses.get(partner));
    }
  }

  drawScene(scene) {
    this.drawStation(scene);
    this.stage.render(LIGHT[this.theme] ?? LIGHT.light);
  }

  // One whole stop: the ring with its people, the bays and the car park, `x` away from its place. `lot` as for `drawCarPark`.
  drawStation(scene, { lot = null, x = 0, brink = 1 } = {}) {
    const { stage, u } = this;
    stage.offset = x;
    const { game } = scene;
    const { level } = game;
    const count = game.slots.length;
    const look = (id) => (game.revealed[id] ? game.colors[id] : HIDDEN_COLOR);

    this.drawSlots(count);
    this.drawCrowd(scene.crowd);
    this.drawCarPark(scene, { lot, brink });

    const bounceOf = (id) => scene.settles.get(id) ?? null;
    const parkedAt = (id, slot) => {
      const pose = this.slotPose(slot, count);
      const bounce = bounceOf(id);
      const grow = bounce ? 1 + bounce.amp * Math.exp(-bounce.age / 95) : 1;
      return { pose, grow };
    };
    const tagY = this.slotLine.y + 53 * u;
    [[game.vip, VIP_SLOT], ...game.slots.map((id, i) => [id, i])].forEach(([id, slot]) => {
      if (id < 0 || game.status[id] !== STATUS.PARKED) return;
      const { pose, grow } = parkedAt(id, slot);
      this.drawCar(level.cars[id].type, look(id), pose, { arrow: false, grow });
      this.drawTag(pose.x + 7 * u, tagY, game.seatsLeft(id) + (scene.boarding.get(id) ?? 0), game.colors[id], count, 1 + (grow - 1) * 1.6);
    });
    for (const { id, slot, pose, squash = 1, grow = 1 } of scene.leaving) {
      const seats = scene.boarding.get(id) ?? 0;
      const bounce = seats ? parkedAt(id, slot).grow : grow;
      this.drawCar(level.cars[id].type, look(id), pose, { arrow: false, grow: bounce, squash });
      if (seats) this.drawTag(pose.x + 7 * u, tagY, seats, game.colors[id], count, 1 + (bounce - 1) * 1.6);
    }
    for (const mover of scene.movers) this.drawCar(level.cars[mover.id].type, look(mover.id), mover.pose, { arrow: mover.arrow !== false, tilt: mover.tilt ?? 0 });

    for (const w of scene.walkers) this.drawPerson(w.color, w.x, w.y, { z: w.z, size: w.size, heading: w.heading, tilt: w.t > 0 ? 0.12 : 0, shadow: w.z < 4 * u, step: w.step, stride: w.stride });

    for (const p of scene.puffs) {
      const size = p.r * (p.age < 50 ? 0.55 + (0.45 * p.age) / 50 : 1 - ((p.age - 50) / (p.life - 50)) ** 1.4);
      if (size > 0.2) stage.drawShape('cloud', p.x, p.y, p.z, p.turn, size, size, size, p.shade ? [0.86, 0.87, 0.9] : [1.06, 1.06, 1.08]);
    }
    for (const c of scene.confetti) {
      const entry = stage.picture(`flake|${c.color}`, 9, 5, (ctx) => {
        ctx.fillStyle = PALETTE[c.color].person;
        ctx.beginPath();
        ctx.roundRect(-4, -1.8, 8, 3.6, 1.4);
        ctx.fill();
      }, 3);
      const fade = Math.min(1, c.life / 260);
      stage.drawPicture('top', entry, c.x, c.y, { scaleX: c.size * fade, scaleY: c.size * fade * (0.25 + 0.75 * Math.abs(Math.cos(c.spin * 1.7))), turn: c.spin });
    }
    for (const r of scene.ripples) {
      const entry = stage.picture('ripple', 40, 40, (ctx) => {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.stroke();
      }, 3);
      // A dot that opens into a ring, twice, the second one wider and fading.
      const again = r.age > 200;
      const t = again ? (r.age - 200) / (r.life - 200) : r.age / 200;
      stage.drawPicture('top', entry, r.x, r.y, { scaleX: (0.1 + (again ? 0.68 : 0.5) * Math.sqrt(t)) * u, alpha: again ? 1 - t * t : 1 });
    }
    if (scene.hold) {
      // The finger that hurries the ring wears a soft circle, wide enough to show around it, which breathes.
      const { x, y, age } = scene.hold;
      const glow = stage.picture('hold', 132, 132, (ctx) => {
        const fill = ctx.createRadialGradient(0, 0, 18, 0, 0, 52);
        [[0, 0], [0.75, 0.16], [1, 0.34]].forEach(([at, alpha]) => fill.addColorStop(at, `rgba(255,255,255,${alpha})`));
        ctx.beginPath();
        ctx.arc(0, 0, 52, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
        for (const [wide, alpha] of [[11, 0.16], [6.5, 0.3], [3.2, 0.9]]) {
          ctx.lineWidth = wide;
          ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
          ctx.stroke();
        }
      });
      const come = Math.min(1, Math.max(0, (age - 90) / 160));
      const breath = Math.sin(age / 130);
      stage.drawPicture('top', glow, x, y, { scaleX: (0.55 + 0.45 * come + 0.05 * breath) * u, alpha: (0.72 + 0.13 * breath) * come });
    }
    stage.offset = 0;
  }

  // Whether a spot belongs to one of the tunnels at the ends of a belt. A bus that is on its way in there is out of reach.
  tunnelAt(x, y) {
    const { level, scale } = this;
    const at = (x - this.originX) / scale;
    const down = (y - this.originY) / scale / GROUND;
    return (level.lot?.belts ?? (level.belt ? [level.belt] : [])).some((belt) => Math.abs(at) > belt.reach - 4 && Math.abs(at) < belt.outer + 2 && Math.abs(down + 3 - belt.y) < BELT.height / 2 + 5);
  }

  carAt(game, x, y, beltTime = 0) {
    let best = -1;
    let bestDistance = 12;
    const lift = ROOF * RISE * this.scale * 0.6;
    game.level.cars.forEach((car, id) => {
      if (game.status[id] !== STATUS.LOT) return;
      const pose = this.carPose(id, beltTime);
      if (pose.hidden || pose.depth > 0.35) return;
      const dx = x - pose.x;
      const dy = (y - pose.y + lift) / GROUND;
      const size = this.sizeOf(car.type);
      const along = Math.abs(dx * Math.cos(pose.heading) + dy * Math.sin(pose.heading));
      const across = Math.abs(-dx * Math.sin(pose.heading) + dy * Math.cos(pose.heading));
      const outside = Math.hypot(
        Math.max(0, along - (CAR_TYPES[car.type].length * size.length * this.scale) / 2),
        Math.max(0, across - (CAR_TYPES[car.type].width * size.width * this.scale) / 2),
      );
      if (outside < bestDistance) {
        bestDistance = outside;
        best = id;
      }
    });
    return best;
  }
}
