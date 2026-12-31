// The solid shapes of the game, built from rounded boxes and balls. Vertices carry a color and how much of the paint of
// the vehicle or passenger covers it (1 = painted, 0 = keeps its own color). Forward is +x, up is +z.
import { CAR_TYPES } from './geometry.js';

const GLASS = [0.11, 0.1, 0.2];
const TIRE = [0.1, 0.1, 0.13];
const WHITE = [1, 1, 1];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

class Mesh {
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
      const neck = x + reach - half * 1.3;
      const shaft = half * 0.36 + grow;
      this.plate([[x - reach - grow, -shaft], [neck, -shaft], [neck, shaft], [x - reach - grow, shaft]], z + lift, color);
      this.plate([[neck - grow, -half - grow * 1.6], [x + reach + grow * 1.7, 0], [neck - grow, half + grow * 1.6]], z + lift, color);
    };
    draw(0.24, [0.16, 0.14, 0.2], 0);
    draw(0, [1.12, 1.12, 1.12], 0.05);
    return this;
  }

  done() {
    return { vertices: new Float32Array(this.vertices), indices: new Uint16Array(this.indices) };
  }
}

const darker = (low) => (h) => low + (1 - low) * Math.min(1, h * 1.5);

// Minibus and coach: a rounded body with a shallow waist, a glazed band, bumpers and round lamps.
function bus(type, arrow) {
  const mesh = new Mesh();
  const { length, width } = CAR_TYPES[type];
  const L = length - 0.35;
  const W = width - 0.3;
  const windows = type === 'l' ? 5 : 3;
  mesh.roundedBox([0, 0, 1.75], [L, W, 2.3], 0.8, { tone: darker(0.62), steps: 2 });
  mesh.roundedBox([-0.05, 0, 3.6], [L * 0.975, W * 0.93, 2.9], 1.05, {
    steps: 3, shape: ([x, y, z]) => [x * (1 - 0.02 * Math.max(0, z)), y * (1 - 0.045 * Math.max(0, z + 0.4)), z],
  });
  const wall = (z) => (W * 0.93 * (1 - 0.045 * Math.max(0, z - 3.2))) / 2 + 0.03;
  const from = -L * 0.44;
  const pitch = (L * 0.86) / windows;
  for (const side of [-1, 1]) {
    for (let i = 0; i < windows; i++) {
      mesh.pane((a, b) => { const z = 2.85 + b * 1.2; return [from + pitch * (i + 0.09 + a * 0.82), side * wall(z), z]; }, [0, side, 0.12], GLASS);
    }
    mesh.pane((a, b) => [L * (a - 0.5) * 0.9, side * (W / 2 + 0.02), 2.36 + b * 0.26], [0, side * 0.6, 0.8], [1.3, 1.3, 1.3], 1, 0.01);
    for (const x of [-L * 0.3, L * 0.3]) mesh.wheel([x, side * (W / 2 - 0.42), 0.95], 0.98, 0.9);
    mesh.ball([L * 0.49, side * W * 0.33, 1.95], [0.3, 0.52, 0.52], { color: [1.1, 1.05, 0.85], paint: 0, rows: 4, columns: 7 });
    mesh.ball([-L * 0.493, side * W * 0.37, 2.0], [0.24, 0.46, 0.34], { color: [0.95, 0.16, 0.14], paint: 0, rows: 4, columns: 7 });
  }
  const end = (z) => (L * 0.975 * (1 - 0.02 * Math.max(0, z - 3.6))) / 2 + 0.02;
  mesh.pane((a, b) => { const z = 2.75 + b * 1.4; return [end(z) - 0.05, W * 0.74 * (a - 0.5), z]; }, [1, 0, 0.12], GLASS);
  mesh.pane((a, b) => { const z = 2.85 + b * 1.15; return [-end(z) - 0.05, W * 0.68 * (a - 0.5), z]; }, [-1, 0, 0.12], GLASS);
  for (const side of [-1, 1]) mesh.roundedBox([side * L * 0.485, 0, 1.05], [0.75, W * 0.94, 0.62], 0.28, { color: [0.93, 0.94, 0.98], paint: 0, steps: 1 });
  const roof = 5.02;
  if (type === 'l') mesh.roundedBox([-L * 0.06, 0, roof], [L * 0.62, W * 0.52, 0.34], 0.16, { color: [1.1, 1.1, 1.1], steps: 1 });
  if (arrow) mesh.arrow(type === 'l' ? L * 0.04 : 0, roof + (type === 'l' ? 0.24 : 0.12), 2.75, 1.32);
  return mesh.done();
}

