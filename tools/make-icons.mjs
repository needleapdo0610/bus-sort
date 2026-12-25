import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const inRoundRect = (x, y, [l, t, w, h, r]) => {
  const dx = Math.max(l + r - x, 0, x - (l + w - r));
  const dy = Math.max(t + r - y, 0, y - (t + h - r));
  return x >= l && x <= l + w && y >= t && y <= t + h && dx * dx + dy * dy <= r * r;
};
const inCircle = (x, y, [cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

const shapes = [
  [inRoundRect, [0, 62, 100, 38, 0], [93, 102, 115]],
  [inRoundRect, [14, 28, 72, 49, 10], [192, 138, 0]],
  [inRoundRect, [14, 24, 72, 47, 10], [255, 212, 59]],
  [inRoundRect, [21, 32, 15, 16, 3], [44, 62, 92]],
  [inRoundRect, [40, 32, 15, 16, 3], [44, 62, 92]],
  [inRoundRect, [59, 32, 20, 16, 3], [44, 62, 92]],
  ...[[28.5, [255, 90, 95]], [47.5, [59, 130, 255]], [69, [55, 194, 107]]].flatMap(([x, color]) => [
    [inCircle, [x, 40, 4.6], color],
    [inRoundRect, [x - 5, 43, 10, 5, 1], color],
  ]),
  [inRoundRect, [14, 55, 72, 5, 0], [255, 255, 255]],
  [inCircle, [31, 76, 9], [28, 37, 54]],
  [inCircle, [69, 76, 9], [28, 37, 54]],
  [inCircle, [31, 76, 4], [214, 221, 231]],
  [inCircle, [69, 76, 4], [214, 221, 231]],
];

function colorAt(x, y) {
  let color = [168, 214, 114];
  for (const [inside, args, fill] of shapes) if (inside(x, y, args)) color = fill;
  return color;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function png(size) {
  const samples = 4;
  const rows = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let s = 0; s < samples * samples; s++) {
        const px = ((x + ((s % samples) + 0.5) / samples) / size) * 100;
        const py = ((y + (Math.floor(s / samples) + 0.5) / samples) / size) * 100;
        colorAt(px, py).forEach((v, i) => (sum[i] += v));
      }
      sum.forEach((v, i) => (rows[y * (size * 3 + 1) + 1 + x * 3 + i] = Math.round(v / samples ** 2)));
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [180, 192, 512]) writeFileSync(new URL(`../icons/icon-${size}.png`, import.meta.url), png(size));
