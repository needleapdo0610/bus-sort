// The kinds of car park. Each one says where vehicles may stand, what they can't drive across and what moves.
// Everything is in car park units (a vehicle is 6.6 wide); y grows downwards, towards the player.
import { CAR_TYPES, box, carBox, exitCorridor } from './geometry.js';

const CAR_WIDTH = CAR_TYPES.s.width;
const round = (v) => Math.round(v * 100) / 100;
const TAU = Math.PI * 2;
// The ground is seen at an angle, so an outline is stretched a little to look right on the screen.
const STRETCH = 1.16;

const curve = (count, at) => Array.from({ length: count }, (_, i) => at(i / count));
// The outline of several circles laid over each other, seen from (0, y): the farthest edge in every direction.
const blob = (circles, y = 0, count = 96) => curve(count, (t) => {
  const [dx, dy] = [Math.sin(t * TAU), -Math.cos(t * TAU)];
  let far = 0;
  for (const [cx, cy, r] of circles) {
    const along = cx * dx + (cy - y) * dy;
    const off = r * r - (cx * cx + (cy - y) ** 2 - along * along);
    if (off > 0) far = Math.max(far, along + Math.sqrt(off));
  }
  return [dx * far, y + dy * far];
});
const mirrored = (half) => [...half, ...half.filter(([x]) => x).map(([x, y]) => [-x, y]).reverse()];
const circle = (r, x = 0, y = 0, count = 40) => curve(count, (t) => [x + Math.cos(t * TAU) * r, y + Math.sin(t * TAU) * r]);

// Outlines are closed lines round (0, 0), about one unit from it. A second line is a hole.
export const OUTLINES = {
  heart: [curve(72, (t) => {
    const a = t * TAU;
    return [1.12 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 2.4, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 15 + 0.12];
  })],
  garden: [circle(1.12)],
  diamond: [[[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]]],
  cross: [[[-0.45, -1.2], [0.45, -1.2], [0.45, -0.45], [1.2, -0.45], [1.2, 0.45], [0.45, 0.45], [0.45, 1.2], [-0.45, 1.2], [-0.45, 0.45], [-1.2, 0.45], [-1.2, -0.45], [-0.45, -0.45]]],
  cat: [[[-1.0, -1.22], [-0.5, -0.86], [0.5, -0.86], [1.0, -1.22], [1.14, -0.3], [1.1, 0.3], [0.78, 0.76], [0.3, 0.95], [-0.3, 0.95], [-0.78, 0.76], [-1.1, 0.3], [-1.16, -0.3]]],
  star: [curve(90, (t) => { const r = 0.98 + 0.27 * Math.cos(t * TAU * 5 + Math.PI); return [Math.sin(t * TAU) * r, Math.cos(t * TAU) * r]; })],
  clover: [blob([[-0.56, -0.5, 0.66], [0.56, -0.5, 0.66], [-0.56, 0.5, 0.66], [0.56, 0.5, 0.66]])],
  bear: [blob([[0, 0.12, 1.02], [-0.8, -0.8, 0.42], [0.8, -0.8, 0.42]])],
  fish: [[[-1.3, 0], [-1.02, -0.42], [-0.6, -0.72], [-0.1, -0.84], [0.35, -0.68], [0.68, -0.32], [1.3, -0.82], [1.3, 0.82], [0.68, 0.32], [0.35, 0.68], [-0.1, 0.84], [-0.6, 0.72], [-1.02, 0.42]]],
  house: [mirrored([[0, -1.25], [1.25, -0.3], [0.95, -0.3], [0.95, 1.05]])],
  crown: [mirrored([[0, -1.05], [0.42, -0.25], [1.2, -0.95], [1.05, 0.85]])],
  mushroom: [mirrored([[0, -1.15], [0.5, -1.05], [0.95, -0.72], [1.22, -0.2], [1.2, 0.12], [0.52, 0.14], [0.58, 1.05]])],
  butterfly: [mirrored([[0.16, -0.62], [0.4, -0.95], [0.85, -1.12], [1.24, -0.86], [1.2, -0.3], [0.78, 0.02], [1.02, 0.4], [0.92, 0.86], [0.46, 0.98], [0.16, 0.62]])],
  tree: [[[0, -1.4], [0.72, -0.62], [0.46, -0.62], [0.98, 0.12], [0.64, 0.12], [1.22, 0.9], [0.3, 0.9], [0.3, 1.3], [-0.3, 1.3], [-0.3, 0.9], [-1.22, 0.9], [-0.64, 0.12], [-0.98, 0.12], [-0.46, -0.62], [-0.72, -0.62]]],
};

