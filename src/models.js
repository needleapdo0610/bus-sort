// The solid shapes of the game, built from rounded boxes and balls. Vertices carry a color and how much of the paint of
// the vehicle or passenger covers it (1 = painted, 0 = keeps its own color). Forward is +x, up is +z.
import { CAR_TYPES } from './geometry.js';
import { GROUND, LIMB, RISE } from './gl.js';

const GLASS = [0.17, 0.13, 0.29];
const TIRE = [0.1, 0.1, 0.13];
const WHITE = [1, 1, 1];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export class Mesh {
  constructor() {
    this.vertices = [];
    this.indices = [];
  }

  get size() {
    return this.vertices.length / 10;
  }

  vertex(p, n, color, paint) {
    this.vertices.push(...p, ...n, ...color, paint);
  }

  // Faces are given anticlockwise or not: the camera never culls, so winding does not matter.
  grid(rows, columns, at) {
    const first = this.size;
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= columns; j++) this.vertex(...at(i / rows, j / columns, i, j));
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < columns; j++) {
        const a = first + i * (columns + 1) + j;
        this.indices.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
      }
    }
  }

  // A box with rounded edges. `shape` may bend it afterwards, for example to make the roof narrower than the floor.
  roundedBox([x, y, z], [length, width, height], radius, { color = WHITE, paint = 1, steps = 2, shape = (p) => p, tone } = {}) {
    const half = [length / 2, width / 2, height / 2];
    const r = Math.min(radius, ...half);
    const inner = half.map((h) => h - r);
    const line = (axis) => {
      const points = [];
      for (const side of [-1, 1]) {
        for (let k = 0; k <= steps; k++) {
          const t = Math.tan((((side < 0 ? k - steps : k) / steps) * Math.PI) / 4);
          points.push(side * inner[axis] + r * t);
        }
      }
      return points;
    };
    const lines = [line(0), line(1), line(2)];
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const side of [-1, 1]) {
        if (axis === 2 && side < 0) continue;
        this.grid(lines[u].length - 1, lines[v].length - 1, (_a, _b, i, j) => {
          const q = [0, 0, 0];
          q[axis] = side * half[axis];
          q[u] = lines[u][i];
          q[v] = lines[v][j];
          const core = q.map((c, k) => Math.max(-inner[k], Math.min(inner[k], c)));
          const d = q.map((c, k) => c - core[k]);
          const size = Math.hypot(...d) || 1;
          const n = d.map((c) => c / size);
          const p = shape(core.map((c, k) => c + n[k] * r));
          const shade = tone ? tone(p[2] / height + 0.5) : 1;
          return [[p[0] + x, p[1] + y, p[2] + z], n, color.map((c) => c * shade), paint];
        });
      }
    }
    return this;
  }

  ball([x, y, z], [rx, ry, rz], { color = WHITE, paint = 1, rows = 8, columns = 14, tone } = {}) {
    this.grid(rows, columns, (a, b) => {
      const [t, f] = [a * Math.PI, b * Math.PI * 2];
      const n = [Math.sin(t) * Math.cos(f), Math.sin(t) * Math.sin(f), Math.cos(t)];
      const shade = tone ? tone(n[2] / 2 + 0.5) : 1;
      const m = [n[0] / rx, n[1] / ry, n[2] / rz];
      const size = Math.hypot(...m);
      return [[x + n[0] * rx, y + n[1] * ry, z + n[2] * rz], m.map((c) => c / size), color.map((c) => c * shade), paint];
    });
    return this;
  }

  // A wheel lying on its side axis (y).
  wheel([x, y, z], radius, width) {
    this.grid(1, 12, (a, b) => {
      const f = b * Math.PI * 2;
      return [[x + Math.cos(f) * radius, y + (a - 0.5) * width, z + Math.sin(f) * radius], [Math.cos(f), 0, Math.sin(f)], TIRE, 0];
    });
    const out = Math.sign(y);
    for (const [size, color, lift] of [[radius, TIRE, 0], [radius * 0.52, [0.82, 0.83, 0.88], 0.02]]) {
      this.grid(1, 12, (a, b) => {
        const f = b * Math.PI * 2;
        return [[x + Math.cos(f) * size * a, y + out * (width / 2 + lift), z + Math.sin(f) * size * a], [0, out, 0], color, 0];
      });
    }
    return this;
  }

  // A flat pane with cut corners standing on a wall. `at(u, v)` gives its points, u and v running from 0 to 1.
  pane(at, normal, color, paint = 0, cut = 0.16) {
    const first = this.size;
    for (const [u, v] of [[cut, 0], [1 - cut, 0], [1, cut * 1.6], [1, 1 - cut * 1.6], [1 - cut, 1], [cut, 1], [0, 1 - cut * 1.6], [0, cut * 1.6]]) this.vertex(at(u, v), normal, color, paint);
    for (let i = 1; i < 7; i++) this.indices.push(first, first + i, first + i + 1);
    return this;
  }

  // A flat shape lying at height z, given as a fan of points.
  plate(points, z, color, paint = 0) {
    const first = this.size;
    for (const [x, y] of points) this.vertex([x, y, z], [0, 0, 1], color, paint);
    for (let i = 1; i < points.length - 1; i++) this.indices.push(first, first + i, first + i + 1);
    return this;
  }

  arrow(x, z, reach, half) {
    const draw = (grow, color, lift) => {
      const neck = x + reach - half * 1.45;
      const shaft = half * 0.34 + grow;
      this.plate([[x - reach - grow, -shaft], [neck, -shaft], [neck, shaft], [x - reach - grow, shaft]], z + lift, color);
      this.plate([[neck - grow, -half - grow * 1.6], [x + reach + grow * 1.7, 0], [neck - grow, half + grow * 1.6]], z + lift, color);
    };
    draw(0.19, [0.2, 0.17, 0.24], 0);
    draw(0, [1.12, 1.12, 1.12], 0.05);
    return this;
  }

  done() {
    return { vertices: new Float32Array(this.vertices), indices: new Uint16Array(this.indices) };
  }
}

