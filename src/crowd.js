// Where every waiting passenger stands on screen. Each one belongs to a place, on the ring or in a queue; when the place
// changes, the passenger keeps their spot and runs over to the new one, so gaps close the way a real queue moves up.
import { LANES, RING_ROWS } from './engine.js';
import { groundHeading } from './render.js';

const POP_TIME = 260;
const EMPTY = [];

export class Crowd {
  constructor(game, renderer) {
    this.game = game;
    this.renderer = renderer;
    this.gather();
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
    return { x: at.x, y: at.y, dx: 0, dy: 0, moving: 0, seed: Math.random() * 6, pop: 0, born: this.age + delay, heading: Math.PI / 2 };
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

  follow(person, at, dt, haste) {
    const { u } = this.renderer;
    if (person.x === undefined || person.pop < 0.2) {
      person.dx = person.dy = 0;
    } else {
      const [dx, dy] = [person.x - at.x, person.y - at.y];
      const gap = Math.hypot(dx, dy);
      // A place that moves a little every frame is simply followed; only a real gap is run.
      const step = Math.max(0.2 * u, gap / haste) * dt;
      const left = Math.max(0, gap - step);
      person.moving = left > 2.5 * u ? Math.min(1, left / (9 * u)) : 0;
      if (left > 0.5) {
        person.dx = (dx / gap) * left;
        person.dy = (dy / gap) * left;
        const wanted = groundHeading(-dx, -dy);
        person.heading += Math.atan2(Math.sin(wanted - person.heading), Math.cos(wanted - person.heading)) * Math.min(1, dt / 90);
      } else {
        person.dx = person.dy = 0;
        person.heading += Math.atan2(Math.sin(Math.PI / 2 - person.heading), Math.cos(Math.PI / 2 - person.heading)) * Math.min(1, dt / 160);
      }
    }
    person.x = at.x + person.dx;
    person.y = at.y + person.dy;
    const t = Math.max(0, Math.min(1, (this.age - person.born) / POP_TIME));
    person.pop = t === 1 ? 1 : t * (1 + 0.9 * Math.sin(t * Math.PI));
  }

  update(dt, ringPhase) {
    const { game, renderer } = this;
    this.age += dt;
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
      this.follow(person, at, dt, 105);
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
  }
}
