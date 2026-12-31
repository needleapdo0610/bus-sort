// The one world the whole game takes place in, and the camera that travels through it without ever cutting away.
// The stop being played stands at 0. To its left lies the stretch of road that led there, where the title waits; the next
// stretch and the next stop are to its right. The levels can be chosen on the open ground below.
import { PALETTE, rgbOf } from './art.js';
import { takeSteps } from './backdrop.js';
import { CAR_TYPES } from './geometry.js';
import { GROUND, RISE } from './gl.js';
import { LETTERS, clamp, paintLetter, smooth, spring, starPath, wobble } from './letters.js';
import { LIGHT, groundHeading } from './render.js';
import { BEND, TINTS, TREES, paintField, paintStreet } from './street.js';

const GOLD = [1, 0.79, 0.16];
const CROWD = [0, 1, 2, 3, 5, 6, 7, 9];
// The ride is laid out on a clock of its own, in milliseconds; PACE makes it run a little faster than that.
const RIDE = 2350;
const PACE = 1.15;
const RUSH = 2.7;
// From here on the next car park is in the picture and takes taps.
const OPEN = 1650;
const PICKUPS = [640, 880, 1120];
const LETTERS_AT = 380;
const CALM_RIDE = 1250;
const mix = (a, b, t) => a + (b - a) * t;

// Sets off gently, takes it easy where the people stand, and comes to rest gently. Added up once from the speed.
const GLIDE = [0];
for (let i = 0; i < 400; i++) {
  const t = (i + 0.5) / 400;
  GLIDE.push(GLIDE[i] + smooth(clamp(t / 0.28)) * smooth(clamp((1 - t) / 0.28)) * (1 - 0.5 * smooth(clamp(1 - Math.abs(t - 0.5) / 0.3))));
}
const glide = (t) => {
  const i = Math.min(399, Math.floor(t * 400));
  return mix(GLIDE[i], GLIDE[i + 1], t * 400 - i) / GLIDE[400];
};
// Follows `v` between two ends and slows down softly before each of them.
const within = (v, low, high, soft) => {
  const past = (x) => (x <= -soft ? 0 : x >= soft ? x : (x + soft) ** 2 / (4 * soft));
  return low + past(v - low) - past(v - high);
};
const seeded = (seed) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

export class World {
  constructor(renderer, { calm = () => false } = {}) {
    this.renderer = renderer;
    this.calm = calm;
    this.at = 'station';
    this.camera = { x: 0, y: 0, zoom: 1 };
    this.trip = null;
    this.ride = null;
    this.lean = 0;
    this.leanTo = 0;
    this.time = 0;
    this.awake = 0;
    this.coach = null;
    this.streets = new Map();
    this.number = 1;
  }

  // After every change of the screen's size or of the colours. A camera that is on its way goes on from the same place of
  // the new picture.
  resize() {
    const { width, height, u, split, ring } = this.renderer;
    const { was } = this;
    this.long = Math.round(split ? 700 * u : Math.max(560 * u, width));
    this.way = width + this.long;
    this.was = { width, height, u, long: this.long, way: this.way, cx: ring.cx };
    const kept = [...this.streets.keys()];
    this.streets.clear();
    this.hasField = false;
    for (const number of kept) this.prepareStreet(number);
    if (this.at !== 'station') this.prepareField();
    const { ride, trip } = this;
    if (ride) {
      const grown = u / was.u;
      ride.bus.pose.scale *= grown;
      ride.from = { x: (ride.from.x + was.way - was.cx) * grown + ring.cx - this.way, y: ride.from.y * grown };
    }
    const moved = ({ x, y, zoom }) => ({ x: width / 2 + ((x - was.width / 2) / was.long) * this.long, y: height / 2 + ((y - was.height / 2) / was.height) * height, zoom });
    if (this.fieldX !== undefined) this.fieldX = moved({ x: this.fieldX, y: 0 }).x;
    if (trip) {
      this.camera = moved(this.camera);
      Object.assign(trip, { from: moved(trip.from), to: this.spot(this.at) });
    } else this.camera = this.riding ? (ride.calm ? this.calmCamera(ride) : this.rideCamera(ride.t)) : this.spot(this.at);
  }