const areaOf = (line) => Math.abs(line.reduce((sum, [x, y], i) => { const [a, b] = line[(i + 1) % line.length]; return sum + x * b - a * y; }, 0) / 2);

function inside(lines, x, y) {
  let within = false;
  for (const line of lines) {
    for (let i = 0, j = line.length - 1; i < line.length; j = i++) {
      const [ax, ay] = line[i];
      const [bx, by] = line[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
    }
  }
  return within;
}

// Whether a vehicle's footprint keeps inside the outline, give or take a corner.
const fitsInto = (lines, slack) => (left, top, right, bottom) => {
  const [l, t, r, b] = [left + slack, top + slack, right - slack, bottom - slack];
  for (let i = 0; i <= 2; i++) for (let k = 0; k <= 2; k++) if (!inside(lines, l + ((r - l) * i) / 2, t + ((b - t) * k) / 2)) return false;
  return true;
};

// A ring of vehicles round a flower bed with a road round it. Whoever faces the bed drives in, goes round it the way traffic
// goes round a roundabout, and leaves by the first of four ways out that is free.
const ROAD = { bed: 7.4, middle: 11.5, edge: 17.2 };
const WAYS = [0, 90, 180, 270];

// How far a vehicle has to go to be on the road round the bed, or null when it would not get onto it in a good curve.
export function roadAhead({ x, y, angle, type }) {
  const [dx, dy] = [Math.round(Math.cos((angle * Math.PI) / 180)), Math.round(Math.sin((angle * Math.PI) / 180))];
  const off = y * dx - x * dy;
  if (off < -0.5 * ROAD.middle || off > ROAD.middle) return null;
  const left = -(x * dx + y * dy) - Math.sqrt(ROAD.middle ** 2 - off ** 2);
  return left > 0 ? Math.max(0.1, left - CAR_TYPES[type].length / 2 + 3) : null;
}

// Where the four ways out leave the road, and where they lead.
export const waysOut = () => WAYS.map((angle) => { const a = (angle * Math.PI) / 180; return { x: -Math.sin(a) * ROAD.middle, y: Math.cos(a) * ROAD.middle, angle, type: 's' }; });

function planGarden(rng, spec, sizeFor) {
  const size = Math.sqrt((sizeFor(spec.cars) * 1.26 + Math.PI * ROAD.edge ** 2) / Math.PI / STRETCH);
  const lines = [circle(size, 0, 0, 56).map(([x, y]) => [round(x), round(y * STRETCH)]), circle(ROAD.edge).map(([x, y]) => [round(x), round(y)])];
  const tall = size * STRETCH;
  // Some stand right at the road from the start, looking at the bed: one or two on every side.
  const first = [];
  for (const angle of WAYS) {
    const [dx, dy] = [Math.round(Math.cos((angle * Math.PI) / 180)), Math.round(Math.sin((angle * Math.PI) / 180))];
    const from = rng.next() * 5 - 5;
    for (let i = 0; i < (rng.chance(spec.cars / 60) ? 2 : 1); i++) {
      const type = rng.pick(['s', 's', 'm']);
      const off = from + i * 7.6;
      const back = Math.sqrt((ROAD.edge - 1.4) ** 2 - (Math.abs(off) + CAR_WIDTH / 2) ** 2) + CAR_TYPES[type].length / 2;
      first.push({ x: -dx * back - dy * off, y: -dy * back + dx * off, angle, type });
    }
  }
  return {
    lot: { kind: 'outline', name: 'garden', lines, round: { bed: ROAD.bed, middle: ROAD.middle, edge: ROAD.edge } },
    roadAhead, exits: waysOut().map((way) => exitCorridor(way)),
    walls: [15, 30, 45, 60, 75].map((a) => box(0, 0, 0, 2 * (ROAD.edge - 2) * Math.cos((a * Math.PI) / 180), 2 * (ROAD.edge - 2) * Math.sin((a * Math.PI) / 180))),
    areas: [{ left: -size, right: size, top: -tall, bottom: tall, share: 1, home: 0, fill: true, first, fits: fitsInto(lines, 2.3) }],
  };
}

// The way of a bus that drives round the bed, and where it is heading at the end. `open` holds the ways out that are free.
export function wayRound({ x, y, angle }, open) {
  const r = ROAD.middle;
  const [dx, dy] = [Math.round(Math.cos((angle * Math.PI) / 180)), Math.round(Math.sin((angle * Math.PI) / 180))];
  const off = y * dx - x * dy;
  const deep = Math.sqrt(Math.max(0, r * r - off * off));
  const start = Math.atan2(dx * off - dy * deep, -dy * off - dx * deep);
  // Round to the left, as seen from above, until one of the free ways out leads straight on.
  const turns = open.map((i) => ({ angle: WAYS[i], by: (start - ((WAYS[i] + 90) * Math.PI) / 180 + TAU * 3) % TAU })).sort((a, b) => a.by - b.by);
  const { angle: out, by } = turns[0];
  const steps = Math.max(1, Math.ceil(by / 0.3));
  return { angle: out, points: Array.from({ length: steps + 1 }, (_, i) => { const a = start - (by * i) / steps; return [Math.cos(a) * r, Math.sin(a) * r]; }) };
}

export function planOutline(rng, spec, sizeFor, name) {
  if (name === 'garden') return planGarden(rng, spec, sizeFor);
  const outline = OUTLINES[name];
  const size = Math.sqrt((sizeFor(spec.cars) * 1.16) / areaOf(outline[0]) / STRETCH);
  const lines = outline.map((line) => line.map(([x, y]) => [round(x * size), round(y * size * STRETCH)]));
  const xs = lines[0].map(([x]) => x);
  const ys = lines[0].map(([, y]) => y);
  return {
    lot: { kind: 'outline', name, lines },
    areas: [{ left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), share: 1, home: 0, fill: true, fits: fitsInto(lines, 2.3) }],
  };
}

