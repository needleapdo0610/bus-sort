// The parts of a car park that move by themselves: buses that roll up behind the one that has left, in lanes or in one
// long line round the block, and the platform that goes down empty and comes up with its next load.
import { STATUS } from './engine.js';
import { CAR_TYPES, carBox, overlaps } from './geometry.js';
import { lineAhead, poseOnLine, wayRound } from './lots.js';

// Design units per millisecond, as in main.js.
const ROLL_SPEED = 0.36;
const ROLL_START = 130;
// How far the bus in front has to be ahead before the next one sets off, so that a row stretches out and closes up again.
const PATIENCE = 1.3;
// Milliseconds: the last bus gets off the platform, the platform goes down, and comes up again.
const LIFT_PAUSE = 260;
const LIFT_DOWN = 340;
const LIFT_UP = 520;
// How much darker it gets on the platform at the bottom, and when one load trades places with another there.
const DARK = 0.62;
const DARK_BELOW = 0.94;
const BACK_TIME = 520;
const DECK_HEIGHT = 2.2;

const ease = (t) => t * t * (3 - 2 * t);

export class LotMotion {
  constructor(game, view) {
    this.game = game;
    this.view = view;
    const { cars, lot } = game.level;
    this.rows = [];
    cars.forEach((car, id) => {
      if (car.lane !== undefined) (this.rows[car.lane] ??= []).push(id);
      else if (car.train) (this.rows[0] ??= []).push(id);
    });
    if (lot?.kind === 'train') this.rows[0]?.sort((a, b) => cars[a].place - cars[b].place);
    this.gap = lot?.gap ?? 0;
    // Where the nose of every bus in a row stands, counted from the front of the row.
    this.noses = new Map();
    this.speeds = new Map();
    this.layer = this.layerNow();
    // 0 while the platform is up, 1 while it is at the bottom.
    this.sunk = 0;
    this.dim = DARK;
    this.lift = null;
    this.settle();
  }

  standing(row) {
    return row.filter((id) => this.game.status[id] === STATUS.LOT);
  }

  lengthOf(id) {
    return CAR_TYPES[this.game.level.cars[id].type].length;
  }

  settle() {
    for (const row of this.rows) {
      let at = 0;
      for (const id of this.standing(row)) {
        this.noses.set(id, at);
        at += this.lengthOf(id) + this.gap;
      }
    }
  }

  layerNow() {
    const { cars, lot } = this.game.level;
    if (lot?.kind !== 'lift') return -1;
    const id = cars.findIndex((car, i) => car.layer !== undefined && this.game.status[i] === STATUS.LOT);
    return id < 0 ? -1 : cars[id].layer;
  }

  update(dt) {
    if (this.game.level.lot?.kind === 'lift') this.moveLift(dt);
    if (!this.rows.length) return;
    if (this.back) return this.rollBack(dt);
    const top = (ROLL_SPEED * this.view.u) / this.view.scale;
    for (const row of this.rows) {
      let free = 0;
      for (const id of this.standing(row)) {
        const nose = this.noses.get(id);
        const left = nose - free;
        let speed = this.speeds.get(id) ?? 0;
        if (left > 0.01 && (speed > 0 || left > PATIENCE)) {
          // It gathers speed at once and eases into its new place.
          speed = Math.min(top, speed + (top * dt) / ROLL_START, top * Math.max(0.08, Math.sqrt(left / 9)));
          const step = Math.min(left, speed * dt);
          this.noses.set(id, nose - step);
          this.speeds.set(id, left - step > 0.01 ? speed : 0);
        } else if (speed) this.speeds.set(id, 0);
        free = this.noses.get(id) + this.lengthOf(id) + this.gap;
      }
    }
  }