  // Paints the stretch of road that leads to a level. Two are kept: the one behind and the one ahead.
  // Given a list `later`, the painting is left on it in small steps.
  prepareStreet(number, later) {
    if (!this.long) return;
    if (this.streets.has(number)) return takeSteps(this.streets.get(number).rest, later);
    const name = `street${number % 2}`;
    for (const [other, { name: used }] of this.streets) if (used === name) this.streets.delete(other);
    const made = paintStreet(this.renderer, name, number, this.long);
    const random = seeded(number * 7349 + 5);
    this.streets.set(number, { ...made, name, dice: Array.from({ length: 160 }, random) });
    takeSteps(made.rest, later);
  }

  // Another level takes the place of the one being played. Whatever is in the picture stays as it is.
  changeTo(number) {
    const shown = this.streets.get(this.number);
    if (number !== this.number && shown && this.at === 'home') {
      this.streets.delete(this.number);
      this.streets.set(number, shown);
    }
    this.number = number;
    if (this.riding) {
      this.ride.loose = true;
      this.trip = { from: { ...this.camera }, to: this.spot('station'), t: 0, time: 500, veil: this.calm() };
    }
  }

  prepareField() {
    if (this.hasField) return;
    paintField(this.renderer, 'field');
    this.hasField = true;
  }

  spot(place) {
    const { width, height } = this.renderer;
    if (place === 'home') return { x: width / 2 - this.long, y: height / 2, zoom: 1 };
    if (place === 'field') return { x: this.fieldX ?? width / 2, y: height * 1.5, zoom: 1 };
    return { x: width / 2, y: height / 2, zoom: 1 };
  }

  // Puts the camera somewhere at once; only for the very first picture.
  put(place) {
    this.prepare(place);
    this.at = place;
    this.trip = null;
    this.camera = this.spot(place);
    this.touch();
  }

  prepare(place) {
    if (place === 'home') this.prepareStreet(this.number);
    if (place === 'field') {
      if (this.at !== 'field') this.fieldX = this.spot(this.at).x;
      this.prepareField();
    }
  }

  // Travels to another place of the world. `passing` through the open ground, the page with the levels stays away.
  go(place, { passing = false } = {}) {
    this.passing = passing || (this.passing && place === 'station' && this.at === 'field');
    if (!this.passing) this.notice = null;
    if (this.at === place) return;
    this.prepare(place);
    const from = { ...this.camera };
    // From the open ground the way leads straight up to whatever stands there now.
    if (this.at === 'field' && place === 'station') from.x = this.fieldX = this.spot('station').x;
    if (this.at === 'field' && place === 'home') from.x = this.fieldX = this.spot('home').x;
    const far = this.at === 'field' || place === 'field' ? 640 : 1150;
    this.trip = { from, to: this.spot(place), t: 0, time: this.calm() ? 420 : far, veil: this.calm() };
    if (place === 'station' && this.at === 'home') this.coach = { t: 0 };
    if (place === 'home') this.coach = null;
    // A ride that is left halfway plays itself out beside the road.
    if (this.ride) this.ride.loose = true;
    this.at = place;
    this.touch();
  }

  // The world is only drawn while something in it moves; on the title it falls asleep after a while.
  touch() {
    this.awake = 25000;
  }

  get busy() {
    return Boolean(this.trip || this.ride || this.notice || Math.abs(this.leanTo - this.lean) > 0.5 || (this.at === 'home' && this.awake > 0));
  }

  // Whether the camera is following the last bus.
  get riding() {
    return Boolean(this.ride && !this.ride.loose);
  }

  // Whether the stop can be played yet, as far as the camera is concerned.
  get open() {
    if (this.riding) return this.ride.t >= (this.ride.calm ? CALM_RIDE * 0.8 : OPEN);
    return this.at === 'station' && (!this.trip || this.trip.t > this.trip.time * 0.7);
  }

  // `old` is the scene of the level that was won with its car park `lot`; `bus` drives ahead of the camera.
  startRide({ old, lot, bus, stars, number }) {
    this.prepareStreet(number + 1);
    this.number = number + 1;
    this.trip = null;
    this.at = 'station';
    const street = this.streets.get(number + 1);
    const { dice } = street;
    this.ride = {
      old, lot, bus, stars, number, t: 0, rush: 1, calm: this.calm(), big: number % 10 === 0, from: { x: bus.pose.x - this.way, y: bus.pose.y },
      flakes: Array.from({ length: number % 10 === 0 ? 170 : 90 }, (_, i) => ({
        x: Math.random(), delay: 200 + Math.random() * 1400, sway: 8 + Math.random() * 18, phase: Math.random() * 6, speed: 0.2 + Math.random() * 0.16, size: 0.75 + Math.random() * 0.7, flip: 0.005 + Math.random() * 0.007, spin: (Math.random() - 0.5) * 0.007,
        tint: ['#ffd23f', '#ffffff', '#4fb4ff', '#ff8a5c', '#ffd23f', '#8fe06a', '#ff86c4'][i % 7], round: i % 3 === 0,
      })),
      dice,
    };
    this.camera = { ...this.camera, x: this.camera.x - this.way };
    this.coach = null;
  }

