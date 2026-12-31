// The solid parts of the special car parks.
import { Mesh } from './models.js';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

// The round flower bed in the middle of the turning table.
function hub() {
  const mesh = new Mesh();
  const ring = (r0, z0, r1, z1, color, up) => mesh.grid(1, 28, (a, b) => {
    const f = b * Math.PI * 2;
    const r = r0 + (r1 - r0) * a;
    return [[Math.cos(f) * r, Math.sin(f) * r, z0 + (z1 - z0) * a], up ? [0, 0, 1] : [Math.cos(f), Math.sin(f), 0.3], color, 0];
  });
  ring(7.4, 0, 7.4, 1.8, rgb('#d5dae6'), false);
  ring(7.4, 1.8, 6.2, 1.8, rgb('#ffffff'), true);
  ring(6.2, 1.8, 0, 1.8, rgb('#7fbf3a'), true);
  mesh.ball([0, 0, 3.4], [3.7, 3.7, 4.4], { color: rgb('#8fd13c'), paint: 0, rows: 7, columns: 12, tone: (h) => 0.7 + 0.35 * h });
  for (let i = 0; i < 6; i++) {
    const f = (i / 6) * Math.PI * 2;
    mesh.ball([Math.cos(f) * 5, Math.sin(f) * 5, 2.4], [0.95, 0.95, 0.9], { color: rgb(i % 2 ? '#ffd84d' : '#ff8fb8'), paint: 0, rows: 4, columns: 8 });
  }
  return mesh.done();
}

// The platform is one unit half wide and deep; its height is in car park units.
function platform() {
  const mesh = new Mesh();
  const slab = (x, y, z0, z1, color, side) => {
    const c = [[-x, -y], [x, -y], [x, y], [-x, y]];
    mesh.plate(c, z1, color);
    c.forEach((p, i) => {
      const q = c[(i + 1) % 4];
      const n = [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]][i];
      mesh.grid(1, 1, (a, b) => [[p[0] + (q[0] - p[0]) * b, p[1] + (q[1] - p[1]) * b, z0 + (z1 - z0) * a], n, side, 0]);
    });
  };
  slab(1, 1, 0, 2.2, rgb('#ffffff'), rgb('#5b62a8'));
  slab(0.955, 0.945, 2.2, 2.24, rgb('#6d77b4'), rgb('#6d77b4'));
  slab(0.93, 0.915, 2.24, 2.28, rgb('#aebbd6'), rgb('#aebbd6'));
  return mesh.done();
}

let shapes = null;
export const createLotShapes = () => (shapes ??= { hub: hub(), platform: platform() });
