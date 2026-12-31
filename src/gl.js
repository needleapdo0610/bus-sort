// A small WebGL layer: solid shapes drawn many times at once, and flat pictures. Everything is seen by one fixed camera
// that looks down at an angle, so a spot on the ground keeps its screen position and height only moves things up.
export const GROUND = 0.78;
export const RISE = 0.626;

// How a passenger walks. One round of `step` (0 to 1) is a left and a right step; `stride` is how far a foot reaches out in
// front and behind, in units of the passenger. A foot stands on the ground for the first STAND of its round and goes back
// evenly, so that it stays where it is while the passenger moves on; then it swings to the front again.
export const HIP = 11;
export const SHOULDER = 18.5;
export const STAND = 0.36;
// A negative `stride` is a cheer: -1 throws both arms up and out, and `step` waves them.
// A vertex says which limb it belongs to in its paint: 2 and 3 are the legs, 4 and 5 the arms.
export const LIMB = { LEG: 2, ARM: 4 };
const PI = Math.PI.toFixed(6);

const SHAPE_VERTEX = `
attribute vec3 p; attribute vec3 n; attribute vec4 c;
attribute vec4 a; attribute vec4 b; attribute vec4 d; attribute vec2 w;
uniform vec4 screen; uniform vec2 span;
varying vec3 vColor; varying vec3 vNormal; varying float vAlpha;
void main() {
  vec3 o = p, e = n;
  if (w.y > 0.0) {
    float effort = min(1.0, w.y / 3.0);
    if (c.a > 1.5) {
      float limb = floor(c.a + 0.5);
      float t = fract(w.x + 0.5 * mod(limb, 2.0));
      float leg = 1.0 - step(3.5, limb);
      float back = max(0.0, (t - ${STAND}) / ${1 - STAND});
      float reach = t < ${STAND} ? 1.0 - t * ${(2 / STAND).toFixed(4)} : -cos(back * ${PI});
      float turn = leg > 0.5 ? asin(clamp(reach * w.y / ${HIP.toFixed(1)}, -0.95, 0.95)) : -1.25 * effort * cos((t + 0.1) * 2.0 * ${PI});
      float joint = mix(${SHOULDER}, ${HIP.toFixed(1)}, leg);
      float z = (o.z - joint) * (1.0 - 0.3 * leg * effort * sin(back * ${PI}));
      float s = sin(turn), k = cos(turn);
      o = vec3(o.x * k - z * s, o.y, joint + o.x * s + z * k);
      e = vec3(e.x * k - e.z * s, e.y, e.x * s + e.z * k);
    }
    o.y += effort * 0.045 * o.z * cos((w.x - ${STAND / 2}) * 2.0 * ${PI});
    o.z -= effort * 0.7 * cos((w.x - ${STAND / 2}) * 4.0 * ${PI});
  }
  if (w.y < 0.0 && c.a > 1.5) {
    float limb = floor(c.a + 0.5);
    float way = 1.0 - 2.0 * mod(limb, 2.0);
    float arm = step(3.5, limb);
    float turn = min(1.0, -w.y) * way * mix(0.3, 2.5 + 0.3 * sin((w.x + 0.12 * way) * 2.0 * ${PI}), arm);
    vec2 joint = vec2(way * mix(3.4, 6.2, arm), mix(${HIP.toFixed(1)}, ${SHOULDER}, arm));
    vec2 r = (o.yz - joint) * vec2(1.0, mix(1.0, 1.0 - 0.5 * w.y, arm));
    float s = sin(turn), k = cos(turn);
    o.yz = joint + vec2(r.x * k - r.y * s, r.x * s + r.y * k);
    e.yz = vec2(e.y * k - e.z * s, e.y * s + e.z * k);
  }
  vec3 q = o * b.xyz;
  q.x += b.w * q.z;
  float s = sin(a.w), k = cos(a.w);
  vec2 g = vec2(q.x * k - q.y * s, q.x * s + q.y * k);
  float up = a.z + q.z;
  float x = a.x + g.x;
  float y = a.y + g.y * ${GROUND} - up * ${RISE};
  float near = (a.y / ${GROUND} + g.y) * ${RISE} + up * ${GROUND};
  gl_Position = vec4(x * screen.x + screen.z, screen.w - y * screen.y, 1.0 - 2.0 * (near - span.x) / span.y, 1.0);
  vec3 m = e / b.xyz;
  vNormal = vec3(m.x * k - m.y * s, m.x * s + m.y * k, m.z);
  vColor = mix(c.rgb, c.rgb * d.rgb, min(1.0, c.a));
  vAlpha = d.a;
}`;
const SHAPE_FRAGMENT = `
precision mediump float;
varying vec3 vColor; varying vec3 vNormal; varying float vAlpha;
uniform vec3 sky; uniform vec3 shade;
void main() {
  vec3 n = normalize(vNormal);
  float lit = max(0.0, dot(n, vec3(-0.3, 0.12, 0.946)));
  float facing = max(0.0, dot(n, vec3(0.0, ${RISE}, ${GROUND})));
  vec3 light = mix(shade, sky, 0.5 + 0.5 * n.z) * (0.62 + 0.44 * lit);
  float shine = pow(max(0.0, dot(n, vec3(-0.16, 0.33, 0.93))), 26.0) * 0.13;
  float edge = pow(1.0 - facing, 3.0) * 0.16;
  vec3 color = vColor * light * (1.0 - edge) + shine;
  gl_FragColor = vec4(color * vAlpha, vAlpha);
}`;
const PICTURE_VERTEX = `
attribute vec2 p;
attribute vec4 a; attribute vec4 b; attribute vec4 d;
uniform vec4 screen;
varying vec2 vUv; varying vec4 vTint;
void main() {
  vec2 q = p * a.zw;
  float flat_ = step(10.0, b.w);
  float turn = b.w - flat_ * 20.0;
  float s = sin(turn), k = cos(turn);
  vec2 g = vec2(q.x * k - q.y * s, q.x * s + q.y * k);
  g.y *= mix(1.0, ${GROUND}, flat_);
  gl_Position = vec4((a.x + g.x) * screen.x + screen.z, screen.w - (a.y + g.y) * screen.y, 0.0, 1.0);
  vUv = mix(b.xy, b.xy + vec2(b.z, d.w), p + 0.5);
  vTint = vec4(d.xyz, 1.0);
}`;
const PICTURE_FRAGMENT = `
precision mediump float;
varying vec2 vUv; varying vec4 vTint;
uniform sampler2D image;
void main() {
  gl_FragColor = texture2D(image, vUv) * vTint.x * vec4(vec3(vTint.y), 1.0);
}`;