  // Somebody can't wait: the rest of the way goes by quickly.
  hurry() {
    if (this.riding) this.ride.rush = RUSH;
    if (this.trip) this.trip.rush = 2;
  }

  update(dt, on = {}) {
    this.time += dt;
    this.awake = Math.max(0, this.awake - dt);
    this.lean += (this.leanTo - this.lean) * (this.calm() ? 1 : 1 - 0.988 ** dt);
    if (Math.abs(this.leanTo - this.lean) < 0.5) this.lean = this.leanTo;
    if (this.coach) this.coach.t += dt;
    const { ride, trip } = this;
    if (ride) {
      const before = ride.t;
      ride.pace = (ride.pace ?? 1) + (ride.rush - (ride.pace ?? 1)) * Math.min(1, dt / 120);
      ride.t += dt * (ride.calm ? 1 : PACE) * ride.pace;
      const passed = (at) => before < at && ride.t >= at;
      if (ride.calm) [150, 300, 450].forEach((at, i) => i < ride.stars && passed(at) && on.star?.(i));
      else PICKUPS.forEach((at, i) => i < ride.stars && passed(at) && on.star?.(i));
      if (passed(ride.calm ? CALM_RIDE * 0.6 : 1380)) on.sign?.();
      if (ride.t >= (ride.calm ? CALM_RIDE : RIDE)) {
        this.ride = null;
        if (!ride.loose) this.camera = this.spot('station');
        on.arrive?.();
      } else if (!ride.loose) this.camera = ride.calm ? this.calmCamera(ride) : this.rideCamera(ride.t);
    }
    if (trip) {
      trip.t += dt * (trip.rush ?? 1);
      const share = clamp(trip.t / trip.time);
      const go = trip.veil ? (share < 0.5 ? 0 : 1) : smooth(smooth(share) * 0.35 + share * 0.65);
      this.camera = { x: mix(trip.from.x, trip.to.x, go), y: mix(trip.from.y, trip.to.y, go), zoom: mix(trip.from.zoom, trip.to.zoom, go) };
      if (share >= 1) {
        this.trip = null;
        if (this.at !== 'field') this.notice = null;
        this.camera = this.spot(this.at);
        const there = this.whenThere;
        this.whenThere = null;
        there?.();
      }
    }
    if (this.coach?.t > 2600) this.coach = null;
    if (this.notice && !this.trip) this.notice.t += dt;
  }

  calmCamera({ t }) {
    const at = this.spot('station');
    return t < CALM_RIDE * 0.6 ? { ...at, x: at.x - this.way } : at;
  }

  rideCamera(t) {
    const { width, height, u, split } = this.renderer;
    const near = split ? 0.26 : 0.36;
    const go = glide(clamp((t - 60) / (RIDE - 60)));
    const close = smooth(clamp(t / 620)) * (1 - smooth(clamp((t - RIDE + 760) / 760)));
    const zoom = 1 + near * close;
    const aim = clamp(((split ? 470 : 604) * u - height / 2 / zoom) / Math.max(1, height - height / zoom)) * (height - height / zoom) + height / 2 / zoom;
    return { x: width / 2 - this.way * (1 - go), y: zoom > 1.001 ? aim : height / 2, zoom };
  }

  // Where a tap on the screen lands in the world.
  toWorld(x, y) {
    const { width, height } = this.renderer;
    const { zoom } = this.camera;
    return [(x - width / 2) / zoom + this.camera.x, (y - height / 2) / zoom + this.camera.y + this.lean];
  }

  // How far a page that belongs to a place is from being straight in front of the camera, in units.
  away(place) {
    const at = this.spot(place);
    return { x: at.x - this.camera.x, y: at.y - this.camera.y, veil: this.veil() };
  }

  // Without big movements the picture turns pale for a moment instead.
  veil() {
    if (this.trip?.veil) return 1 - Math.abs(1 - 2 * clamp(this.trip.t / this.trip.time));
    if (this.riding && this.ride.calm) return clamp(1 - Math.abs(this.ride.t - CALM_RIDE * 0.6) / (CALM_RIDE * 0.24));
    return 0;
  }

