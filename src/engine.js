import { CAR_TYPES } from './geometry.js';

export const STATUS = { HIDDEN: 0, LOT: 1, TRANSIT: 2, PARKED: 3, GONE: 4 };
export const BASE_SLOTS = 4;
export const MAX_SLOTS = 10;
export const LANES = 4;
export const RING_ROWS = 26;
export const ENTRY_ROW = 7;
export const LEFT_ENTRY_ROW = 19;
// Passengers step off anywhere along the ring's opening: this many rows either side of its middle.
export const GATE_ROWS = 2;
// The VIP bay is slot -1, left of the numbered ones. Only the VIP booster parks there.
export const VIP_SLOT = -1;
const OLD_RING_ROWS = 30;

// A board saved while the ring still had 30 rows: whoever no longer fits on it goes back to the front of the queue.
export function adoptOldBoard(level, state) {
  const people = [];
  for (let row = 1; row <= OLD_RING_ROWS; row++) {
    for (let lane = 0; lane < LANES; lane++) people.push(state.ring[((state.exitRow + row) % OLD_RING_ROWS) * LANES + lane]);
  }
  const onRing = people.filter((color) => color >= 0);
  const ring = Array(RING_ROWS * LANES).fill(-1);
  onRing.slice(0, ring.length).forEach((color, i) => (ring[i] = color));
  const back = onRing.slice(ring.length);
  const shift = back.length - state.head;
  return {
    level: { ...level, old: true, masks: level.masks?.map(([from, to]) => [Math.max(back.length, from + shift), to + shift]).filter(([from, to]) => to > from) },
    state: {
      ...state, ring, exitRow: RING_ROWS - 1, head: 0, vip: -1, queue: [...back, ...state.queue.slice(state.head)],
      leftEnd: state.leftEnd > state.head ? state.leftEnd + shift : 0,
    },
  };
}

// Whether nothing has happened yet on a saved board: every bus still in the car park, nobody aboard, no booster used.
export function isUntouched(level, { status, filled, colors, slots }, boosters = 0) {
  return (
    !boosters &&
    status.every((s) => s === STATUS.LOT || s === STATUS.HIDDEN) &&
    filled.every((count) => count === 0) &&
    slots.length === BASE_SLOTS && slots.every((id) => id < 0) &&
    colors.every((color, id) => color === level.cars[id].color)
  );
}