// The same walk worked out in JavaScript, for one point (or, with `turnOnly`, one direction) of a limb.
export function walkPoint([x, y, z], paint, step, stride, turnOnly = false) {
  if (stride < 0 && paint > 1.5) {
    const way = paint % 2 ? -1 : 1;
    const arm = paint >= LIMB.ARM;
    const turn = Math.min(1, -stride) * way * (arm ? 2.5 + 0.3 * Math.sin((step + 0.12 * way) * 2 * Math.PI) : 0.3);
    const joint = turnOnly ? [0, 0] : [way * (arm ? 6.2 : 3.4), arm ? SHOULDER : HIP];
    const [across, up] = [y - joint[0], (z - joint[1]) * (arm && !turnOnly ? 1 - 0.5 * stride : 1)];
    return [x, joint[0] + across * Math.cos(turn) - up * Math.sin(turn), joint[1] + across * Math.sin(turn) + up * Math.cos(turn)];
  }
  if (!(stride > 0)) return [x, y, z];
  const effort = Math.min(1, stride / 3);
  if (paint > 1.5) {
    const t = (step + (paint % 2) / 2) % 1;
    const leg = paint < LIMB.ARM;
    const back = Math.max(0, (t - STAND) / (1 - STAND));
    const reach = t < STAND ? 1 - (2 * t) / STAND : -Math.cos(back * Math.PI);
    const turn = leg ? Math.asin(Math.max(-0.95, Math.min(0.95, (reach * stride) / HIP))) : -1.25 * effort * Math.cos((t + 0.1) * 2 * Math.PI);
    const [s, k] = [Math.sin(turn), Math.cos(turn)];
    if (turnOnly) return [x * k - z * s, y, x * s + z * k];
    const joint = leg ? HIP : SHOULDER;
    const down = (z - joint) * (leg ? 1 - 0.3 * effort * Math.sin(back * Math.PI) : 1);
    [x, z] = [x * k - down * s, joint + x * s + down * k];
  }
  if (turnOnly) return [x, y, z];
  y += effort * 0.045 * z * Math.cos((step - STAND / 2) * 2 * Math.PI);
  return [x, y, z - effort * 0.7 * Math.cos((step - STAND / 2) * 4 * Math.PI)];
}