// Islands with streets between them. Reaching a street is as good as being out.
const STREET = 12;
export function planStreets(rng, spec, sizeFor) {
  const rows = spec.cars >= 34 && rng.chance(0.5) ? 3 : 2;
  const total = sizeFor(spec.cars) * 1.42;
  const width = Math.min(52, Math.max(23, Math.sqrt((total / rows / 2) * (rows > 2 ? 1.5 : 0.9))));
  const height = total / rows / 2 / width;
  const areas = [];
  const ys = [];
  const span = height * rows + STREET * (rows - 1);
  for (let row = 0; row < rows; row++) {
    const top = -span / 2 + row * (height + STREET);
    if (row) ys.push(round(top - STREET / 2));
    for (const side of [-1, 1]) {
      const [left, right] = side < 0 ? [-STREET / 2 - width, -STREET / 2] : [STREET / 2, STREET / 2 + width];
      areas.push({ left: round(left), right: round(right), top: round(top), bottom: round(top + height), share: 1 / rows / 2, home: 0, fill: true });
    }
  }
  const pads = areas.map(({ left, right, top, bottom }) => [left, top, right, bottom]);
  const lot = { kind: 'streets', pads, xs: [0], ys, street: STREET };
  // How far a vehicle has to drive ahead until its nose is on a street, and which street that is.
  const streetAhead = ({ x, y, angle, type }) => {
    const nose = CAR_TYPES[type].length / 2;
    const along = angle % 180 === 0;
    const way = angle === 0 || angle === 90 ? 1 : -1;
    const [from, streets] = along ? [x, lot.xs] : [y, lot.ys];
    const next = streets.filter((at) => (at - from) * way > 0).sort((a, b) => (a - b) * way)[0];
    return next === undefined ? null : { at: next, along, distance: Math.max(0.5, (next - from) * way - nose + 1) };
  };
  return { lot, areas, streetAhead };
}

// Rows of buses that all face the road. The first one of a lane can leave and the others roll up.
export function planLanes(rng, spec) {
  const lanes = spec.cars < 24 ? 5 : spec.cars < 34 ? 6 : 7;
  const pitch = 10.6;
  const queues = Array.from({ length: lanes }, () => []);
  return { lot: { kind: 'lanes', xs: queues.map((_, i) => round((i - (lanes - 1) / 2) * pitch)), pitch, gap: 3.2 }, areas: [], lanes: queues };
}

// What is carried round needs a little room to spare, because it passes a gap without stopping.
const wider = (corridor, by) => ({ ...corridor, hw: corridor.hw + by / 2 });