const darker = (low) => (h) => low + (1 - low) * Math.min(1, h * 1.5);

// The cab above the waist: walls that lean in a little towards the roof, with raked ends. Everything on it (glass, roof) is
// placed through `wall`, so it follows the lean.
class Cab {
  constructor(mesh, { back, front, low, top, wide, lean, rakeFront, rakeBack, radius }) {
    Object.assign(this, { back, front, low, top, wide, lean, rakeFront, rakeBack });
    const [length, height] = [front - back, top - low];
    this.up = (z) => Math.max(0, Math.min(1, (z - low) / height));
    const middle = (back + front) / 2;
    mesh.roundedBox([middle, 0, (low + top) / 2 - 0.3], [length, wide, height + 0.6], radius, {
      steps: 2,
      shape: ([x, y, z]) => {
        const up = this.up(z + (low + top) / 2 - 0.3);
        return [x - Math.max(0, x / (length / 2)) * up * rakeFront + Math.max(0, -x / (length / 2)) * up * rakeBack, y * (1 - lean * up), z];
      },
    });
  }

  side(z) {
    return (this.wide / 2) * (1 - this.lean * this.up(z)) + 0.03;
  }

  ahead(z) {
    return this.front - this.rakeFront * this.up(z) + 0.03;
  }

  behind(z) {
    return this.back + this.rakeBack * this.up(z) - 0.03;
  }

  windows(mesh, from, to, count, low, high, post) {
    const pitch = (to - from) / count;
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const at = (a, b) => { const z = low + b * (high - low); return [from + pitch * (i + post / 2 + a * (1 - post)), side * this.side(z), z]; };
        mesh.pane(at, [0, side * 0.96, 0.28], GLASS, 0, 0.09);
        // A thin sheen along the top of the glass.
        mesh.pane((a, b) => { const [x, y, z] = at(0.06 + a * 0.88, 0.74 + b * 0.18); return [x, y + side * 0.02, z]; }, [0, side * 0.96, 0.28], [0.33, 0.29, 0.5], 0, 0.02);
      }
    }
  }

  screen(mesh, end, low, high, share) {
    mesh.pane((a, b) => {
      const z = low + b * (high - low);
      return [end > 0 ? this.ahead(z) : this.behind(z), this.side(z) * 2 * share * (a - 0.5), z];
    }, [end * 0.93, 0, 0.36], GLASS, 0, 0.09);
  }
}