  // What belongs to the celebration steps back at its end, for the case that the camera has stopped to look.
  staying({ loose, t }) {
    return loose ? 1 - smooth(clamp((t - RIDE + 400) / 350)) : 1;
  }

  // Before the first one, on wide screens, the road turns off to the bottom: `x` is counted from the stop on its right.
  onRoad(x) {
    const { split, u, outLane } = this.renderer;
    const turn = (BEND.x - BEND.radius) * u;
    if (!split || x <= turn) return { x, y: outLane, heading: 0 };
    const r = BEND.radius * u;
    const arc = r * 1.62;
    const past = x - turn;
    if (past >= arc) return { x: turn + r, y: outLane + r * GROUND + (past - arc) * GROUND, heading: Math.PI / 2 };
    const t = past / arc;
    const at = { x: turn + r * (2 * t - t * t), y: outLane + r * GROUND * t * t };
    return { ...at, heading: groundHeading(1 - t, t * GROUND) };
  }

  busAt(t, from) {
    const { width, u } = this.renderer;
    const camera = this.rideCamera(t);
    const hold = mix(from.x - (width / 2 - this.way), 6 * u, smooth(clamp(t / 700)));
    return camera.x + hold + 580 * u * clamp((t - 1480) / 850) ** 2.1;
  }

  // Everything in view, for `scene`, the level being played.
  draw(scene) {
    const { renderer, camera, long, way, ride } = this;
    const { stage, width, height } = renderer;
    stage.camera = { x: camera.x, y: camera.y + this.lean, zoom: camera.zoom };
    const half = width / 2 / camera.zoom;
    const [left, right] = [camera.x - half, camera.x + half];
    const [top, bottom] = [stage.camera.y - height / 2 / camera.zoom, stage.camera.y + height / 2 / camera.zoom];
    const street = this.streets.get(this.number);
    const ground = [];
    const above = top < height;
    if (above && right > 0) ground.push({ x: 0, y: 0, width, height });
    if (above && left < 0 && street) ground.push({ name: street.name, x: -long, y: 0, width: long, height });
    if (above && ride && left < -long) ground.push({ x: -way, y: 0, width, height });
    if (bottom > height + 0.5) {
      this.prepareField();
      ground.push({ name: 'field', x: camera.x - width / 2, y: height, width, height });
    }
    stage.scenery = ground;
    if (bottom > height + 0.5) {
      if (!renderer.split) this.drawWaiting();
      if (this.notice?.t > 0) this.drawNotice(this.notice);
    }
    if (above) {
      if (ride && left < -long) renderer.drawStation(ride.old, { lot: ride.lot, x: -way });
      // Where streets run on past the edge of the stop, nothing of them may show from the title beside it.
      if (right > 0) renderer.drawStation(scene, { brink: smooth(clamp(right / (240 * renderer.u))) });
      if (left < 0 && street) this.drawStreet(street, left, right);
      if (ride) this.drawRide(ride);
      else this.drawCoach();
    }
    const veil = this.veil();
    if (veil > 0) {
      const white = stage.picture(`veil|${renderer.theme}`, 8, 8, (ctx) => {
        ctx.fillStyle = renderer.theme === 'dark' ? '#2f3757' : '#dfe6f1';
        ctx.fillRect(-4, -4, 8, 8);
      }, 1);
      stage.drawPicture('top', white, camera.x, stage.camera.y, { scaleX: width / 5, scaleY: height / 5, alpha: smooth(veil) });
    }
    stage.render(LIGHT[renderer.theme] ?? LIGHT.light);
    Object.assign(stage, { camera: null, scenery: null });
  }

  person(color, x, y, k, phase, { high = 20, lively = 1 } = {}) {
    const { renderer, time } = this;
    const jump = Math.abs(Math.sin((time / 470 + phase) * Math.PI)) ** 0.8 * high * lively;
    renderer.shadow(x, y + 0.8 * k, 21 * k, 21 * k, 0, 0.5 * (1 - jump / 60));
    renderer.stage.drawShape('toy', x, y, jump * k, Math.PI / 2 + Math.sin((time / 800 + phase) * Math.PI * 2) * 0.2 * lively, k, k, k, rgbOf(PALETTE[color].person), { step: (time / 600 + phase) % 1, stride: -lively });
  }