  // The same level once more: buses that had moved up roll back to where they were, and the platform brings its first load.
  startOver(before) {
    if (this.game.level.lot?.kind === 'lift') {
      if (before.sunk < 1) return;
      this.sunk = 1;
      this.dim = DARK_BELOW;
      this.lift = { t: LIFT_PAUSE + LIFT_DOWN, last: false };
      return;
    }
    if (!this.rows.length) return;
    this.back = { t: 0, ways: [...this.noses].flatMap(([id, to]) => (before.game.status[id] === STATUS.LOT ? [{ id, from: before.noses.get(id), to }] : [])) };
    this.rollBack(0);
  }

  rollBack(dt) {
    const t = Math.min(1, (this.back.t += dt) / BACK_TIME);
    for (const { id, from, to } of this.back.ways) this.noses.set(id, from + (to - from) * ease(t));
    if (t === 1) this.back = null;
  }

  // Takes whatever stands on the platform down; true once it is out of sight.
  lower(dt) {
    this.dim = DARK_BELOW;
    this.sunk = Math.min(1, this.sunk + dt / LIFT_DOWN);
    return this.sunk === 1;
  }

  moveLift(dt) {
    const layer = this.layerNow();
    if (layer !== this.layer) {
      this.layer = layer;
      this.lift = { t: 0, last: layer < 0 };
    }
    if (!this.lift) return;
    const t = (this.lift.t += dt) - LIFT_PAUSE;
    if (t < LIFT_DOWN) this.sunk = ease(Math.max(0, t / LIFT_DOWN));
    else if (this.lift.last) this.sunk = 1;
    else this.sunk = 1 - ease(Math.min(1, (t - LIFT_DOWN) / LIFT_UP));
    // An empty platform with nothing left to bring stays down, out of the way.
    if (!this.lift.last && t >= LIFT_DOWN + LIFT_UP) {
      this.lift = null;
      this.dim = DARK;
    }
  }

  // Whether the next load is still out of sight below.
  get below() {
    return Boolean(this.lift) && this.lift.t < LIFT_PAUSE + LIFT_DOWN;
  }

  // The colors of the buses that come up next.
  nextLoad() {
    const { cars, lot } = this.game.level;
    if (lot?.kind !== 'lift') return [];
    const hidden = cars.flatMap((car, id) => (car.layer !== undefined && this.game.status[id] === STATUS.HIDDEN ? [id] : []));
    const layer = this.below ? this.layer : Math.min(...hidden.map((id) => cars[id].layer));
    return cars.flatMap((car, id) => (car.layer === layer && this.game.status[id] <= STATUS.LOT ? [id] : []));
  }

  // The spot of a bus right now, or null for one that never moves.
  placeOf(id) {
    const car = this.game.level.cars[id];
    if (car.lane !== undefined) return { x: car.x, y: this.noses.get(id) + this.lengthOf(id) / 2, angle: car.angle };
    if (car.train) return poseOnLine(this.game.level.lot.lane, this.noses.get(id), this.lengthOf(id));
    if (car.layer !== undefined) {
      const near = 1 - 0.16 * this.sunk;
      return { x: car.x * near, y: car.y * near, z: DECK_HEIGHT - 5.2 * this.sunk, near, light: 1 - this.dim * this.sunk, hidden: this.below };
    }
    return null;
  }

  // The way a bus drives before it leaves the car park in a straight line, and where it is heading then: along the long line
  // to its front, or round the flower bed.
  wayOut(id) {
    const car = this.game.level.cars[id];
    if (car.train) return { angle: 270, points: lineAhead(this.game.level.lot.lane, this.noses.get(id) + this.lengthOf(id) * 0.3) };
    const open = car.round ? this.game.waysRound(id) : [];
    return open.length ? wayRound(car, open) : null;
  }

  // Whether something that is still moving stands in the way of a bus which the rules already let go.
  isInTheWay(id, corridor) {
    const { cars } = this.game.level;
    if (cars[id].layer !== undefined) return this.sunk > 0;
    if (cars[id].behind === undefined) return false;
    return this.standing(this.rows[0] ?? []).some((other) => overlaps(corridor, carBox({ ...cars[other], ...this.placeOf(other) })));
  }
}