// The small one is a round little hatchback.
function hatchback(arrow) {
  const mesh = new Mesh();
  const { length, width } = CAR_TYPES.s;
  const L = length - 0.35;
  const W = width - 0.4;
  mesh.roundedBox([0, 0, 1.75], [L, W, 2.1], 0.95, { tone: darker(0.62), steps: 3 });
  mesh.roundedBox([-L * 0.07, 0, 3.15], [L * 0.66, W * 0.86, 2.3], 0.95, {
    steps: 3, shape: ([x, y, z]) => [x * (1 - 0.09 * Math.max(0, z + 0.5)), y * (1 - 0.07 * Math.max(0, z + 0.5)), z],
  });
  const cabin = { x: -L * 0.07, long: L * 0.33, wide: W * 0.43 };
  const lean = (z, by) => 1 - by * Math.max(0, z - 2.65);
  for (const side of [-1, 1]) {
    for (const x of [-0.78, 0.06]) {
      mesh.pane((a, b) => { const z = 2.65 + b * 0.98; return [cabin.x + cabin.long * lean(z, 0.09) * (x + a * 0.72), side * (cabin.wide * lean(z, 0.07) + 0.03), z]; }, [0, side, 0.2], GLASS);
    }
    for (const x of [-L * 0.31, L * 0.31]) mesh.wheel([x, side * (W / 2 - 0.4), 0.95], 1.05, 0.9);
    mesh.ball([L * 0.47, side * W * 0.31, 1.95], [0.35, 0.58, 0.55], { color: [1.1, 1.05, 0.85], paint: 0, rows: 4, columns: 7 });
    mesh.ball([-L * 0.485, side * W * 0.34, 1.95], [0.26, 0.5, 0.34], { color: [0.95, 0.16, 0.14], paint: 0, rows: 4, columns: 7 });
  }
  for (const side of [-1, 1]) {
    mesh.pane((a, b) => { const z = 2.6 + b * 1.05; return [cabin.x + side * (cabin.long * lean(z, 0.09) + 0.02), W * 0.66 * (a - 0.5), z]; }, [side, 0, 0.3], GLASS);
    mesh.roundedBox([side * L * 0.48, 0, 1.1], [0.7, W * 0.84, 0.55], 0.26, { color: [0.93, 0.94, 0.98], paint: 0, steps: 1 });
  }
  if (arrow) mesh.arrow(-L * 0.06, 4.34, 2.6, 1.28);
  return mesh.done();
}

// A passenger: a big round head on a small body. One unit is one phone point at the size the ring is drawn for.
function person() {
  const mesh = new Mesh();
  for (const side of [-1, 1]) {
    mesh.ball([0.6, side * 2.9, 2.6], [3, 2.4, 3], { rows: 4, columns: 6, tone: () => 0.72 });
    mesh.ball([0.4, side * 5.9, 12.2], [2.1, 1.9, 4.3], { rows: 4, columns: 6, tone: () => 0.86 });
  }
  mesh.ball([0, 0, 10], [5, 5.9, 8], { rows: 5, columns: 9, tone: (h) => 0.8 + 0.2 * h });
  mesh.ball([0.4, 0, 23.5], [9.4, 9.6, 9.6], { rows: 9, columns: 14, tone: (h) => 0.88 + 0.12 * h });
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

// The mouth of a tunnel that swallows the conveyor belt: an arched collar in front of a hood that rounds off to the ground
// at the back. It opens towards +x; one unit is one unit of the car park.
function tunnel() {
  const mesh = new Mesh();
  const [shell, collar, dark] = [rgb('#9fc4e6'), rgb('#4b52a8'), rgb('#1c1d44')];
  const arch = (t, half, tall) => {
    // A squarish arch, from one foot over the top to the other.
    const f = t * Math.PI;
    const power = (v) => Math.sign(v) * Math.abs(v) ** 0.62;
    return [-power(Math.cos(f)) * half, power(Math.sin(f)) * tall];
  };
  const facing = (t, half, tall) => {
    const [a, b] = [arch(Math.max(0, t - 0.01), half, tall), arch(Math.min(1, t + 0.01), half, tall)];
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / size, (b[0] - a[0]) / size];
  };
  mesh.grid(9, 22, (a, t) => {
    const f = a * (Math.PI / 2) * 0.98;
    const shrink = Math.cos(f) ** 0.42;
    const [y, z] = arch(t, 13.2 * (0.35 + 0.65 * shrink), 12.4 * shrink);
    const [ny, nz] = facing(t, 13.2, 12.4);
    const back = Math.sin(f) ** 4;
    return [[-0.5 - 17.8 * Math.sin(f), y, z], [-back * 1.2, ny * (1 - back * 0.5), nz * (1 - back * 0.3) + 0.1], shell, 0];
  });
  mesh.grid(22, 8, (t, b) => {
    const f = b * Math.PI * 2;
    const [y, z] = arch(t, 12.7, 12.2);
    const [ny, nz] = facing(t, 12.7, 12.2);
    const [x, out] = [Math.cos(f), Math.sin(f)];
    return [[x * 2.5, y + ny * out * 2.3, z + nz * out * 2.1], [x, ny * out, nz * out], collar, 0];
  });
  const first = mesh.size;
  for (let i = 0; i <= 16; i++) {
    const [y, z] = arch(i / 16, 12, 11.5);
    mesh.vertex([-2.2, y, z], [0, 0, 1], dark, 0);
  }
  for (let i = 1; i < 16; i++) mesh.indices.push(first, first + i, first + i + 1);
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
  s: hatchback(false), m: bus('m', false), l: bus('l', false),
  sArrow: hatchback(true), mArrow: bus('m', true), lArrow: bus('l', true),
  person: person(), link: link(), tunnel: tunnel(), garage: garage(), cloud: cloud(), ice: ice(),
});