function lamps(mesh, L, W, z) {
  for (const side of [-1, 1]) {
    mesh.ball([L * 0.492, side * W * 0.35, z], [0.26, 0.52, 0.46], { color: [1.1, 1.05, 0.88], paint: 0, rows: 4, columns: 7 });
    mesh.ball([-L * 0.494, side * W * 0.39, z], [0.2, 0.36, 0.42], { color: [0.95, 0.16, 0.14], paint: 0, rows: 4, columns: 7 });
  }
}

function bumpers(mesh, L, W) {
  for (const side of [-1, 1]) mesh.roundedBox([side * L * 0.487, 0, 0.95], [0.6, W * 0.94, 0.5], 0.22, { color: [0.8, 0.81, 0.86], paint: 0, steps: 1 });
}

function wheels(mesh, W, spots) {
  for (const side of [-1, 1]) for (const x of spots) mesh.wheel([x, side * (W / 2 - 0.4), 0.95], 1.02, 0.86);
}

const waist = (mesh, L, W, top, radius) => mesh.roundedBox([0, 0, (top + 0.55) / 2], [L, W, top - 0.55], radius, { tone: darker(0.6), steps: 2 });

// The middle one is a square little van: flat ends, three wide windows, a plain roof.
function van(arrow) {
  const mesh = new Mesh();
  const L = CAR_TYPES.m.length - 0.3;
  const W = CAR_TYPES.m.width - 0.25;
  waist(mesh, L, W, 3.3, 0.55);
  const cab = new Cab(mesh, { back: -L * 0.492, front: L * 0.485, low: 3.2, top: 6.1, wide: W * 0.985, lean: 0.13, rakeFront: 0.75, rakeBack: 0.25, radius: 0.5 });
  cab.windows(mesh, -L * 0.45, L * 0.43, 3, 3.35, 5.15, 0.2);
  cab.screen(mesh, 1, 3.35, 5.35, 0.86);
  cab.screen(mesh, -1, 3.45, 5.2, 0.78);
  wheels(mesh, W, [-L * 0.3, L * 0.3]);
  lamps(mesh, L, W, 2.1);
  bumpers(mesh, L, W);
  if (arrow) mesh.arrow(0, 6.16, 3.25, 1.4);
  return mesh.done();
}

// The long one is a coach: a rounded nose with a raked windscreen, a row of five windows and a raised panel along the roof.
function coach(arrow) {
  const mesh = new Mesh();
  const L = CAR_TYPES.l.length - 0.3;
  const W = CAR_TYPES.l.width - 0.25;
  waist(mesh, L, W, 3.3, 1.05);
  const cab = new Cab(mesh, { back: -L * 0.49, front: L * 0.475, low: 3.2, top: 6.15, wide: W * 0.97, lean: 0.15, rakeFront: 1.35, rakeBack: 0.45, radius: 0.85 });
  cab.windows(mesh, -L * 0.45, L * 0.41, 5, 3.4, 5.05, 0.24);
  cab.screen(mesh, 1, 3.4, 5.3, 0.84);
  cab.screen(mesh, -1, 3.6, 5.05, 0.72);
  mesh.roundedBox([-L * 0.09, 0, 6.12], [L * 0.62, W * 0.62, 0.42], 0.2, { color: [1.07, 1.07, 1.07], steps: 1 });
  wheels(mesh, W, [-L * 0.32, L * 0.31]);
  lamps(mesh, L, W, 2.1);
  bumpers(mesh, L, W);
  if (arrow) mesh.arrow(0, 6.42, 3.25, 1.4);
  return mesh.done();
}

