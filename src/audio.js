let context = null;
let enabled = true;

export function setSoundEnabled(value) {
  enabled = value;
}

export function unlockAudio() {
  const AudioContextClass = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioContextClass) return;
  context ??= new AudioContextClass();
  if (context.state !== 'running') context.resume().catch(() => {});
}

function tone({ from, to = from, length = 0.1, type = 'sine', volume = 0.12, delay = 0 }) {
  if (!enabled || context?.state !== 'running') return;
  const start = context.currentTime + delay;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start(start);
  oscillator.stop(start + length);
}

let lastBoard = 0;
export const sounds = {
  drive: () => tone({ from: 170, to: 340, length: 0.22, type: 'triangle', volume: 0.16 }),
  bump: () => tone({ from: 130, to: 60, length: 0.14, type: 'square', volume: 0.1 }),
  board(progress) {
    const now = performance.now();
    if (now - lastBoard < 55) return;
    lastBoard = now;
    tone({ from: 480 + 420 * progress, length: 0.06, volume: 0.07 });
  },
  full(combo) {
    const lift = 2 ** (Math.min(combo - 1, 7) / 6);
    [660, 880, 1320].slice(0, combo > 1 ? 3 : 2).forEach((from, i) => tone({ from: from * lift, length: 0.14, delay: i * 0.07 }));
  },
  tool: () => tone({ from: 420, to: 840, length: 0.2, type: 'triangle' }),
  win() {
    [523, 659, 784, 1047].forEach((from, i) => tone({ from, length: 0.25, delay: i * 0.11 }));
    [523, 659, 784, 1047].forEach((from) => tone({ from, length: 0.9, delay: 0.5, type: 'triangle', volume: 0.06 }));
  },
  star: (index, delay) => [1047, 1319, 1568].slice(index, index + 1).forEach((from) => {
    tone({ from, length: 0.3, delay, volume: 0.14 });
    tone({ from: from * 2, length: 0.2, delay: delay + 0.05, volume: 0.05 });
  }),
  stuck: () => [330, 262].forEach((from, i) => tone({ from, length: 0.28, delay: i * 0.18, type: 'triangle' })),
};