// A round table that never stops turning. The buses on it look outwards.
export function planCarousel(rng, spec, sizeFor) {
  const seats = spec.cars < 26 ? 8 : 10;
  const inner = (seats * 8.3) / TAU;
  const radius = round(inner + CAR_TYPES.m.length + 1.6);
  const rest = spec.cars - seats;
  const taken = Math.PI * (radius + 2) ** 2;
  const size = Math.sqrt((sizeFor(rest) * 1.42 + taken) / (4 * 1.12));
  const width = Math.min(58, Math.max(radius + 16, size));
  const height = Math.max(radius + 17, (sizeFor(rest) * 1.42 + taken) / 4 / width);
  const outside = (left, top, right, bottom) => Math.hypot(Math.max(left, -right, 0), Math.max(top, -bottom, 0)) > radius + 1.6;
  const riders = curve(seats, (t) => ({ carousel: true, seat: round(t * 360) }));
  const at = (degrees, type = 'm') => { const a = (degrees * Math.PI) / 180; const r = inner + CAR_TYPES.m.length / 2 + 0.4; return { x: Math.cos(a) * r, y: Math.sin(a) * r, angle: degrees, type }; };
  const walls = curve(8, (t) => box(0, 0, t * 180, radius * 2, radius * 2 * Math.tan(Math.PI / 16)));
  return {
    lot: { kind: 'carousel', radius, seat: round(inner + CAR_TYPES.m.length / 2 + 0.4), seats },
    areas: [{ left: -width, right: width, top: -height, bottom: height, share: 1, home: 0, fill: true, fits: outside }],
    walls, riders: riders.map((r) => ({ ...r, ...at(r.seat) })), columns: curve(120, (t) => wider(exitCorridor(at(t * 360)), 1)),
  };
}

// A platform in the middle. Once it is empty it goes down and comes up again with the next load.
export function planLift(rng, spec, sizeFor) {
  const layers = spec.cars < 30 ? 2 : 3;
  const each = Math.min(8, Math.round((spec.cars * 0.5) / layers));
  // The first load is a small one: the first trip down should come soon.
  const loads = Array.from({ length: layers }, (_, layer) => (layer ? each : Math.max(3, Math.min(4, each - 1))));
  const w = 20;
  const h = 15.8;
  const rest = spec.cars - loads.reduce((sum, load) => sum + load, 0);
  const taken = (w * 2 + 6) * (h * 2 + 6);
  const width = 42;
  const height = Math.max(h + 20, (sizeFor(rest) * 1.62 + taken) / 4 / width);
  // Two openings lead away from the platform, one up and one to a side, so that it is in play from the start.
  const gateX = (rng.next() * 2 - 1) * (w - 7);
  const gateY = (rng.next() * 2 - 1) * (h - 7);
  const side = rng.chance(0.5) ? 1 : -1;
  const blocksGate = (left, top, right, bottom) => (bottom < 0 && left < gateX + 4.4 && right > gateX - 4.4) || ((side > 0 ? left > w : right < -w) && top < gateY + 4.6 && bottom > gateY - 4.6);
  const outside = (left, top, right, bottom) => !blocksGate(left, top, right, bottom) && (left > w + 3 || right < -w - 3 || top > h + 7 || bottom < -h - 3.6);
  return {
    lot: { kind: 'lift', w, h, layers }, loads,
    deck: { left: -w + 0.8, right: w - 0.8, top: -h + 0.8, bottom: h - 0.8, share: 1, home: -h + 0.8, anchor: -1, fill: true },
    areas: [{ left: -width, right: width, top: -height, bottom: height, share: 1, home: 0, fill: true, fits: outside }],
    walls: [box(0, 0, 0, w * 2 + 2, h * 2 + 2)],
  };
}

// Two belts back to back, running opposite ways: one sends its buses up, the other down.
export function planBelts(rng, spec, sizeFor, _, { pitch, tunnel, hidden, height }) {
  const rest = spec.cars * 0.7;
  const outer = Math.min(62, Math.max(44, 36 + spec.cars * 0.36));
  const reach = round(outer - tunnel);
  const slots = Math.ceil((reach * 2 + hidden * 2) / pitch);
  const y = height / 2 + 0.6;
  const width = Math.max(outer * 0.92, 40);
  const tall = (share) => Math.max(20, (sizeFor(rest * share) * 1.5) / width / 2);
  const near = height + 5;
  const belts = [-1, 1].map((side) => ({ y: side * y, reach, outer: round(outer), slots, way: -side }));
  const riders = [-1, 1].flatMap((side, line) => rng.shuffle(Array.from({ length: slots }, (_a, i) => i)).slice(0, slots - 1).map((slot) => ({
    belt: true, line, slot, x: round((slot - (slots - 1) / 2) * pitch), y: side * y, angle: side < 0 ? 270 : 90 })));
  const edge = reach - CAR_WIDTH / 2;
  const columns = [-1, 1].map((side) => {
    const list = [];
    for (let x = -edge; x <= edge + 0.01; x += 0.5) list.push(wider(exitCorridor({ x, y: side * y, angle: side < 0 ? 270 : 90, type: 'm' }), 0.4));
    return list;
  });
  const clear = (left, _t, right, bottomOrTop) => Math.max(right, -left) < reach - 6 || bottomOrTop > 9;
  return {
    lot: { kind: 'belts', belts }, riders, columns, walls: [box(0, 0, 0, outer * 2, height * 2 + 2)],
    areas: [
      { left: -width, right: width, top: -near - tall(0.48), bottom: -near, share: 0.48, home: -near, fill: true, anchor: 1, fits: (l, t, r, b) => clear(l, t, r, -near - b) },
      { left: -width, right: width, top: near, bottom: near + tall(0.52), share: 0.52, home: near, fill: true, anchor: -1, fits: (l, t, r) => clear(l, t, r, t - near + 7) },
    ],
  };
}