  drawStreet({ sight, dice, top }, left, right) {
    const { renderer, long, ride } = this;
    const { stage, u, theme, split } = renderer;
    const dim = theme === 'dark' ? 0.62 : 1;
    TREES[sight].forEach(([share, y, size], i) => {
      const [x, r] = [-long + share * long, 27 * u * size];
      if (x + r * 1.5 < left || x - r * 1.5 > right) return;
      renderer.shadow(x, y * u + 6 * u, r * 2.3, r * 2.1, 0, 0.5);
      stage.drawShape('cloud', x, y * u, r * 0.95, dice[100 + i] * 6, r, r, r * 1.12, (TINTS[sight] ?? TINTS.park)[i % 3].map((c) => c * dim));
    });

    // The people. During a ride they leap when the bus comes by; otherwise a few of them pass the time.
    const bus = ride && !ride.calm ? this.busAt(ride.t, ride.from) : null;
    const shift = Math.floor(dice[150] * 8);
    const awake = ride ? 1 : clamp(this.awake / 1500);
    const step = 45 * u;
    const count = Math.floor((long - 30 * u) / step);
    const rows = [[top - 20 * u, 1.75, 0], [top - 48 * u, 1.65, 0.5]];
    rows.forEach(([y, size, off], row) => {
      for (let i = 0; i < count; i++) {
        const n = row * 40 + i;
        const x = -long + 26 * u + (i + off) * step + (dice[n] - 0.5) * 9 * u;
        if (x < left - 30 * u || x > right + 30 * u || x > -16 * u) continue;
        // Now and then somebody is missing, so that the line never looks the same twice.
        if (dice[n + 40] < 0.12) continue;
        const near = bus === null ? 0 : Math.max(0, 1 - Math.abs(x - bus) / (230 * u));
        const waves = dice[n + 20] > 0.55;
        this.person(CROWD[Math.floor(dice[n] * 97 + i * 3 + row + shift) % CROWD.length], x, y, size * u, dice[n + 60], ride ? { high: 5 + 19 * near } : { high: waves ? 7 : 0, lively: waves ? awake : 0.001 });
      }
    });
    if (!ride || this.staying(ride) <= 0.02) return;
    const cx = -long * 0.5 - (split ? 40 * u : 0);
    const front = split ? [[-262, 634, 2.2], [-300, 706, 2.3]] : [[-190, 916, 2.8], [-98, 938, 2.9], [0, 920, 2.7], [98, 940, 2.9]];
    front.forEach(([dx, y, size], i) => {
      const x = cx + dx * u;
      if (x > left - 60 * u && x < right + 60 * u) this.person(CROWD[(i * 2 + 1 + shift) % CROWD.length], x, y * u, size * u * this.staying(ride), dice[70 + i], { high: 6 + 13 * Math.max(0, 1 - Math.abs(x - (bus ?? x)) / (330 * u)) });
    });
  }

  // Buses resting on the open ground below, at the foot of the page with the levels.
  drawWaiting() {
    const { renderer } = this;
    const { u, stage, width, height } = renderer;
    const y = height * 2 - 80 * u;
    if (y - 46 * u < height + (this.pageEnd ?? 0)) return;
    const middle = this.camera.x;
    for (let i = -8; i <= 8; i++) {
      const x = middle + i * 84 * u;
      if (Math.abs(x - middle) > width / 2 + 50 * u || i % 3 === 0) continue;
      const type = ['m', 's', 'm', 'l'][(i + 8) % 4];
      const size = 4.9 * u;
      renderer.shadow(x + 2 * u, y + 4 * u, CAR_TYPES[type].width * size * 1.3, CAR_TYPES[type].length * size * 1.15, Math.PI / 2, 0.5);
      stage.drawShape(type, x, y + 6 * u, 0, -Math.PI / 2, size, size, size, rgbOf(PALETTE[CROWD[(i + 8) % CROWD.length]].bus));
    }
  }

  // On the open ground, while a level that takes longer than the way there is still being laid out.
  drawNotice({ number, t }) {
    const { stage, u, height } = this.renderer;
    const [x, y, size] = [this.camera.x, height * 1.5 - 40 * u, 1.5 * u * (this.calm() ? 1 : spring(clamp(t / 330)))];
    stage.drawPicture('top', this.sign(number, '準備中'), x, y, { scaleX: size });
    for (let i = 0; i < 3; i++) {
      const beat = this.calm() ? 0.5 : 0.5 + 0.5 * Math.sin((t / 900 - i * 0.16) * Math.PI * 2);
      stage.drawPicture('top', this.paper('#ffd23f', true), x + (i - 1) * 21 * size, y + 8 * size, { scaleX: size * (0.8 + 0.7 * beat), alpha: 0.55 + 0.45 * beat });
    }
  }

