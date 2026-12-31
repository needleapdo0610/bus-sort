export const CAR_TYPES = {
  s: { capacity: 12, length: 11.6, width: 6.6 },
  m: { capacity: 24, length: 13.4, width: 6.6 },
  l: { capacity: 40, length: 18.6, width: 6.6 },
};
// Boards saved before the straight car park were laid out for these sizes, so their vehicles keep them until the level is over.
export const OLD_CAR_SIZES = { s: { length: 10, width: 6.2 }, m: { length: 14.5, width: 7.2 }, l: { length: 21, width: 8.4 } };
export const GARAGE_SIZE = 10;

const EXIT_DISTANCE = 400;
const CORRIDOR_SHRINK = 0.6;

export function box(x, y, angle, length, width) {
  const r = (angle * Math.PI) / 180;
  return { x, y, ux: Math.cos(r), uy: Math.sin(r), hl: length / 2, hw: width / 2 };
}

export function carBox(car, inflate = 0) {
  const { length, width } = CAR_TYPES[car.type];
  return box(car.x, car.y, car.angle, length + inflate, width + inflate);
}

export const garageBox = (garage, inflate = 0) =>
  box(garage.x, garage.y, garage.angle, GARAGE_SIZE + inflate, GARAGE_SIZE + inflate);

function separatedOn(ax, ay, a, b) {
  const distance = Math.abs((b.x - a.x) * ax + (b.y - a.y) * ay);
  const reach = (o) =>
    o.hl * Math.abs(o.ux * ax + o.uy * ay) + o.hw * Math.abs(-o.uy * ax + o.ux * ay);
  return distance >= reach(a) + reach(b);
}

export function overlaps(a, b) {
  return !(
    separatedOn(a.ux, a.uy, a, b) ||
    separatedOn(-a.uy, a.ux, a, b) ||
    separatedOn(b.ux, b.uy, a, b) ||
    separatedOn(-b.uy, b.ux, a, b)
  );
}

export function exitCorridor(car, distance = EXIT_DISTANCE) {
  const { length, width } = CAR_TYPES[car.type];
  const c = box(car.x, car.y, car.angle, length + distance, width - CORRIDOR_SHRINK);
  c.x += (c.ux * distance) / 2;
  c.y += (c.uy * distance) / 2;
  return c;
}

export function freeDistance(car, obstacles) {
  let low = 0;
  let high = EXIT_DISTANCE;
  for (let i = 0; i < 16; i++) {
    const mid = (low + high) / 2;
    const corridor = exitCorridor(car, mid);
    if (obstacles.some((o) => overlaps(corridor, o))) high = mid;
    else low = mid;
  }
  return low;
}
