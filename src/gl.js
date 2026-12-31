// A small WebGL layer: solid shapes drawn many times at once, and flat pictures. Everything is seen by one fixed camera
// that looks down at an angle, so a spot on the ground keeps its screen position and height only moves things up.
export const GROUND = 0.78;
export const RISE = 0.626;

const SHAPE_VERTEX = `
attribute vec3 p; attribute vec3 n; attribute vec4 c;
attribute vec4 a; attribute vec4 b; attribute vec4 d;
uniform vec4 screen; uniform vec2 span;
varying vec3 vColor; varying vec3 vNormal; varying float vAlpha;
void main() {
  vec3 q = p * b.xyz;
  q.x += b.w * q.z;
  float s = sin(a.w), k = cos(a.w);
  vec2 g = vec2(q.x * k - q.y * s, q.x * s + q.y * k);
  float up = a.z + q.z;
  float x = a.x + g.x;
  float y = a.y + g.y * ${GROUND} - up * ${RISE};
  float near = (a.y / ${GROUND} + g.y) * ${RISE} + up * ${GROUND};
  gl_Position = vec4(x * screen.x - 1.0, 1.0 - y * screen.y, 1.0 - 2.0 * (near - span.x) / span.y, 1.0);
  vec3 m = n / b.xyz;
  vNormal = vec3(m.x * k - m.y * s, m.x * s + m.y * k, m.z);
  vColor = mix(c.rgb, c.rgb * d.rgb, c.a);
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
  gl_Position = vec4((a.x + g.x) * screen.x - 1.0, 1.0 - (a.y + g.y) * screen.y, 0.0, 1.0);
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

const FLOATS = 12;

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

const ATLAS = 2048;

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
    this.shapeProgram = buildProgram(gl, SHAPE_VERTEX, SHAPE_FRAGMENT, ['p', 'n', 'c', 'a', 'b', 'd']);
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
    this.layers = { ground: { batch: new Batch(), buffer: gl.createBuffer() }, top: { batch: new Batch(), buffer: gl.createBuffer() }, back: { batch: new Batch(), buffer: gl.createBuffer() } };
    this.backdrop = this.newTexture();
    this.atlas = this.newTexture();
    this.clearPictures();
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
    const { gl } = this;
    this.pictures = new Map();
    this.shelf = { x: 1, y: 1, tall: 0 };
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ATLAS, ATLAS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  resize(width, height, ratio) {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.clearPictures();
  }

  setBackdrop(canvas) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.backdrop);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  // Pictures are painted once with the 2D canvas and kept in one big texture.
  picture(key, width, height, paint, detail = this.ratio) {
    let entry = this.pictures.get(key);
    if (entry) return entry;
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(ATLAS / 2, Math.max(1, Math.ceil(width * detail)));
    canvas.height = Math.min(ATLAS / 2, Math.max(1, Math.ceil(height * detail)));
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.translate(width / 2, height / 2);
    paint(ctx);
    const { shelf } = this;
    if (shelf.x + canvas.width + 1 > ATLAS) Object.assign(shelf, { x: 1, y: shelf.y + shelf.tall + 1, tall: 0 });
    if (shelf.y + canvas.height + 1 > ATLAS) {
      this.clearPictures();
      return this.picture(key, width, height, paint, detail);
    }
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, this.shelf.x, this.shelf.y, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    entry = { u: this.shelf.x / ATLAS, v: this.shelf.y / ATLAS, du: canvas.width / ATLAS, dv: canvas.height / ATLAS, width, height };
    this.shelf.x += canvas.width + 1;
    this.shelf.tall = Math.max(this.shelf.tall, canvas.height);
    this.pictures.set(key, entry);
    return entry;
  }

  // `flat` lays the picture on the ground, seen at the camera's angle.
  drawPicture(layer, entry, x, y, { scaleX = 1, scaleY = scaleX, turn = 0, alpha = 1, light = 1, flat = false } = {}) {
    this.layers[layer].batch.add(x, y, entry.width * scaleX, entry.height * scaleY, entry.u, entry.v, entry.du, turn + (flat ? 20 : 0), alpha, light, 0, entry.dv);
  }

  drawShape(name, x, y, z, heading, sx, sy, sz, color, { tilt = 0, alpha = 1 } = {}) {
    this.meshes[name].batch.add(x, y, z, heading, sx, sy, sz, tilt, color[0], color[1], color[2], alpha);
  }

  instanceAttributes(buffer, batch) {
    const { gl, instancing } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * FLOATS), gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(3 + i);
      gl.vertexAttribPointer(3 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      instancing.vertexAttribDivisorANGLE(3 + i, 1);
    }
  }

  drawLayer(layer, texture) {
    const { gl } = this;
    const { batch, buffer } = this.layers[layer];
    if (!batch.count) return;
    gl.useProgram(this.pictureProgram);
    gl.uniform4f(this.where.pictureScreen, 2 / this.width, 2 / this.height, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.where.image, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.disableVertexAttribArray(1);
    gl.disableVertexAttribArray(2);
    this.instanceAttributes(buffer, batch);
    this.instancing.drawArraysInstancedANGLE(gl.TRIANGLE_STRIP, 0, 4, batch.count);
    batch.count = 0;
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
      return;
    }
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!this.clear) {
      this.layers.back.batch.add(this.width / 2, this.height / 2, this.width, this.height, 0, 0, 1, 0, 1, 1, 0, 1);
      this.drawLayer('back', this.backdrop);
    }
    this.drawLayer('ground', this.atlas);

    gl.useProgram(this.shapeProgram);
    gl.uniform4f(this.where.shapeScreen, 2 / this.width, 2 / this.height, 0, 0);
    gl.uniform2f(this.where.span, (-300 / GROUND) * RISE, ((this.height + 700) / GROUND) * RISE);
    gl.uniform3f(this.where.sky, ...sky);
    gl.uniform3f(this.where.shade, ...shade);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    for (const [name, mesh] of Object.entries(this.meshes)) if (name !== 'ice') this.drawMesh(mesh);
    gl.enable(gl.BLEND);
    this.drawMesh(this.meshes.ice);
    gl.disable(gl.DEPTH_TEST);
    this.drawLayer('top', this.atlas);
  }
}
