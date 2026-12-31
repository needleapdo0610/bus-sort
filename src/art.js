// The colors of buses and passengers, and the flat pictures drawn over the solid scene.
const paint = (bus, person, tag, dark) => ({ bus, person, tag, dark });
export const PALETTE = [
  paint('#e8152c', '#ff2f3d', '#d92338', '#7d1120'),
  paint('#0f6bf0', '#1b9bff', '#1f73dc', '#0f3179'),
  paint('#f2aa14', '#ffd400', '#d99a00', '#7a4f00'),
  paint('#35d81c', '#52f52a', '#37b31d', '#1b5f0b'),
  paint('#6b1cc9', '#ac37ee', '#7c2fcf', '#3f0f78'),
  paint('#fb6a17', '#ff9a37', '#ef8a35', '#823700'),
  paint('#ee1f9c', '#ff62c0', '#dc3199', '#85206a'),
  paint('#16dfe2', '#3cf7ef', '#12a9b1', '#04575f'),
  paint('#5a1d12', '#93502f', '#804d3f', '#3a150c'),
  paint('#a98be4', '#d6c1f8', '#b9a2e4', '#5d4a94'),
  paint('#0c5a4b', '#1f8f75', '#248270', '#053a30'),
  paint('#eae6dc', '#f7f3ea', '#a7a99f', '#5d5f58'),
];
const colorCache = new Map();
export function rgbOf(hex) {
  let color = colorCache.get(hex);
  if (!color) colorCache.set(hex, (color = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)));
  return color;
}

const PAIR_COLORS = ['#ffd23f', '#dfe8f5', '#ffa264'];
const INK = '#27304a';
const FONT = 'ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif';

function fillRound(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillCircle(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function write(ctx, text, size, fill, outline, wide, y = 0) {
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = wide;
    ctx.strokeText(text, 0, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, y);
}

export const paintQuestion = (ctx, size) => write(ctx, '?', size, '#fff', '#3c4460', size * 0.24, size * 0.05);

export function paintCount(ctx, number, r, fill) {
  fillCircle(ctx, 0, 1.4, r, 'rgba(20,25,45,.35)');
  fillCircle(ctx, 0, 0, r, '#fff');
  fillCircle(ctx, 0, 0, r * 0.8, fill);
  write(ctx, String(number), r * 1.2, '#fff', null, 0, r * 0.07);
}

// The mark on a bus that will leave the belt by itself.
export function paintNoted(ctx, r) {
  fillCircle(ctx, 0, 1.2, r, 'rgba(20,25,45,.35)');
  fillCircle(ctx, 0, 0, r, '#fff');
  fillCircle(ctx, 0, 0, r * 0.82, '#35bf2e');
  ctx.beginPath();
  ctx.moveTo(-r * 0.4, r * 0.02);
  ctx.lineTo(-r * 0.08, r * 0.34);
  ctx.lineTo(r * 0.42, -r * 0.3);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = r * 0.26;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke();
}

export const paintTag = (ctx, { tag }, u) => fillRound(ctx, -23 * u, -13.5 * u, 46 * u, 27 * u, 8.5 * u, tag);

const SEATS_SIZE = 21;
// One digit of the number of free seats: with `edge` only the dark line around it, otherwise the digit itself.
export function paintSeatDigit(ctx, digit, edge, u) {
  if (edge) write(ctx, digit, SEATS_SIZE * u, edge, edge, 3.4 * u, 1 * u);
  else write(ctx, digit, SEATS_SIZE * u, '#fff', null, 0, 1 * u);
}

export function seatDigitWidth(ctx, digit) {
  ctx.font = `900 ${SEATS_SIZE}px ${FONT}`;
  return ctx.measureText(digit).width;
}

const BAYS = {
  light: { fill: '#59627f', line: '#a3addb', spare: '#565e7c', dash: '#23273f' },
  dark: { fill: '#262a41', line: '#737da8', spare: '#282c45', dash: '#0e1020' },
};

export function paintPlus(ctx, { w, h, u, spare, theme }) {
  const look = BAYS[theme] ?? BAYS.light;
  fillRound(ctx, -w / 2, -h / 2, w, h, 9 * u, spare ? look.spare : look.fill);
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 9 * u);
  ctx.strokeStyle = spare ? look.dash : look.line;
  ctx.lineWidth = 2 * u;
  if (spare) ctx.setLineDash([12 * u, 5 * u]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!spare) return;
  ctx.rotate((15 * Math.PI) / 180);
  ctx.lineCap = 'round';
  for (const [color, wide, dy] of [['#17351d', 10.5, 1], ['#59ea52', 6.4, 0]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = wide * u;
    ctx.beginPath();
    ctx.moveTo(-7.5 * u, dy * u);
    ctx.lineTo(7.5 * u, dy * u);
    ctx.moveTo(0, (dy - 7.5) * u);
    ctx.lineTo(0, (dy + 7.5) * u);
    ctx.stroke();
  }
}

export function paintVip(ctx, { w, h, u }) {
  fillRound(ctx, -w / 2, -h / 2, w, h, 9 * u, '#8f7d06');
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 9 * u);
  ctx.strokeStyle = '#e6c30f';
  ctx.lineWidth = 2.4 * u;
  ctx.stroke();
  ctx.rotate(Math.PI / 2);
  write(ctx, 'VIP', 22 * u, '#e9a51c');
}

export function paintBadge(ctx, kind, pair, r) {
  fillCircle(ctx, 0, 1.2, r, 'rgba(20,25,45,.35)');
  fillCircle(ctx, 0, 0, r, INK);
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.8, 0, Math.PI * 2);
  ctx.strokeStyle = ctx.fillStyle = PAIR_COLORS[pair];
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.lineWidth = r * 0.22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  if (kind === 'lock') {
    ctx.arc(0, -r * 0.14, r * 0.26, Math.PI, 0);
    ctx.stroke();
    fillRound(ctx, -r * 0.43, -r * 0.12, r * 0.86, r * 0.62, r * 0.14, PAIR_COLORS[pair]);
    fillCircle(ctx, 0, r * 0.17, r * 0.11, INK);
  } else {
    ctx.arc(-r * 0.28, 0, r * 0.23, 0, Math.PI * 2);
    ctx.moveTo(-r * 0.05, 0);
    ctx.lineTo(r * 0.55, 0);
    ctx.lineTo(r * 0.55, r * 0.26);
    ctx.moveTo(r * 0.28, 0);
    ctx.lineTo(r * 0.28, r * 0.2);
    ctx.stroke();
  }
}
