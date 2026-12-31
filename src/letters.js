// Shapes that are drawn by hand for the celebration: the lettering and the outline of a star.

export const clamp = (v) => Math.max(0, Math.min(1, v));
export const smooth = (t) => t * t * (3 - 2 * t);
// Grows past its size and settles.
export const spring = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2);
export const wobble = (age, length = 260) => (age < 0 || age > length * 2 ? 0 : Math.exp(-age / (length * 0.34)) * Math.cos(age / (length * 0.13)));

// Drawn on squares of 100: every stroke is a round-ended line.
export const LETTERS = [
  { wide: 100, pen: 8.6, strokes: ['M13 12 L22 21', 'M8 38 H25 C25 47 14 51 14 57 C25 58 25 72 13 79', 'M7 87 C17 78 25 88 41 89 H93', 'M43 33 V11 H81 V33', 'M62 33 V22 H79', 'M36 77 V41 H88 V70 C88 76 85 78 79 77', 'M50 53 H74 V69 H50 Z'] },
  { wide: 100, pen: 6.6, strokes: ['M9 93 V8 H42 V34 H11', 'M11 21 H40', 'M91 8 V84 C91 92 87 94 79 92', 'M91 8 H58 V34 H89', 'M60 21 H89', 'M37 41 L28 50 H37 L28 60 H40', 'M63 41 L54 50 H63 L54 60 H68', 'M27 67 V80 H42 M42 66 V80 C42 88 38 92 31 94', 'M73 67 V80 H58 M58 66 V95'] },
  { wide: 46, pen: 15, strokes: ['M23 12 L22.4 62', 'M22.5 86 V86.5'] },
];

export function paintLetter(ctx, { wide, pen, strokes }, scale) {
  ctx.scale(scale, scale);
  ctx.translate(-wide / 2, -50);
  ctx.lineCap = ctx.lineJoin = 'round';
  const paths = strokes.map((d) => new Path2D(d));
  const line = (style, width, dy = 0) => {
    ctx.save();
    ctx.translate(0, dy);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    for (const path of paths) ctx.stroke(path);
    ctx.restore();
  };
  const down = (...colors) => {
    const fill = ctx.createLinearGradient(0, 0, 0, 100);
    colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
    return fill;
  };
  line('rgba(12,26,80,.16)', pen + 22, 9);
  line('rgba(12,26,80,.2)', pen + 18, 8);
  line('#0b3a97', pen + 17, 4.6);
  line(down('#3f97ff', '#1c6be2'), pen + 17);
  line('#fff', pen + 5.6);
  line('#b95f00', pen + 0.8, 1.3);
  line(down('#ffea7a', '#ffc524', '#ff9c14'), pen);
  // Light along the upper side of every stroke.
  line('rgba(255,255,255,.62)', pen * 0.2, -pen * 0.23);
}

export function starPath(ctx, r, notch = 0.56) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const far = r * (i % 2 ? notch : 1);
    ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * far, Math.sin(a) * far);
  }
  ctx.closePath();
}
