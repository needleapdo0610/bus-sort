import { parentPort, workerData } from 'node:worker_threads';
import { generateLevel } from '../src/generator.js';

if (parentPort && workerData) {
  const { offset, step, count } = workerData;
  const levels = [];
  for (let number = offset + 1; number <= count; number += step) levels.push(generateLevel(number));
  parentPort.postMessage(levels);
}