// A car park has one belt, or a pair of them running opposite ways.
export const beltOf = (level, car) => level.lot?.belts?.[car.line] ?? level.belt;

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
    this.vip = -1;
    this.parked = [];
    this.revealed = level.cars.map((car) => !car.mystery);
    level.cars.forEach((car, id) => car.layer && (this.status[id] = STATUS.HIDDEN));
    this.revealUnblocked();
  }

  snapshot() {
    const { status, colors, filled, queue, head, leftEnd, masked, ring, exitRow, slots, vip, parked, revealed } = this;
    return structuredClone({ status, colors, filled, queue, head, leftEnd, masked, ring, exitRow, slots, vip, parked, revealed });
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
    copy.vip = this.vip;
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

  // A bus on the conveyor belt drives straight up from wherever the belt has carried it, so one clear column is enough.
  isBlocked(id) {
    const car = this.level.cars[id];
    if (car.belt) return !beltOf(this.level, car).columns.some((column) => column.every((b) => this.status[b] !== STATUS.LOT));
    if (car.carousel) return !this.level.lot.columns.some((column) => column.every((b) => this.status[b] !== STATUS.LOT));
    if (car.round && !this.waysRound(id).length) return true;
    if (car.behind !== undefined && this.trainLength() > car.behind + 0.01) return true;
    return car.blockers.some((b) => this.status[b] === STATUS.LOT);
  }

  // The ways out of the road round the flower bed that are free for this bus. It may be parked in one of them itself.
  waysRound(id) {
    return this.level.lot.round.ways.flatMap((way, i) => (way.every((b) => b === id || this.status[b] !== STATUS.LOT) ? [i] : []));
  }

  // The line of buses that rolls round the block gets shorter with every one that leaves.
  trainLength() {
    const { cars, lot } = this.level;
    let sum = 0;
    for (let id = 0; id < cars.length; id++) if (cars[id].train && this.status[id] === STATUS.LOT) sum += CAR_TYPES[cars[id].type].length + lot.gap;
    return sum;
  }

  // An empty platform goes down and brings up the next load.
  raiseLift() {
    if (this.level.lot?.kind !== 'lift') return [];
    const { cars } = this.level;
    if (cars.some((car, id) => car.layer !== undefined && this.status[id] === STATUS.LOT)) return [];
    const next = cars.flatMap((car, id) => (this.status[id] === STATUS.HIDDEN ? [car.layer] : []));
    if (!next.length) return [];
    const layer = Math.min(...next);
    const raised = cars.flatMap((car, id) => (car.layer === layer ? [id] : []));
    raised.forEach((id) => (this.status[id] = STATUS.LOT));
    return raised;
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
    if (airlift ? this.vip >= 0 : !free) return { ok: false, reason: airlift ? 'vip' : 'full' };
    if (partner >= 0 && free < 2) return { ok: false, reason: 'pair' };
    const slot = this.park(id, airlift);
    const follower = partner >= 0 ? { id: partner, slot: this.park(partner) } : null;
    const emerged = this.releaseFromGarage(id);
    const raised = this.raiseLift();
    this.revealUnblocked();
    return { ok: true, slot, follower, emerged, raised };
  }

  park(id, asVip = false) {
    const slot = asVip ? VIP_SLOT : this.slots.indexOf(-1);
    if (asVip) this.vip = id;
    else this.slots[slot] = id;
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
      if (slot === VIP_SLOT) this.vip = -1;
      else this.slots[slot] = -1;
      this.parked.splice(this.parked.indexOf(id), 1);
    }
    return { id, slot, full, color, cell, lane: cell % LANES };
  }

  turnRing() {
    this.exitRow = (this.exitRow + 1) % RING_ROWS;
    const boarded = this.boardAtGate();
    const entered = [];
    const left = this.fromLeft();
    const entryRow = (this.exitRow + (left ? LEFT_ENTRY_ROW : ENTRY_ROW)) % RING_ROWS;
    for (let lane = 0; lane < LANES && this.fromLeft() === left; lane++) {
      if (this.enter(entryRow * LANES + lane)) entered.push(entryRow * LANES + lane);
    }
    return { boarded, entered, left };
  }

  // Everyone standing in the opening whose bus is parked gets off, the furthest along first and each row from its outer side.
  boardAtGate() {
    const boarded = [];
    for (let row = -GATE_ROWS; row <= GATE_ROWS; row++) {
      const at = (this.exitRow + row + RING_ROWS) % RING_ROWS;
      for (let lane = LANES - 1; lane >= 0; lane--) {
        const passenger = this.board(at * LANES + lane);
        if (passenger) boarded.push({ ...passenger, row });
      }
    }
    return boarded;
  }

  // A new level opens with its ring already full.
  fillRing() {
    for (let row = 1; row <= RING_ROWS; row++) {
      for (let lane = 0; lane < LANES; lane++) this.enter(((this.exitRow + row) % RING_ROWS) * LANES + lane);
    }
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

  hasParked() {
    return this.vip >= 0 || this.slots.some((id) => id >= 0);
  }

  addSlot() {
    if (this.slots.length >= MAX_SLOTS) return false;
    this.slots.push(-1);
    return true;
  }

  sortPassengers() {
    const waiting = [...this.parked, ...[this.vip, ...this.slots].filter((id) => id >= 0 && this.status[id] === STATUS.TRANSIT)];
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
    this.fillRing();
    this.leftEnd = stillLeft && Math.min(this.queue.length, this.head + stillLeft);
    return true;
  }
}