  drawCoach() {
    const { renderer, coach, long, time } = this;
    const { u, stage } = renderer;
    if (this.at !== 'home' && !coach && !this.trip) return;
    const start = -long + Math.min(210 * u, long * 0.36);
    const t = coach?.t ?? 0;
    const at = this.onRoad(start + (t < 1500 ? 0.0009 * u * t * t : (0.0009 * 1500 * 1500 + 2.7 * (t - 1500)) * u));
    if (at.x > renderer.width + 90 * u) return;
    const size = 5.6 * u;
    renderer.shadow(at.x, at.y + 7 * u, 6.6 * size * 1.45, CAR_TYPES.l.length * size * 1.12, at.heading, 0.6);
    stage.drawShape('l', at.x, at.y + 6 * u, 0, at.heading, size, size, size * (1 + 0.012 * Math.sin(time / 90) * (this.awake > 0 ? 1 : 0)), rgbOf(PALETTE[2].bus));
    if (t > 0) this.smoke(at, CAR_TYPES.l.length * size, t);
  }

  smoke({ x, y, heading }, length, t) {
    const { stage, u } = this.renderer;
    for (let i = 0; i < 5; i++) {
      const life = (t / 420 + i / 5) % 1;
      const r = 7 * u * Math.sin(life * Math.PI) ** 0.7;
      const back = length / 2 + life * 62 * u;
      if (r > 0.5) stage.drawShape('cloud', x - Math.cos(heading) * back, y - Math.sin(heading) * back * GROUND + (i % 2 ? 10 : -6) * u, (5 + 10 * life) * u, i, r, r, r, [1.06, 1.06, 1.08]);
    }
  }

  star(i, x, y, r, { spin = 1, squash = 0, lift = 200 } = {}) {
    // Drawn a little in front of what stands behind it.
    const wide = Math.max(0.08, Math.abs(spin));
    this.renderer.stage.drawShape(['starLeft', 'star', 'starRight'][i], x, y + lift * this.renderer.u * GROUND, (lift * this.renderer.u * GROUND) / RISE, 0, r * wide * (1 + 0.18 * squash), r * (1 - 0.18 * squash), r * (1 - 0.18 * squash), GOLD);
  }

  socket() {
    return this.renderer.stage.picture('star-mark', 120, 120, (ctx) => {
      ctx.lineJoin = 'round';
      starPath(ctx, 42);
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.fill();
    }, 2);
  }

