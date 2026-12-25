import { generateLevel } from './generator.js';

self.onmessage = ({ data }) => {
  try {
    self.postMessage({ number: data, level: generateLevel(data) });
  } catch (error) {
    self.postMessage({ number: data, error: String(error) });
  }
};
