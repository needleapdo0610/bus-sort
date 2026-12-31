// Stands in for the WebGL stage where a browser has none: every shape is worked out once in JavaScript for its color,
// size and direction, kept as a picture, and stamped with the ordinary 2D canvas from back to front.
import { GROUND, RISE, walkPoint } from './gl.js';

const TURNS = 48;
// Walking passengers have fewer directions but several poses.
const WALK_TURNS = 24;
const POSES = 8;
const HALF = 34;

// Lets go of the oldest pictures, a few at a time: to paint them all again at once would hold up the game for seconds.
export function makeRoomIn(pictures, most) {
  if (pictures.size < most) return;
  let gone = Math.ceil(most / 50);
  for (const key of pictures.keys()) {
    pictures.delete(key);
    if (!--gone) return;
  }
}

export class SoftStage {
  constructor(canvas, shapes) {
    this.canvas = canvas;
    this.shapes = shapes;
    this.ctx = canvas.getContext('2d');
    // Passengers and everything else are kept apart: there are far more pictures of passengers, and they come back all the time.
    this.stamps = new Map();
    this.crowd = new Map();
    this.pictures = new Map();
    this.layers = { ground: [], solid: [], top: [] };
    this.backdrop = null;
    this.others = {};
    this.scenery = null;
    this.offset = 0;
    this.camera = null;
    this.sheets = new Map();
    this.laid = [];
  }

  resize(width, height, ratio) {
    Object.assign(this, { width, height, ratio: Math.min(ratio, 2) });
    this.canvas.width = Math.round(width * this.ratio);
    this.canvas.height = Math.round(height * this.ratio);
    this.stamps.clear();
    this.crowd.clear();
    this.pictures.clear();
  }

  setBackdrop(canvas, name) {
    if (name) this.others[name] = canvas;
    else this.backdrop = canvas;
  }

  openBackdrop(name, width, height) {
    return (this.others[name] = this.makeRoom(width, height));
  }

  openSheet(key, width, height) {
    const canvas = this.makeRoom(width, height);
    this.sheets.set(key, canvas);
    return canvas;
  }

  makeRoom(width, height) {
    return Object.assign(document.createElement('canvas'), { width, height });
  }

  strip(whole, canvas, y) {
    whole.getContext('2d').drawImage(canvas, 0, y);
  }

  sparingly(_, draw) {
    draw();
    return true;
  }

  dropSheet(key) {
    this.sheets.delete(key);
  }

  drawSheet(key, x, y, width, height, alpha = 1, from = 0, to = 1) {
    if (this.sheets.has(key)) this.laid.push({ key, x: x + this.offset + width * from, y, width: width * (to - from), height, alpha, from, share: to - from });
  }

  tidy() {
    makeRoomIn(this.pictures, 400);
  }