// The small one is a family car: a bonnet, a glazed cabin set back, and a short boot.
function saloon(arrow) {
  const mesh = new Mesh();
  const L = CAR_TYPES.s.length - 0.3;
  const W = CAR_TYPES.s.width - 0.25;
  waist(mesh, L, W, 3.55, 0.7);
  const cab = new Cab(mesh, { back: -L * 0.43, front: L * 0.27, low: 3.4, top: 5.75, wide: W * 0.92, lean: 0.17, rakeFront: 1.35, rakeBack: 0.7, radius: 0.6 });
  cab.windows(mesh, -L * 0.35, L * 0.16, 2, 3.6, 4.95, 0.16);
  cab.screen(mesh, 1, 3.6, 5.15, 0.86);
  cab.screen(mesh, -1, 3.65, 5.1, 0.84);
  wheels(mesh, W, [-L * 0.31, L * 0.32]);
  lamps(mesh, L, W, 2.25);
  bumpers(mesh, L, W);
  if (arrow) mesh.arrow(-L * 0.03, 5.8, 3.05, 1.4);
  return mesh.done();
}

// A passenger: a big round head on a small body. One unit is one phone point at the size the ring is drawn for.
// `fine` makes it smoother, for passengers shown large.
function person(fine = 1) {
  const mesh = new Mesh();
  for (const side of [-1, 1]) {
    const right = side > 0 ? 0 : 1;
    mesh.ball([0, side * 3.4, 6.6], [5.3, 4.2, 6.6], { rows: 5 * fine, columns: 8 * fine, tone: (h) => 0.84 + 0.08 * h, paint: LIMB.LEG + right });
    mesh.ball([1.4, side * 3.4, 2.7], [5.2, 4, 2.9], { rows: 4 * fine, columns: 8 * fine, tone: () => 0.86, paint: LIMB.LEG + right });
    mesh.ball([0.6, side * 7.9, 15], [2.7, 2.5, 5], { rows: 5 * fine, columns: 7 * fine, tone: () => 0.95, paint: LIMB.ARM + right });
  }
  mesh.ball([0, 0, 12.6], [7.6, 8, 8.6], { rows: 5 * fine, columns: 9 * fine, tone: (h) => 0.82 + 0.18 * h });
  mesh.ball([0.4, 0, 26], [9.4, 9.6, 9.6], { rows: 9 * fine, columns: 14 * fine, tone: (h) => 0.88 + 0.12 * h });
  return mesh.done();
}

// A plump gold star with a pale rim that faces the viewer, turned by `roll`. One unit is its size from the middle to a tip.
function star(roll = 0) {
  const mesh = new Mesh();
  const STEPS = 240;
  const sharp = Array.from({ length: STEPS }, (_, i) => {
    // The straight edge between a tip and the notch beside it.
    const a = Math.abs((((i / STEPS) * 5 + 0.5) % 1) - 0.5) * ((Math.PI * 2) / 5);
    const notch = 0.56;
    const [nx, ny] = [notch * Math.cos(Math.PI / 5), notch * Math.sin(Math.PI / 5)];
    return ny / (Math.sin(a) * (1 - nx) + Math.cos(a) * ny);
  });
  const soft = sharp.map((_, i) => {
    let [sum, weight] = [0, 0];
    for (let k = -14; k <= 14; k++) {
      const g = Math.exp(-((k / 5.5) ** 2));
      sum += sharp[(i + k + STEPS) % STEPS] * g;
      weight += g;
    }
    return sum / weight;
  });
  // Across, up the screen and towards the viewer, turned into the ground's own directions.
  const face = ([a, b, c]) => [a, -b * GROUND + c * RISE, b * RISE + c * GROUND];
  const pillow = (grow, high, back, round, color, paint) => {
    const at = (t, i) => {
      const k = ((i % STEPS) + STEPS) % STEPS;
      const angle = (i / STEPS) * Math.PI * 2 + Math.PI / 2 + roll;
      const far = t * (soft[k] + grow);
      return [Math.cos(angle) * far, Math.sin(angle) * far, back + high * (1 - t ** round) ** 0.5 * (0.62 + 0.38 * soft[k] * t + 0.38 * (1 - t))];
    };
    const ROWS = 9;
    const COLUMNS = 80;
    mesh.grid(ROWS, COLUMNS, (_a, _b, i, j) => {
      const t = Math.sin(((i / ROWS) * Math.PI) / 2);
      const k = (j / COLUMNS) * STEPS;
      const p = at(t, k);
      const [t0, t1] = [Math.max(0.001, t - 0.02), Math.min(0.9995, t + 0.02)];
      const between = (a, b) => a.map((v, n) => v - b[n]);
      const d = between(at(t1, k), at(t0, k));
      const e = between(at(Math.max(0.05, t0), k + 1), at(Math.max(0.05, t0), k - 1));
      let n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
      const size = Math.hypot(...n) || 1;
      n = n.map((v) => (v / size) * (n[2] < 0 ? -1 : 1));
      if (t < 0.01) n = [0, 0, 1];
      return [face(p), face(n), color, paint];
    });
  };
  pillow(0.13, 0.16, -0.12, 6, WHITE, 0);
  pillow(0, 0.34, 0, 3.2, WHITE, 1);
  return mesh.done();
}