const FLOATS = 14;

function buildProgram(gl, vertex, fragment, names) {
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  names.forEach((name, i) => gl.bindAttribLocation(program, i, name));
  gl.linkProgram(program);
  return program;
}

class Batch {
  constructor() {
    this.data = new Float32Array(FLOATS * 64);
    this.count = 0;
  }

  add(...values) {
    const at = this.count * FLOATS;
    if (at + FLOATS > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    for (let i = 0; i < FLOATS; i++) this.data[at + i] = values[i];
    this.count++;
  }
}

// The small pictures lie on two textures, the many little ones on the first and the few large ones on the second, so that
// neither ever has to be cleared to make room for the other kind.
const PAGES = [{ wide: 2048, high: 1024, most: 0.6 }, { wide: 2048, high: 2048, most: 0.8 }];
const LARGE = 180;
const NOTHING = { page: null };

export class Stage {
  constructor(canvas, shapes, { clear = false } = {}) {
    this.clear = clear;
    const options = { alpha: clear, antialias: true, depth: true, powerPreference: 'high-performance' };
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl', options) ?? canvas.getContext('experimental-webgl', options);
    if (!this.gl) throw new Error('WebGL is not available');
    this.shapes = shapes;
    canvas.addEventListener?.('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener?.('webglcontextrestored', () => {
      this.lost = false;
      this.prepare();
      this.onRestore?.();
    });
    this.prepare();
  }

  prepare() {
    const { gl } = this;
    this.instancing = gl.getExtension('ANGLE_instanced_arrays');
    this.shapeProgram = buildProgram(gl, SHAPE_VERTEX, SHAPE_FRAGMENT, ['p', 'n', 'c', 'a', 'b', 'd', 'w']);
    this.pictureProgram = buildProgram(gl, PICTURE_VERTEX, PICTURE_FRAGMENT, ['p', '', '', 'a', 'b', 'd'].map((name, i) => name || `unused${i}`));
    this.where = {
      shapeScreen: gl.getUniformLocation(this.shapeProgram, 'screen'), span: gl.getUniformLocation(this.shapeProgram, 'span'),
      sky: gl.getUniformLocation(this.shapeProgram, 'sky'), shade: gl.getUniformLocation(this.shapeProgram, 'shade'),
      pictureScreen: gl.getUniformLocation(this.pictureProgram, 'screen'), image: gl.getUniformLocation(this.pictureProgram, 'image'),
    };
    this.meshes = {};
    for (const [name, { vertices, indices }] of Object.entries(this.shapes)) {
      const vertexBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
      const indexBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
      this.meshes[name] = { vertexBuffer, indexBuffer, size: indices.length, instances: gl.createBuffer(), batch: new Batch() };
    }
    this.quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
    this.layers = { ground: { batch: new Batch(), buffer: gl.createBuffer(), runs: [] }, top: { batch: new Batch(), buffer: gl.createBuffer(), runs: [] }, back: { batch: new Batch(), buffer: gl.createBuffer(), runs: [] } };
    this.backdrop = this.newTexture();
    this.others = {};
    this.scenery = null;
    this.offset = 0;
    this.camera = null;
    this.pages = PAGES.map((size) => ({ ...size, texture: this.newTexture() }));
    this.sheets = new Map();
    this.laid = [];
    // How many pixels of new pictures may be painted right now; see `sparingly`.
    this.sparing = Infinity;
    this.clearPictures();
  }

  // Draws something out of sight to have its pictures ready, but paints only a few of them: about `pixels` and
  // at least one. True once none was left out.
  sparingly(pixels, draw) {
    this.sparing = pixels;
    this.postponed = false;
    draw();
    this.sparing = Infinity;
    return !this.postponed;
  }

  newTexture() {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  }

  clearPictures() {
    this.pictures = new Map();
    for (const page of this.pages) this.clearPage(page);
  }

