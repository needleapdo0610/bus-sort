import { generateLevel, levelSpec } from './generator.js';

self.onmessage = ({ data }) => {
  const { number, gentle } = data;
  try {
    self.postMessage({ number, level: generateLevel(number, levelSpec(number, { gentle })) });
  } catch (error) {
    self.postMessage({ number, error: String(error) });
  }
};
