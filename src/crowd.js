// Where every waiting passenger stands on screen. Each one belongs to a place, on the ring or in a queue; when the place
// changes, the passenger keeps their spot and runs over to the new one, so gaps close the way a real queue moves up.
import { LANES, RING_ROWS } from './engine.js';
import { groundHeading } from './render.js';

// One round of steps, left and right, takes the ring this many rows on (0.53 seconds at its usual pace).
export const WALK_ROWS = 2.155;
// Away from the ring: the reach of a foot, the design units one round covers, and the most rounds in a millisecond.
export const RUN = { stride: 8, length: 62, most: 0.0042 };

const POP_TIME = 260;
const EMPTY = [];

export class Crowd {
  // `people` are the ones already standing about, who run to the first places instead of new ones appearing there.
  constructor(game, renderer, people = EMPTY) {
    this.game = game;
    this.renderer = renderer;
    this.gather();
    this.spare = people.filter((person) => person.pop === 1);
  }

  // Everybody pops up at their place in a quick wave, around the ring and then up the queues.
  gather() {
    this.ring = new Map();
    this.queue = new Map();
    this.people = EMPTY;
    this.age = 0;
    this.rows = Math.max(20, Math.ceil(26));
  }

  newcomer(at, delay) {
    const known = this.spare?.pop();
    if (known) return { ...known, born: -POP_TIME };
    return { x: at.x, y: at.y, dx: 0, dy: 0, step: Math.random(), stride: 0, pop: 0, born: this.age + delay, heading: at.heading };
  }

  // People who just stepped from a queue onto the ring keep their identity: `from` is their place in the queue.
  enter(cells, firstIndex) {
    cells.forEach((cell, i) => {
      const person = this.queue.get(firstIndex + i);
      this.queue.delete(firstIndex + i);
      if (person) this.ring.set(cell, person);
    });
  }

  leave(cell) {
    const person = this.ring.get(cell);
    this.ring.delete(cell);
    return person;
  }

  // `stride` is how the place itself makes people walk and `drift` how far it has moved: the ring does, a queue does not.
  follow(person, at, dt, haste, stride = 0, drift = 0) {
    const { u } = this.renderer;
    let reach = stride;
    if (person.x === undefined || person.pop < 0.2) {
      person.dx = person.dy = 0;
    } else {
      const [dx, dy] = [person.x - at.x, person.y - at.y];
      const gap = Math.hypot(dx, dy);
      // A place that moves a little every frame is simply followed; only a real gap is run.
      const step = Math.max(0.2 * u, gap / haste) * dt + drift;
      const left = Math.max(0, gap - step);
      if (left > 0.5) {
        if (left > 1.5 * u) reach = Math.max(reach, RUN.stride);
        person.step += Math.min(RUN.most * dt, Math.max(0, gap - left - drift) / (RUN.length * u));
        person.dx = (dx / gap) * left;
        person.dy = (dy / gap) * left;
        const wanted = groundHeading(-dx, -dy);
        person.heading += Math.atan2(Math.sin(wanted - person.heading), Math.cos(wanted - person.heading)) * Math.min(1, dt / 90);
      } else {
        person.dx = person.dy = 0;
        person.heading += Math.atan2(Math.sin(at.heading - person.heading), Math.cos(at.heading - person.heading)) * Math.min(1, dt / 70);
      }
    }
    person.step %= 1;
    person.stride += (reach - person.stride) * Math.min(1, dt / 70);
    person.x = at.x + person.dx;
    person.y = at.y + person.dy;
    const t = Math.max(0, Math.min(1, (this.age - person.born) / POP_TIME));
    person.pop = t === 1 ? 1 : t * (1 + 0.9 * Math.sin(t * Math.PI));
  }

  // `turned` is how many rows the ring has moved on since the last time.
  update(dt, ringPhase, turned) {
    const { game, renderer } = this;
    this.age += dt;
    const strides = Array.from({ length: LANES }, (_, lane) => (turned > 0 ? renderer.ringStride(lane, WALK_ROWS) : 0));
    const people = [];
    game.ring.forEach((color, cell) => {
      if (color < 0) return this.ring.delete(cell);
      const lane = cell % LANES;
      const row = (Math.floor(cell / LANES) - game.exitRow + RING_ROWS) % RING_ROWS;
      const at = renderer.ringSpot(row - ringPhase, lane);
      let person = this.ring.get(cell);
      if (!person) this.ring.set(cell, (person = this.newcomer(at, row * 16 + lane * 22)));
      person.color = color;
      person.lane = undefined;
      person.step += turned / WALK_ROWS;
      this.follow(person, at, dt, 105, strides[lane], turned * renderer.ringStep(lane));
      people.push(person);
    });
    const line = (side, from, to) => {
      for (let i = from; i < to; i++) {
        const [row, lane] = [Math.floor((i - from) / LANES), (i - from) % LANES];
        if (row >= this.rows) break;
        const at = renderer.roadSpot(side, row, lane);
        if (!at) break;
        let person = this.queue.get(i);
        if (!person) {
          // Later arrivals come in from beyond the edge of the screen, already full size.
          person = this.newcomer(at, this.age < 60 ? 330 + row * 20 + lane * 14 : -POP_TIME);
          this.queue.set(i, person);
        }
        Object.assign(person, { color: game.isMasked(i) ? -1 : game.queue[i], row, lane });
        this.follow(person, at, dt, 150);
        people.push(person);
      }
    };
    const leftEnd = Math.max(game.head, Math.min(game.leftEnd ?? 0, game.queue.length));
    if (game.fromLeft()) line('left', game.head, leftEnd);
    line('right', leftEnd, game.queue.length);
    this.people = people;
    this.spare = null;
  }
}