  sparks(x, y, r, age, seed, dice) {
    if (age <= 0 || age >= 460) return;
    const { stage, u } = this.renderer;
    const go = 1 - (1 - age / 460) ** 3;
    const ring = stage.picture('burst', 200, 200, (ctx) => {
      const fill = ctx.createRadialGradient(0, 0, 60, 0, 0, 98);
      [[0, 0], [0.7, 0.75], [1, 0]].forEach(([at, alpha]) => fill.addColorStop(at, `rgba(255,250,214,${alpha})`));
      ctx.fillStyle = fill;
      ctx.fillRect(-100, -100, 200, 200);
    }, 1);
    stage.drawPicture('ground', ring, x, y, { scaleX: (r / 100) * (0.9 + 1.7 * go), alpha: (1 - age / 460) ** 1.4 });
    const spark = stage.picture('spark', 40, 40, (ctx) => {
      ctx.lineJoin = 'round';
      starPath(ctx, 11);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = ctx.fillStyle = '#ffc928';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fill();
    }, 2);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + seed;
      const far = r * (0.7 + go * (0.8 + 0.5 * dice[k + seed * 9]));
      stage.drawPicture('top', spark, x + Math.cos(a) * far, y + Math.sin(a) * far * 0.9 + 20 * u * (age / 460) ** 2, { scaleX: u * (0.4 + 0.45 * dice[k + 30]) * (1 - (age / 460) ** 2), turn: a + age / 160 });
    }
  }

  // 過關！ in letters that pop up one after the other.
  title(cx, y, size, age, stay = 1) {
    const { stage, u } = this.renderer;
    LETTERS.forEach((letter, i) => {
      const old = age - i * 85;
      if (old <= 0) return;
      const born = (this.calm() ? 1 : spring(clamp(old / 330))) * stay;
      stage.drawPicture('top', this.letter(i), cx + [-0.79, 0.27, 1.02][i] * size, y - (1 - clamp(old / 330)) * 46 * u + Math.sin((this.time / 1300 + i * 0.16) * Math.PI * 2) * 2.4 * u, { scaleX: (size / 100) * born, turn: (1 - born) * 0.3 * (i - 1) + (i === 2 ? 0.07 : 0) });
    });
  }

  letter(i) {
    const { stage, u, ratio } = this.renderer;
    const letter = LETTERS[i];
    return stage.picture(`letter${i}`, letter.wide + 40, 146, (ctx) => paintLetter(ctx, letter, 1), Math.min(3, Math.max(1.5, ratio * u * 1.7)));
  }

  // The sign beside the road names the next stop; ten small lamps below count up to the next big one. With words of its own
  // above the number the lamps stay away.
  sign(number, words = '') {
    const lit = (number - 1) % 10;
    return this.renderer.stage.picture(`sign${number}${words}`, 170, 190, (ctx) => {
      const slab = (x, y, w, h, r, style) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
        ctx.fillStyle = style;
        ctx.fill();
      };
      slab(-7, 20, 14, 70, 6, '#8693ab');
      slab(-7, 20, 5, 70, 3, '#b6c0d2');
      slab(-78, -76, 156, 116, 26, 'rgba(12,30,90,.25)');
      slab(-78, -84, 156, 116, 26, '#0c3f9e');
      slab(-78, -89, 156, 116, 26, '#fff');
      const fill = ctx.createLinearGradient(0, -82, 0, 20);
      fill.addColorStop(0, '#3f97ff');
      fill.addColorStop(1, '#1560d8');
      slab(-71, -82, 142, 102, 20, fill);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#cfe4ff';
      ctx.font = '800 21px ui-rounded, "PingFang TC", "Noto Sans TC", system-ui, sans-serif';
      ctx.fillText(words || '下一站', 0, -62);
      ctx.fillStyle = '#fff';
      ctx.font = `900 ${number > 999 ? 40 : 50}px ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif`;
      ctx.fillText(String(number), 0, -25);
      if (!words) for (let i = 0; i < 10; i++) {
        ctx.beginPath();
        ctx.arc(-54 + i * 12, 8, i === 9 ? 5.4 : 3.9, 0, Math.PI * 2);
        ctx.fillStyle = i < lit ? '#ffd23f' : 'rgba(255,255,255,.34)';
        ctx.fill();
      }
    }, 2, words ? 'notice' : 'sign');
  }

  // Under the letters on every tenth level.
  ribbon(number) {
    return this.renderer.stage.picture(`ribbon${number}`, 260, 74, (ctx) => {
      const tail = (side) => {
        ctx.beginPath();
        ctx.moveTo(side * 92, -14);
        ctx.lineTo(side * 126, -14);
        ctx.lineTo(side * 112, 7);
        ctx.lineTo(side * 126, 28);
        ctx.lineTo(side * 92, 28);
        ctx.fillStyle = '#c2262f';
        ctx.fill();
      };
      tail(-1);
      tail(1);
      const fill = ctx.createLinearGradient(0, -28, 0, 22);
      fill.addColorStop(0, '#ff6a5e');
      fill.addColorStop(1, '#df2f3a');
      ctx.beginPath();
      ctx.roundRect(-104, -28, 208, 48, 10);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.3)';
      ctx.fillRect(-98, -23, 196, 4);
      ctx.fillStyle = '#fff';
      ctx.font = '900 29px ui-rounded, "PingFang TC", "Noto Sans TC", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`第 ${number} 關`, 0, -2);
    }, 2, 'ribbon');
  }

  // Everything a ride needs is painted ahead of time, so that no frame of it has to wait.
  warm(number, big) {
    [0, 1, 2].forEach((i) => this.letter(i));
    this.sign(number);
    this.socket();
    if (big) this.ribbon(number - 1);
    const off = -1e5;
    this.sparks(off, off, 1, 1, 0, Array(200).fill(0.5));
    for (const tint of ['#ffd23f', '#ffffff', '#4fb4ff', '#ff8a5c', '#8fe06a', '#ff86c4']) for (const round of [true, false]) this.paper(tint, round);
  }

  paper(tint, round) {
    return this.renderer.stage.picture(`paper|${tint}|${round}`, 16, 12, (ctx) => {
      ctx.fillStyle = tint;
      ctx.beginPath();
      if (round) ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
      else ctx.roundRect(-5.5, -3, 11, 6, 1.6);
      ctx.fill();
    }, 2);
  }

  drawRide(ride) {
    const { renderer, long, way } = this;
    const { stage, u, split, outLane, width, height } = renderer;
    const { t, bus, stars, number, dice } = ride;
    const stay = this.staying(ride);
    if (ride.calm) {
      const show = clamp(t / 160);
      const cx = -way + (split ? split / 2 : width / 2);
      const y = split ? height * 0.42 : 760 * u;
      [0, 1, 2].forEach((i) => {
        const [x, dy, r] = [cx + (i - 1) * 150 * u, i === 1 ? -16 * u : 8 * u, (i === 1 ? 68 : 54) * u];
        stage.drawPicture('ground', this.socket(), x, y + dy, { scaleX: r / 50, alpha: 0.8 * show });
        if (i < stars) this.star(i, x, y + dy, r * smooth(clamp((t - 150 * (i + 0.4)) / 160)));
      });
      if (show >= 1) this.title(cx + 4 * u, y + 180 * u, 130 * u, t);
      return;
    }
    const cx = -long * 0.5 - (split ? 62 * u : 0);
    // The letters come along with the camera for a while, so that there is time to read them.
    const beside = split ? within(this.camera.x, cx - 36 * u, cx + 14 * u, 50 * u) : within(this.camera.x, -long + 88 * u, -165 * u, 60 * u);
    this.title(beside + 3 * u, (split ? 652 : 700) * u, (split ? 118 : 124) * u, t - LETTERS_AT, stay);
    if (ride.big && t > LETTERS_AT + 300) stage.drawPicture('top', this.ribbon(number), beside, (split ? 726 : 796) * u, { scaleX: u * stay * spring(clamp((t - LETTERS_AT - 300) / 300)) });
    if (!split) stage.drawPicture('top', this.sign(number + 1), cx + 205 * u, 902 * u, { scaleX: u * stay });

    // The stars lie on the road. The bus picks them up and carries them along.
    const place = (when) => this.onRoad(this.busAt(when, ride.from));
    const spec = CAR_TYPES[bus.type];
    const size = bus.pose.scale;
    const at = place(t);
    PICKUPS.forEach((when, i) => {
      const lies = place(when).x + (spec.length * size) / 2;
      if (t < when || i >= stars) {
        stage.drawPicture('ground', this.socket(), lies, outLane, { scaleX: 0.44 * u, flat: true, alpha: 0.95 });
        if (i < stars) this.star(i, lies, outLane - 6 * u + Math.sin(t / 160 + i) * 2 * u, 21 * u, { lift: 6 });
        return;
      }
      const age = t - when;
      const go = 1 - (1 - clamp(age / 330)) ** 2.4;
      const [hx, hy, r] = [[-60, -98, 31], [0, -120, 38], [60, -98, 31]][i];
      const hop = Math.sin(clamp(age / 330) * Math.PI) * 60 * u;
      const x = mix(lies, at.x + hx * u, go);
      const y = mix(outLane, at.y + hy * u + Math.sin(t / 190 + i) * 2.5 * u, go) - hop;
      this.star(i, x, y, mix(21, r, go) * u, { spin: Math.cos(clamp(age / 420) * Math.PI * 2), squash: wobble(age - 330) });
      this.sparks(x, y, r * u, age - 250, i, dice);
    });

    if (at.x < width + 90 * u && at.y < height + 90 * u) {
      const settle = clamp(t / 260);
      const y = mix(ride.from.y, at.y, settle);
      renderer.shadow(at.x, y + 7 * u, spec.width * size * 1.45, spec.length * size * 1.12, at.heading, 0.6);
      stage.drawShape(bus.type, at.x, y, 0, at.heading, size, size, size * (1 + Math.sin(t / 70) * 0.012), rgbOf(PALETTE[bus.color].bus), { tilt: -0.05 * (1 - clamp(t / 500)) * settle });
      this.smoke({ ...at, y }, spec.length * size, t);
    }
    for (const f of ride.flakes) {
      const age = t - f.delay;
      if (age < 0) continue;
      const y = (190 + age * f.speed) * u;
      if (y > height) continue;
      const turn = Math.cos(age * f.flip + f.phase);
      stage.drawPicture('top', this.paper(f.tint, f.round), -long - 60 * u + f.x * (long + 120 * u) + Math.sin(age / 620 + f.phase) * f.sway * u, y, { scaleX: f.size * u, scaleY: f.size * u * (0.22 + 0.78 * Math.abs(turn)), turn: f.phase + age * f.spin, light: turn > 0 ? 1 : 0.86, alpha: clamp((RIDE + 200 - t) / 500) });
    }
  }
}
