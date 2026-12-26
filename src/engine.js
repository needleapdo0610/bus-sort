import { CAR_TYPES } from './geometry.js';

export const STATUS = { HIDDEN: 0, LOT: 1, TRANSIT: 2, PARKED: 3, GONE: 4 };
export const BASE_SLOTS = 4;
export const MAX_SLOTS = 10;
export const LANES = 4;
export const RING_ROWS = 30;
export const ENTRY_ROW = 10;
export const LEFT_ENTRY_ROW = 16;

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
    this.leftEnd = level.leftCount ?? 0;
    this.masked = Boolean(level.masks);
    this.ring = Array(RING_ROWS * LANES).fill(-1);
    this.exitRow = 0;
    this.slots = Array(BASE_SLOTS).fill(-1);
    this.parked = [];
    this.revealed = level.cars.map((car) => !car.mystery);
    this.revealUnblocked();
  }

  snapshot() {
    const { status, colors, filled, queue, head, leftEnd, masked, ring, exitRow, slots, parked, revealed } = this;
    return structuredClone({ status, colors, filled, queue, head, leftEnd, masked, ring, exitRow, slots, parked, revealed });
  }

  clone() {
    const copy = Object.create(Game.prototype);
    copy.level = this.level;
    copy.status = this.status.slice();
    copy.colors = this.colors.slice();
    copy.filled = this.filled.slice();
    copy.queue = this.queue;
    copy.head = this.head;
    copy.leftEnd = this.leftEnd;
    copy.masked = this.masked;
    copy.ring = this.ring.slice();
    copy.exitRow = this.exitRow;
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

  iceLeft(id) {
    const { ice } = this.level.cars[id];
    if (!ice) return 0;
    let departed = 0;
    for (const status of this.status) if (status > STATUS.LOT) departed++;
    return Math.max(0, ice - departed);
  }

  partnerOf(id) {
    const { linkedTo } = this.level.cars[id];
    return linkedTo !== undefined && this.status[linkedTo] === STATUS.LOT ? linkedTo : -1;
  }

  isHeld(id) {
    return this.isLocked(id) || this.iceLeft(id) > 0 || this.isBlocked(id);
  }

  canMove(id) {
    if (this.status[id] !== STATUS.LOT || this.isHeld(id)) return false;
    const partner = this.partnerOf(id);
    return partner < 0 || !this.isHeld(partner);
  }

  slotsNeeded(id) {
    return this.partnerOf(id) < 0 ? 1 : 2;
  }

  freeSlots() {
    return this.slots.filter((id) => id < 0).length;
  }

  departures() {
    const free = this.freeSlots();
    return this.movableCars().filter((id) => this.slotsNeeded(id) <= free);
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
    const partner = airlift ? -1 : this.partnerOf(id);
    if (!airlift) {
      if (this.isLocked(id)) return { ok: false, reason: 'locked' };
      if (this.iceLeft(id)) return { ok: false, reason: 'frozen' };
      if (this.isBlocked(id)) return { ok: false, reason: 'blocked' };
      if (partner >= 0 && this.isHeld(partner)) return { ok: false, reason: 'linked' };
    }
    const free = this.freeSlots();
    if (!free) return { ok: false, reason: 'full' };
    if (partner >= 0 && free < 2) return { ok: false, reason: 'pair' };
    const slot = this.park(id);
    const follower = partner >= 0 ? { id: partner, slot: this.park(partner) } : null;
    const emerged = this.releaseFromGarage(id);
    this.revealUnblocked();
    return { ok: true, slot, follower, emerged };
  }

  park(id) {
    const slot = this.slots.indexOf(-1);
    this.slots[slot] = id;
    this.status[id] = STATUS.TRANSIT;
    this.revealed[id] = true;
    return slot;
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

  carFor(color) {
    return this.parked.find((id) => this.colors[id] === color) ?? -1;
  }

  canBoard() {
    return this.ring.some((color) => color >= 0 && this.carFor(color) >= 0);
  }

  canEnter() {
    return this.head < this.queue.length && this.ring.includes(-1);
  }

  waiting() {
    return this.queue.length - this.head + this.ring.filter((color) => color >= 0).length;
  }

  fromLeft() {
    return this.head < this.leftEnd;
  }

  isMasked(index) {
    return this.masked && this.level.masks.some(([from, to]) => index >= from && index < to);
  }

  enter(cell) {
    if (this.ring[cell] >= 0 || this.head >= this.queue.length) return false;
    this.ring[cell] = this.queue[this.head++];
    return true;
  }

  board(cell) {
    const color = this.ring[cell];
    const id = color < 0 ? -1 : this.carFor(color);
    if (id < 0) return null;
    const slot = this.slots.indexOf(id);
    this.ring[cell] = -1;
    this.filled[id]++;
    const full = this.seatsLeft(id) === 0;
    if (full) {
      this.status[id] = STATUS.GONE;
      this.slots[slot] = -1;
      this.parked.splice(this.parked.indexOf(id), 1);
    }
    return { id, slot, full, color, lane: cell % LANES };
  }

  turnRing() {
    this.exitRow = (this.exitRow + 1) % RING_ROWS;
    const boarded = [];
    for (let lane = 0; lane < LANES; lane++) {
      const passenger = this.board(this.exitRow * LANES + lane);
      if (passenger) boarded.push(passenger);
    }
    const entered = [];
    const left = this.fromLeft();
    const entryRow = (this.exitRow + (left ? LEFT_ENTRY_ROW : ENTRY_ROW)) % RING_ROWS;
    for (let lane = 0; lane < LANES && this.fromLeft() === left; lane++) {
      if (this.enter(entryRow * LANES + lane)) entered.push(entryRow * LANES + lane);
    }
    return { boarded, entered, left };
  }

  boardAll() {
    for (let changed = true; changed; ) {
      changed = false;
      for (let cell = 0; cell < this.ring.length; cell++) {
        while (this.enter(cell) | (this.board(cell) !== null)) changed = true;
      }
    }
  }

  isWon() {
    return this.head >= this.queue.length && this.ring.every((color) => color < 0);
  }

  isStuck() {
    if (this.isWon() || this.status.includes(STATUS.TRANSIT) || this.canEnter() || this.canBoard()) return false;
    return this.departures().length === 0;
  }

  addSlot() {
    if (this.slots.length >= MAX_SLOTS) return false;
    this.slots.push(-1);
    return true;
  }

  sortPassengers() {
    const waiting = [...this.parked, ...this.slots.filter((id) => this.status[id] === STATUS.TRANSIT)];
    if (waiting.length === 0) return false;
    const stillLeft = Math.max(0, this.leftEnd - this.head);
    const rest = [...this.ring.filter((color) => color >= 0), ...this.queue.slice(this.head)];
    const front = [];
    for (const id of waiting) {
      for (let seats = this.seatsLeft(id); seats > 0; seats--) {
        rest.splice(rest.indexOf(this.colors[id]), 1);
        front.push(this.colors[id]);
      }
    }
    this.queue = [...front, ...rest];
    this.masked = false;
    this.head = 0;
    this.ring.fill(-1);
    for (let row = 0; row < RING_ROWS; row++) {
      for (let lane = 0; lane < LANES; lane++) this.enter(((this.exitRow + 1 + row) % RING_ROWS) * LANES + lane);
    }
    this.leftEnd = stillLeft && Math.min(this.queue.length, this.head + stillLeft);
    return true;
  }
}
