import { CAR_TYPES } from './geometry.js';

export const STATUS = { HIDDEN: 0, LOT: 1, TRANSIT: 2, PARKED: 3, GONE: 4 };
export const BASE_SLOTS = 4;
export const MAX_SLOTS = 10;
export const VISIBLE_PASSENGERS = 24;

export class Game {
  constructor(level, saved) {
    this.level = level;
    if (saved) {
      Object.assign(this, structuredClone(saved));
      return;
    }
    this.status = level.cars.map(() => STATUS.LOT);
    for (const garage of level.garages) {
      garage.cars.slice(1).forEach((id) => (this.status[id] = STATUS.HIDDEN));
    }
    this.colors = level.cars.map((car) => car.color);
    this.filled = level.cars.map(() => 0);
    this.queue = level.queue.slice();
    this.head = 0;
    this.slots = Array(BASE_SLOTS).fill(-1);
    this.parked = [];
    this.revealed = level.cars.map((car) => !car.mystery);
    this.revealUnblocked();
  }

  snapshot() {
    const { status, colors, filled, queue, head, slots, parked, revealed } = this;
    return structuredClone({ status, colors, filled, queue, head, slots, parked, revealed });
  }

  clone() {
    const copy = Object.create(Game.prototype);
    copy.level = this.level;
    copy.status = this.status.slice();
    copy.colors = this.colors.slice();
    copy.filled = this.filled.slice();
    copy.queue = this.queue;
    copy.head = this.head;
    copy.slots = this.slots.slice();
    copy.parked = this.parked.slice();
    copy.revealed = this.revealed.slice();
    return copy;
  }

  capacity(id) {
    return CAR_TYPES[this.level.cars[id].type].capacity;
  }

  seatsLeft(id) {
    return this.capacity(id) - this.filled[id];
  }

  isBlocked(id) {
    return this.level.cars[id].blockers.some((b) => this.status[b] === STATUS.LOT);
  }

  isLocked(id) {
    const key = this.level.cars[id].lockedBy;
    return key !== undefined && this.status[key] <= STATUS.LOT;
  }

  canMove(id) {
    return this.status[id] === STATUS.LOT && !this.isLocked(id) && !this.isBlocked(id);
  }

  movableCars() {
    const ids = [];
    for (let id = 0; id < this.status.length; id++) if (this.canMove(id)) ids.push(id);
    return ids;
  }

  hasFreeSlot() {
    return this.slots.includes(-1);
  }

  dispatch(id, { airlift = false } = {}) {
    if (this.status[id] !== STATUS.LOT) return { ok: false, reason: 'unavailable' };
    if (!airlift) {
      if (this.isLocked(id)) return { ok: false, reason: 'locked' };
      if (this.isBlocked(id)) return { ok: false, reason: 'blocked' };
    }
    const slot = this.slots.indexOf(-1);
    if (slot < 0) return { ok: false, reason: 'full' };
    this.slots[slot] = id;
    this.status[id] = STATUS.TRANSIT;
    this.revealed[id] = true;
    const emerged = this.releaseFromGarage(id);
    this.revealUnblocked();
    return { ok: true, slot, emerged };
  }

  releaseFromGarage(id) {
    const garageIndex = this.level.cars[id].garage;
    if (garageIndex === undefined) return -1;
    const next = this.level.garages[garageIndex].cars.find((c) => this.status[c] === STATUS.HIDDEN);
    if (next === undefined) return -1;
    this.status[next] = STATUS.LOT;
    return next;
  }

  garageRemaining(index) {
    return this.level.garages[index].cars.filter((c) => this.status[c] === STATUS.HIDDEN).length;
  }

  revealUnblocked() {
    for (let id = 0; id < this.revealed.length; id++) {
      if (!this.revealed[id] && this.status[id] === STATUS.LOT && !this.isBlocked(id)) {
        this.revealed[id] = true;
      }
    }
  }

  arrive(id) {
    this.status[id] = STATUS.PARKED;
    this.parked.push(id);
  }

  settleTransit() {
    this.status.forEach((s, id) => s === STATUS.TRANSIT && this.arrive(id));
  }

  boardingCar() {
    if (this.head >= this.queue.length) return -1;
    const color = this.queue[this.head];
    return this.parked.find((id) => this.colors[id] === color) ?? -1;
  }

  boardNext() {
    const id = this.boardingCar();
    if (id < 0) return null;
    const slot = this.slots.indexOf(id);
    this.head++;
    this.filled[id]++;
    const full = this.seatsLeft(id) === 0;
    if (full) {
      this.status[id] = STATUS.GONE;
      this.slots[slot] = -1;
      this.parked.splice(this.parked.indexOf(id), 1);
    }
    return { id, slot, full, color: this.colors[id] };
  }

  boardAll() {
    while (this.boardNext());
  }

  isWon() {
    return this.head >= this.queue.length;
  }

  isStuck() {
    if (this.isWon() || this.status.includes(STATUS.TRANSIT) || this.boardingCar() >= 0) return false;
    return !this.hasFreeSlot() || this.movableCars().length === 0;
  }

  addSlot() {
    if (this.slots.length >= MAX_SLOTS) return false;
    this.slots.push(-1);
    return true;
  }

  sortPassengers() {
    const waiting = [...this.parked, ...this.slots.filter((id) => this.status[id] === STATUS.TRANSIT)];
    if (waiting.length === 0) return false;
    const rest = this.queue.slice(this.head);
    const front = [];
    for (const id of waiting) {
      for (let seats = this.seatsLeft(id); seats > 0; seats--) {
        rest.splice(rest.indexOf(this.colors[id]), 1);
        front.push(this.colors[id]);
      }
    }
    this.queue = [...front, ...rest];
    this.head = 0;
    return true;
  }
}