  picture(key, width, height, paint, detail = this.ratio, place = null) {
    let entry = this.pictures.get(place ?? key);
    if (entry && (!place || entry.key === key)) return entry;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width * detail));
    canvas.height = Math.max(1, Math.ceil(height * detail));
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.translate(width / 2, height / 2);
    paint(ctx);
    this.pictures.set(place ?? key, (entry = { canvas, width, height, key }));
    return entry;
  }

  drawPicture(layer, entry, x, y, { scaleX = 1, scaleY = scaleX, turn = 0, alpha = 1, flat = false } = {}) {
    this.layers[layer].push({ entry, x: x + this.offset, y, scaleX, scaleY, turn, alpha, flat });
  }

  drawShape(name, x, y, z, heading, sx, sy, sz, color, { alpha = 1, step = 0, stride = 0 } = {}) {
    // The tunnels stand over the belt they swallow, and ice over the bus it holds. A platform lies under all that stands on it.
    const over = name === 'tunnel' ? 12 * sy : name === 'platform' ? -sy : name.startsWith('star') ? 400 : name === 'ice' || name === 'link' ? 0.5 : 0;
    this.layers.solid.push({ name, x: x + this.offset, y, z, heading, sx, sy, sz, color, alpha, step, stride, near: y + over });
  }

  stamp({ name, heading, sx, sy, sz, color, alpha, step: round, stride }) {
    if (name === 'person' || name === 'toy') return this.stampPerson({ name, heading, size: sx, color, alpha, round, stride });
    const turn = ((Math.round((heading / (Math.PI * 2)) * TURNS) % TURNS) + TURNS) % TURNS;
    // Small changes of size reuse the nearest picture and are made up for when it is stamped.
    const step = Math.round(Math.log(sx) * 12);
    const key = `${name}|${turn}|${step}|${(sy / sx).toFixed(1)}|${(sz / sx).toFixed(1)}|${color.map((c) => Math.round(c * 24)).join()}`;
    let made = this.stamps.get(key);
    if (!made) {
      makeRoomIn(this.stamps, 1500);
      const size = Math.exp(step / 12);
      made = this.work(this.shapes[name], (turn / TURNS) * Math.PI * 2, [size, (size * sy) / sx, (size * sz) / sx], color);
      made.size = size;
      this.stamps.set(key, made);
    }
    return { made, grow: sx / made.size, alpha };
  }

  // Passengers come in many poses, so each pose is worked out once and only painted over for the next color.
  stampPerson({ name, heading, size: wanted, color, alpha, round, stride }) {
    const pace = stride < -0.35 ? -1 : stride < 2.5 ? 0 : stride < 5 ? 4 : 7;
    const turns = pace ? WALK_TURNS : TURNS;
    const turn = ((Math.round((heading / (Math.PI * 2)) * turns) % turns) + turns) % turns;
    const pose = pace ? Math.floor(round * POSES) % POSES : 0;
    const step = Math.round(Math.log(wanted) * 12);
    const shape = `${name}|${pace}|${turn}|${pose}|${step}`;
    const key = `${shape}|${color.map((c) => Math.round(c * 24)).join()}`;
    let made = this.crowd.get(key);
    if (!made) {
      const size = Math.exp(step / 12);
      let plain = this.crowd.get(shape);
      if (!plain) {
        makeRoomIn(this.crowd, 3000);
        plain = this.work(this.shapes[name], (turn / turns) * Math.PI * 2, [size, size, size], [1, 1, 1], { step: (pose + 0.5) / POSES, stride: pace });
        this.crowd.set(shape, plain);
      }
      const canvas = document.createElement('canvas');
      canvas.width = plain.canvas.width;
      canvas.height = plain.canvas.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(plain.canvas, 0, 0);
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${color.map((c) => Math.round(c * 255)).join()})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(plain.canvas, 0, 0);
      made = { ...plain, canvas, size };
      this.crowd.set(key, made);
    }
    return { made, grow: wanted / made.size, alpha };
  }

  work({ vertices, indices }, heading, scale, color, { step = 0, stride = 0 } = {}) {
    const { ratio, light } = this;
    const [s, k] = [Math.sin(heading), Math.cos(heading)];
    const count = vertices.length / 10;
    const at = new Float32Array(count * 6);
    const bounds = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      const v = i * 10;
      const paint = Math.min(1, vertices[v + 9]);
      const spot = walkPoint([vertices[v], vertices[v + 1], vertices[v + 2]], vertices[v + 9], step, stride);
      const way = walkPoint([vertices[v + 3], vertices[v + 4], vertices[v + 5]], vertices[v + 9], step, stride, true);
      const [px, py, pz] = [spot[0] * scale[0], spot[1] * scale[1], spot[2] * scale[2]];
      const [gx, gy] = [px * k - py * s, px * s + py * k];
      const [x, y] = [gx * ratio, (gy * GROUND - pz * RISE) * ratio];
      const [mx, my, mz] = [way[0] / scale[0], way[1] / scale[1], way[2] / scale[2]];
      const size = Math.hypot(mx, my, mz) || 1;
      const n = [(mx * k - my * s) / size, (mx * s + my * k) / size, mz / size];
      const lit = Math.max(0, n[0] * -0.3 + n[1] * 0.12 + n[2] * 0.946);
      const shine = Math.max(0, n[0] * -0.16 + n[1] * 0.33 + n[2] * 0.93) ** 26 * 0.13;
      at.set([x, y, gy * RISE + pz * GROUND], i * 6);
      for (let c = 0; c < 3; c++) {
        const own = vertices[v + 6 + c];
        const glow = (light.shade[c] + (light.sky[c] - light.shade[c]) * (0.5 + 0.5 * n[2])) * (0.62 + 0.44 * lit);
        at[i * 6 + 3 + c] = Math.min(255, (own * (1 + (color[c] - 1) * paint) * glow + shine) * 255);
      }
      bounds[0] = Math.min(bounds[0], x);
      bounds[1] = Math.min(bounds[1], y);
      bounds[2] = Math.max(bounds[2], x);
      bounds[3] = Math.max(bounds[3], y);
    }
    const left = Math.floor(bounds[0]) - 1;
    const top = Math.floor(bounds[1]) - 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(bounds[2]) - left + 2);
    canvas.height = Math.max(1, Math.ceil(bounds[3]) - top + 2);
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(canvas.width, canvas.height);
    const depth = new Float32Array(canvas.width * canvas.height).fill(-Infinity);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i] * 6, indices[i + 1] * 6, indices[i + 2] * 6];
      const [ax, ay, bx, by, cx, cy] = [at[a] - left, at[a + 1] - top, at[b] - left, at[b + 1] - top, at[c] - left, at[c + 1] - top];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(canvas.height - 1, Math.max(ay, by, cy)); y++) {
        for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(canvas.width - 1, Math.max(ax, bx, cx)); x++) {
          const [px, py] = [x + 0.5, y + 0.5];
          const u = ((px - ax) * (cy - ay) - (py - ay) * (cx - ax)) / area;
          const w = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / area;
          if (u < -0.001 || w < -0.001 || u + w > 1.001) continue;
          const spot = y * canvas.width + x;
          const near = at[a + 2] + (at[b + 2] - at[a + 2]) * u + (at[c + 2] - at[a + 2]) * w;
          if (near <= depth[spot]) continue;
          depth[spot] = near;
          for (let n = 3; n < 6; n++) image.data[spot * 4 + n - 3] = at[a + n] + (at[b + n] - at[a + n]) * u + (at[c + n] - at[a + n]) * w;
          image.data[spot * 4 + 3] = 255;
        }
      }
    }
    ctx.putImageData(image, 0, 0);
    return { canvas, left: left / ratio, top: top / ratio, width: canvas.width / ratio, height: canvas.height / ratio };
  }

  stampPictures(list) {
    const { ctx } = this;
    for (const { entry, x, y, scaleX, scaleY, turn, alpha, flat } of list) {
      ctx.save();
      ctx.translate(x, y);
      if (flat) ctx.scale(1, GROUND);
      ctx.rotate(turn);
      ctx.scale(scaleX, scaleY);
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.drawImage(entry.canvas, -entry.width / 2, -entry.height / 2, entry.width, entry.height);
      ctx.restore();
    }
    list.length = 0;
  }

  render(light) {
    const { ctx, ratio, layers } = this;
    if (this.light && this.light.sky[0] !== light.sky[0]) this.stamps.clear();
    this.light = light;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const { x: midX, y: midY, zoom } = this.camera ?? { x: this.width / 2, y: this.height / 2, zoom: 1 };
    ctx.setTransform(ratio * zoom, 0, 0, ratio * zoom, (this.width / 2 - midX * zoom) * ratio, (this.height / 2 - midY * zoom) * ratio);
    for (const { name, x, y, width, height } of this.scenery ?? [{ x: 0, y: 0, width: this.width, height: this.height }]) {
      const ground = name ? this.others[name] : this.backdrop;
      if (ground) ctx.drawImage(ground, x - 1, y - 1, width + 2, height + 2);
    }
    const seen = this.width / 2 / zoom + HALF * 4;
    for (const { key, x, y, width, height, alpha, from, share } of this.laid) {
      ctx.globalAlpha = alpha;
      const sheet = this.sheets.get(key);
      if (sheet) ctx.drawImage(sheet, sheet.width * from, 0, sheet.width * share, sheet.height, x, y, width, height);
    }
    ctx.globalAlpha = 1;
    this.laid.length = 0;
    this.stampPictures(layers.ground);
    layers.solid.sort((a, b) => a.near - b.near);
    for (const shape of layers.solid) {
      if (!(Math.abs(shape.sx) > 0.02) || Math.abs(shape.x - midX) > seen) continue;
      const { made, grow, alpha } = this.stamp(shape);
      ctx.globalAlpha = alpha;
      ctx.drawImage(made.canvas, shape.x + made.left * grow, shape.y - shape.z * RISE + made.top * grow, made.width * grow, made.height * grow);
    }
    ctx.globalAlpha = 1;
    layers.solid.length = 0;
    this.stampPictures(layers.top);
    this.tidy();
  }
}
