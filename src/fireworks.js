import { PALETTE } from './art.js';
import { portraits } from './portrait.js';

const BURST_LIFE = 950;
const BURST_GAP = 330;
const SHOW_TIME = 9000;
const CROWD = [5, 6, 3];

export function celebrate(canvas) {
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  const { clientWidth: width, clientHeight: height } = canvas;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  const ctx = canvas.getContext('2d');
  let crowd = [];
  try {
    crowd = portraits(CROWD, Math.round(150 * ratio));
  } catch {
    // The fireworks go on without the dancers.
  }
  const start = performance.now();
  let bursts = [];
  let nextBurst = 0;

  const drawBurst = ({ x, y, born, reach, petals }, now) => {
    const t = (now - born) / BURST_LIFE;
    const spread = 1 - (1 - t) ** 3;
    if (t < 0.18) {
      ctx.globalAlpha = 0.55 * (1 - t / 0.18);
      ctx.fillStyle = '#fff2c0';
      ctx.beginPath();
      ctx.arc(x, y, reach * (0.3 + t * 2), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = Math.min(1, (1 - t) * 2);
    ctx.lineCap = 'round';
    for (const { angle, far, color, thick } of petals) {
      const tip = reach * far * spread;
      const tail = tip * (0.35 + 0.6 * t);
      const drop = 26 * t * t;
      ctx.strokeStyle = PALETTE[color].person;
      ctx.lineWidth = thick * (1 - t * 0.7);
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(angle) * tail, y + Math.sin(angle) * tail + drop);
      ctx.lineTo(x + Math.cos(angle) * tip, y + Math.sin(angle) * tip + drop);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  const frame = (now) => {
    const elapsed = now - start;
    if (!canvas.offsetParent || elapsed > SHOW_TIME + BURST_LIFE) return;
    if (elapsed >= nextBurst && elapsed < SHOW_TIME) {
      nextBurst = elapsed + BURST_GAP * (0.6 + Math.random() * 0.8);
      bursts.push({
        x: width * (0.08 + Math.random() * 0.84), y: height * (0.06 + Math.random() * 0.6), born: now, reach: 70 + Math.random() * 60,
        petals: Array.from({ length: 16 }, (_, i) => ({
          angle: (i / 16) * Math.PI * 2 + Math.random() * 0.2, far: 0.6 + Math.random() * 0.4, color: Math.floor(Math.random() * 10), thick: i % 3 ? 5 : 2.5,
        })),
      });
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    bursts = bursts.filter((burst) => now - burst.born < BURST_LIFE);
    for (const burst of bursts) drawBurst(burst, now);
    crowd.forEach((dancer, i) => {
      const beat = elapsed / 230 + i * 1.1;
      const size = i === 1 ? 130 : 100;
      ctx.save();
      ctx.translate(width / 2 + (i - 1) * 84, height * 0.27 - Math.abs(Math.sin(beat)) * 26 + (i === 1 ? 0 : 14));
      ctx.rotate(Math.sin(beat) * 0.1);
      ctx.drawImage(dancer, -size / 2, -size * 0.75, size, size * 1.5);
      ctx.restore();
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
