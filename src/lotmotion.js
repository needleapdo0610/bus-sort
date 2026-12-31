// The parts of a car park that move by themselves: buses that roll up behind the one that has left.
import { STATUS } from './engine.js';
import { CAR_TYPES } from './geometry.js';

// Design units per millisecond, as in main.js.
const ROLL_SPEED = 0.36;
const ROLL_START = 130;
// How far the bus in front has to be ahead before the next one sets off, so that a row stretches out and closes up again.
const PATIENCE = 1.3;

export class LotMotion {
  constructor(game, view) {
    this.game = game;
    this.view = view;
    const { cars, lot } = game.level;
    this.rows = [];
    cars.forEach((car, id) => {
      if (car.lane !== undefined) (this.rows[car.lane] ??= []).push(id);
    });
    this.gap = lot?.gap ?? 0;
    // Where the nose of every bus in a row stands, counted from the front of the row.
    this.noses = new Map();
    this.speeds = new Map();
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

  update(dt) {
    if (!this.rows.length) return;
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

  // The spot of a bus right now, or null for one that never moves.
  placeOf(id) {
    const car = this.game.level.cars[id];
    if (car.lane === undefined) return null;
    return { x: car.x, y: this.noses.get(id) + this.lengthOf(id) / 2, angle: car.angle };
  }
}