  clearPage(page) {
    const { gl } = this;
    for (const [key, entry] of this.pictures) if (entry.page === page) this.pictures.delete(key);
    Object.assign(page, { shelf: { x: 1, y: 1, tall: 0 }, full: false, age: 0 });
    gl.bindTexture(gl.TEXTURE_2D, page.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, page.wide, page.high, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  resize(width, height, ratio) {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.clearPictures();
  }

  // What the camera sees: where it looks and how close it is. Without one the stage is shown as it is.
  view() {
    const { x, y, zoom } = this.camera ?? { x: this.width / 2, y: this.height / 2, zoom: 1 };
    const [across, down] = [(2 / this.width) * zoom, (2 / this.height) * zoom];
    return [across, down, -x * across, y * down];
  }

  // A backdrop with a name lies beside the main one: `scenery` lists what is in view and where, the main one without a name.
  setBackdrop(canvas, name) {
    const { gl } = this;
    if (name) this.others[name] ??= this.newTexture();
    gl.bindTexture(gl.TEXTURE_2D, name ? this.others[name] : this.backdrop);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  // Big pictures can also come in strips, so that no single frame has to wait for a whole one: these make the room, and
  // `strip` puts one in, `y` pixels down.
  openBackdrop(name, width, height) {
    return this.makeRoom((this.others[name] ??= this.newTexture()), width, height);
  }

  // A sheet is a big picture with a texture of its own: the painted ground of one car park. Two can be out at once.
  openSheet(key, width, height) {
    if (!this.sheets.has(key)) this.sheets.set(key, this.newTexture());
    return this.makeRoom(this.sheets.get(key), width, height);
  }

  makeRoom(texture, width, height) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return texture;
  }

  strip(texture, canvas, y) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  dropSheet(key) {
    if (this.sheets.has(key)) this.gl.deleteTexture(this.sheets.get(key));
    this.sheets.delete(key);
  }

  // Lies on the backdrop, under everything else; x and y are its top left corner.
  // `from` and `to` are for laying down only a part of its width.
  drawSheet(key, x, y, width, height, alpha = 1, from = 0, to = 1) {
    if (this.sheets.has(key)) this.laid.push({ key, x: x + this.offset + (width * (from + to)) / 2, y: y + height / 2, width: width * (to - from), height, alpha, from, share: to - from });
  }

  // Throws the small pictures away before they fill their texture. Only between two frames: what a frame has laid down
  // already would show something else otherwise.
  tidy() {
    for (const page of this.pages) {
      page.age += 1;
      // What is needed at the same time comes back at once, so there is no use in doing this over and over.
      if (page.full || (page.shelf.y + page.shelf.tall > page.high * page.most && page.age > 600)) this.clearPage(page);
    }
  }

  // Pictures are painted once with the 2D canvas and kept in one big texture. One that is only out once at a time, like a
  // sign with another number on every level, names its `place`: the next one is painted over the last.
  picture(key, width, height, paint, detail = this.ratio, place = null) {
    let entry = this.pictures.get(place ?? key);
    if (entry && (!place || entry.key === key)) return entry;
    if (this.sparing <= 0) {
      this.postponed = true;
      return NOTHING;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(1024, Math.max(1, Math.ceil(width * detail)));
    canvas.height = Math.min(1024, Math.max(1, Math.ceil(height * detail)));
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.translate(width / 2, height / 2);
    paint(ctx);
    this.sparing -= canvas.width * canvas.height;
    const { gl } = this;
    const page = entry?.page ?? this.pages[canvas.height > LARGE ? 1 : 0];
    const { shelf, wide, high } = page;
    gl.bindTexture(gl.TEXTURE_2D, page.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (entry) {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, Math.round(entry.u * wide), Math.round(entry.v * high), gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      entry.key = key;
      return entry;
    }
    if (shelf.x + canvas.width + 1 > wide) Object.assign(shelf, { x: 1, y: shelf.y + shelf.tall + 1, tall: 0 });
    // `render` keeps enough room for every frame. Should it ever run out, one picture is missing once and none is wrong.
    if (shelf.y + canvas.height + 1 > high) {
      page.full = true;
      return NOTHING;
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, shelf.x, shelf.y, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    entry = { page, u: shelf.x / wide, v: shelf.y / high, du: canvas.width / wide, dv: canvas.height / high, width, height, key };
    shelf.x += canvas.width + 1;
    shelf.tall = Math.max(shelf.tall, canvas.height);
    this.pictures.set(place ?? key, entry);
    return entry;
  }

  // `flat` lays the picture on the ground, seen at the camera's angle.
  drawPicture(layer, entry, x, y, { scaleX = 1, scaleY = scaleX, turn = 0, alpha = 1, light = 1, flat = false } = {}) {
    if (!entry.page) return;
    const { batch, runs } = this.layers[layer];
    // One run for every stretch of pictures from the same page: they have to be laid down in this order.
    if (runs.at(-1)?.page === entry.page) runs.at(-1).count += 1;
    else runs.push({ page: entry.page, from: batch.count, count: 1 });
    batch.add(x + this.offset, y, entry.width * scaleX, entry.height * scaleY, entry.u, entry.v, entry.du, turn + (flat ? 20 : 0), alpha, light, 0, entry.dv, 0, 0);
  }

  drawShape(name, x, y, z, heading, sx, sy, sz, color, { tilt = 0, alpha = 1, step = 0, stride = 0 } = {}) {
    this.meshes[name].batch.add(x + this.offset, y, z, heading, sx, sy, sz, tilt, color[0], color[1], color[2], alpha, step, stride);
  }

  instanceAttributes(buffer, batch) {
    const { gl, instancing } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * FLOATS), gl.DYNAMIC_DRAW);
    this.pointAt(0);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(3 + i);
      instancing.vertexAttribDivisorANGLE(3 + i, 1);
    }
  }

  pointAt(first) {
    const { gl } = this;
    for (let i = 0; i < 4; i++) gl.vertexAttribPointer(3 + i, i < 3 ? 4 : 2, gl.FLOAT, false, FLOATS * 4, first * FLOATS * 4 + i * 16);
  }

  // Everything in a layer, from one texture, or from the pages its pictures lie on.
  drawLayer(layer, texture) {
    const { gl } = this;
    const { batch, buffer, runs } = this.layers[layer];
    if (!batch.count) return;
    gl.useProgram(this.pictureProgram);
    gl.uniform4f(this.where.pictureScreen, ...this.view());
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.where.image, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.disableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
    this.instanceAttributes(buffer, batch);
    for (const { page, from, count } of texture ? [{ from: 0, count: batch.count }] : runs) {
      gl.bindTexture(gl.TEXTURE_2D, texture ?? page.texture);
      if (from) this.pointAt(from);
      this.instancing.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    batch.count = runs.length = 0;
  }

  drawMesh(mesh) {
    const { gl } = this;
    if (!mesh.batch.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vertexBuffer);
    for (const [i, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, 40, offset);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indexBuffer);
    this.instanceAttributes(mesh.instances, mesh.batch);
    this.instancing.drawElementsInstancedANGLE(gl.TRIANGLES, mesh.size, gl.UNSIGNED_SHORT, 0, mesh.batch.count);
    mesh.batch.count = 0;
  }

  render({ sky, shade }) {
    const { gl } = this;
    if (this.lost) {
      for (const holder of [...Object.values(this.meshes), ...Object.values(this.layers)]) holder.batch.count = 0;
      for (const { runs } of Object.values(this.layers)) runs.length = 0;
      this.laid.length = 0;
      return;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!this.clear) {
      for (const { name, x, y, width, height } of this.scenery ?? [{ x: 0, y: 0, width: this.width, height: this.height }]) {
        if (name && !this.others[name]) continue;
        // A hair wider than it is, so that no gap shows between two of them.
        this.layers.back.batch.add(x + width / 2, y + height / 2, width + 0.8, height + 0.8, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0);
        this.drawLayer('back', name ? this.others[name] : this.backdrop);
      }
    }
    for (const { key, x, y, width, height, alpha, from, share } of this.laid) {
      if (!this.sheets.has(key)) continue;
      this.layers.back.batch.add(x, y, width, height, from, 0, share, 0, alpha, 1, 0, 1, 0, 0);
      this.drawLayer('back', this.sheets.get(key));
    }
    this.laid.length = 0;
    this.drawLayer('ground');

    gl.useProgram(this.shapeProgram);
    gl.uniform4f(this.where.shapeScreen, ...this.view());
    gl.uniform2f(this.where.span, (-300 / GROUND) * RISE, ((this.height * 2 + 900) / GROUND) * RISE);
    gl.uniform3f(this.where.sky, ...sky);
    gl.uniform3f(this.where.shade, ...shade);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    for (const [name, mesh] of Object.entries(this.meshes)) if (name !== 'ice') this.drawMesh(mesh);
    gl.enable(gl.BLEND);
    this.drawMesh(this.meshes.ice);
    gl.disable(gl.DEPTH_TEST);
    this.drawLayer('top');
    this.tidy();
  }
}