function link() {
  const mesh = new Mesh();
  const [major, minor, stretch] = [1, 0.3, 1.5];
  mesh.grid(14, 7, (a, b) => {
    const [f, t] = [a * Math.PI * 2, b * Math.PI * 2];
    const n = [Math.cos(f) * Math.cos(t), Math.sin(f) * Math.cos(t), Math.sin(t)];
    return [[(Math.cos(f) * (major + minor * Math.cos(t))) * stretch, Math.sin(f) * (major + minor * Math.cos(t)), minor * Math.sin(t)], n, WHITE, 1];
  });
  return mesh.done();
}

// The tunnel that swallows the conveyor belt: a boxy hood with a broad band around its mouth. The mouth leans back, so that
// one can look a little way in from above. It opens towards +x; one unit is one unit of the car park.
function tunnel() {
  const mesh = new Mesh();
  const [shell, collar, dark] = [rgb('#8db0d3'), rgb('#4a4c9e'), rgb('#2a2b55')];
  const TALL = 16;
  const HALF = 14.2;
  const power = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  // A squarish arch, from one foot over the top to the other, `out` further out.
  const arch = (t, out = 0) => {
    const f = t * Math.PI;
    return [-power(Math.cos(f), 0.5) * (HALF + out), power(Math.sin(f), 0.55) * (TALL + out)];
  };
  // The rim stands upright at its feet and leans back above them.
  const mouth = (z) => 2.4 - 9.2 * (Math.max(0, z - 3.6) / (TALL - 3.6)) ** 0.92;
  // A patch whose normals are worked out from the points themselves.
  const patch = (rows, columns, at, color, outward) => mesh.grid(rows, columns, (a, b) => {
    const p = at(a, b);
    const [a1, a2, b1, b2] = [at(Math.max(0, a - 0.01), b), at(Math.min(1, a + 0.01), b), at(a, Math.max(0, b - 0.01)), at(a, Math.min(1, b + 0.01))];
    const [d, e] = [a2.map((v, i) => v - a1[i]), b2.map((v, i) => v - b1[i])];
    let n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    const size = Math.hypot(...n) || 1;
    const way = outward(p);
    const sign = n[0] * way[0] + n[1] * way[1] + n[2] * way[2] < 0 ? -1 : 1;
    n = n.map((v) => (v / size) * sign);
    return [p, n, color, 0];
  });
  patch(16, 26, (a, t) => {
    const close = (1 - a ** 7) ** (1 / 3.2);
    const [y, z] = arch(t);
    const low = 1 - 0.1 * a;
    const start = mouth(z) - 1;
    return [start + (-26 - start) * a, y * (0.66 + 0.34 * close) * (1 - 0.05 * a), z * low * close];
  }, shell, ([x, y, z]) => [x < -22 ? -1 : 0, y / HALF, z / TALL]);
  // The band: a rounded strap that follows the arch.
  patch(26, 14, (t, b) => {
    const f = b * Math.PI * 2;
    const along = -2.8 + 3.3 * power(Math.cos(f), 0.45);
    const [y, z] = arch(t, -1.8 + 2.9 * power(Math.sin(f), 0.5));
    return [mouth(z) + along, y, z];
  }, collar, () => [0, 0, 0]);
  const strap = mesh.vertices.length / 10 - 27 * 15;
  for (let i = 0; i <= 26; i++) for (let k = 0; k <= 14; k++) {
    // Turn the strap's normals away from the middle of its own cross-section.
    const at = (strap + i * 15 + k) * 10;
    const [my, mz] = arch(i / 26, -1.8);
    const m = [mouth(mz) - 2.8, my, mz];
    const v = mesh.vertices;
    const way = (v[at] - m[0]) * v[at + 3] + (v[at + 1] - m[1]) * v[at + 4] + (v[at + 2] - m[2]) * v[at + 5];
    if (way < 0) for (const c of [3, 4, 5]) v[at + c] *= -1;
  }
  // The inside: walls that get darker towards the back, and a plinth under the hood.
  mesh.grid(5, 24, (a, t) => {
    const [y, z] = arch(t, -4.2);
    const shade = 1 - 0.72 * a;
    return [[mouth(z) - 1 - a * 13, y, z], [0, 0, 1], collar.map((c, i) => (c * shade + dark[i] * a * 0.4) * 0.72), 0];
  });
  const first = mesh.size;
  for (let i = 0; i <= 20; i++) {
    const [y, z] = arch(i / 20, -4.2);
    mesh.vertex([mouth(z) - 13.8, y, z], [0, 0, 1], dark.map((c) => c * 0.55), 0);
  }
  for (let i = 1; i < 20; i++) mesh.indices.push(first, first + i, first + i + 1);
  // The plinth follows the hood's outline from one foot round the back to the other.
  const outline = [];
  for (let k = 0; k <= 14; k++) {
    const a = k / 14;
    outline.push([1.4 + (-26.7 - 1.4) * a, (HALF + 0.9) * (0.66 + 0.34 * (1 - a ** 7) ** (1 / 3.2)) * (1 - 0.05 * a)]);
  }
  const round = [...outline.map(([x, y]) => [x, -y]), ...outline.toReversed()];
  mesh.grid(round.length - 1, 3, (_a, _b, i, k) => {
    const [x, y] = round[i];
    const inset = [0, 0, 0.5, 2.4][k];
    const way = [i > 11 && i < 18 ? -1 : 0, y / HALF];
    return [[x - way[0] * inset, y - Math.sign(y) * inset, [0, 1.3, 1.8, 1.9][k]], k < 2 ? [way[0], way[1], 0.2] : [way[0] * 0.4, way[1] * 0.4, 0.9], collar, 0];
  });
  return mesh.done();
}