// One long line of buses round the block. The first can always leave, the others roll on and the end of the line opens up.
export function planTrain(rng, spec, sizeFor) {
  const side = rng.chance(0.5) ? 1 : -1;
  const count = Math.round(spec.cars * 0.34);
  const rest = spec.cars - count;
  const width = Math.min(42, Math.max(24, Math.sqrt((sizeFor(rest) * 1.3) / 4 / 1.15)));
  const height = (sizeFor(rest) * 1.3) / 4 / width;
  const [x, y] = [width + 9, height + 10];
  const corner = 16;
  // From the head of the line backwards.
  const lane = roundedLine([[x * side, -y + 2], [x * side, y], [-x * side, y], [-x * side, -y + 2]], corner);
  return {
    lot: { kind: 'train', lane: lane.map(({ x: a, y: b }) => [round(a), round(b)]), gap: 3 }, count,
    // The line has to fit on its lane, down to the last bus.
    room: 4 * y - 4 + 2 * x - 2 * (2 - Math.PI / 2) * corner - 1,
    areas: [{ left: -width, right: width, top: -height, bottom: height, share: 1, home: 0, fill: true }],
  };
}

export function roundedLine(corners, radius) {
  const points = [];
  corners.forEach(([x, y], i) => {
    const before = corners[i - 1];
    const after = corners[i + 1];
    if (!before || !after) return points.push({ x, y });
    const unit = ([a, b]) => { const d = Math.hypot(a - x, b - y); return [(a - x) / d, (b - y) / d]; };
    const [p, q] = [unit(before), unit(after)];
    const middle = [x + (p[0] + q[0]) * radius, y + (p[1] + q[1]) * radius];
    for (let k = 0; k <= 10; k++) {
      const t = (k / 10) * (Math.PI / 2);
      points.push({ x: middle[0] - q[0] * radius * Math.cos(t) - p[0] * radius * Math.sin(t), y: middle[1] - q[1] * radius * Math.cos(t) - p[1] * radius * Math.sin(t) });
    }
  });
  return points;
}

// A place on a line, `at` units from its start, looking towards the start.
export function placeOnLine(line, at) {
  let left = at;
  for (let i = 1; i < line.length; i++) {
    const [[ax, ay], [bx, by]] = [line[i - 1], line[i]];
    const long = Math.hypot(bx - ax, by - ay);
    if (left <= long || i === line.length - 1) {
      const t = left / long;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, angle: (Math.atan2(ay - by, ax - bx) * 180) / Math.PI };
    }
    left -= long;
  }
  return null;
}

// Where everybody on the train stands: each one looks along the chord between its axles, so it swings round the bends.
export function poseOnLine(line, nose, length) {
  const front = placeOnLine(line, nose + length * 0.2);
  const back = placeOnLine(line, nose + length * 0.8);
  return { x: round((front.x + back.x) / 2), y: round((front.y + back.y) / 2), angle: round((Math.atan2(front.y - back.y, front.x - back.x) * 180) / Math.PI) };
}

// The corners of a line from `at` units along it back to its start.
export function lineAhead(line, at) {
  const points = [];
  let done = 0;
  for (let i = 1; i < line.length && done < at; i++) {
    points.push(line[i - 1]);
    done += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  }
  return points.reverse();
}

export function trainPoses(lot, types) {
  let at = 0;
  return types.map((type) => {
    const { length } = CAR_TYPES[type];
    const pose = { ...poseOnLine(lot.lane, at, length), type };
    at += length + lot.gap;
    return pose;
  });
}

export const trainBoxes = (lot, types) => trainPoses(lot, types).map((pose) => carBox(pose));