function garage() {
  const mesh = new Mesh();
  const [wall, roof, door] = [rgb('#f4f1ea'), rgb('#ef8f63'), rgb('#3a3f63')];
  mesh.roundedBox([0, 0, 3], [9.7, 9.7, 6], 0.9, { color: wall, paint: 0, steps: 2 });
  mesh.roundedBox([-0.2, 0, 6.2], [10.2, 10.4, 1.7], 0.8, { color: roof, paint: 0, steps: 2 });
  mesh.roundedBox([4.7, 0, 2.5], [0.6, 7.4, 4.6], 0.25, { color: door, paint: 0, steps: 1 });
  return mesh.done();
}

function cloud() {
  const mesh = new Mesh();
  mesh.ball([0, 0, 0], [1, 1, 1], { rows: 7, columns: 11, tone: (h) => 0.86 + 0.14 * h });
  for (const [x, y, z, r] of [[0.62, 0.3, 0.2, 0.62], [-0.55, 0.42, 0.1, 0.6], [0.05, -0.66, 0.25, 0.6], [-0.35, -0.3, 0.62, 0.58]]) mesh.ball([x, y, z], [r, r, r], { rows: 5, columns: 8 });
  return mesh.done();
}

function ice() {
  return new Mesh().roundedBox([0, 0, 0.5], [1, 1, 1], 0.12, { steps: 2 }).done();
}

let shapes = null;
export const createShapes = () => (shapes ??= {
  s: saloon(false), m: van(false), l: coach(false),
  sArrow: saloon(true), mArrow: van(true), lArrow: coach(true),
  person: person(), toy: person(2), star: star(), starLeft: star(0.2), starRight: star(-0.2), link: link(), tunnel: tunnel(), garage: garage(), cloud: cloud(), ice: ice(),
});
