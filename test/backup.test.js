import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeProgress, encodeProgress, mergeProgress } from '../src/backup.js';

test('progress survives a round trip', () => {
  const progress = { frontier: 501, stars: { 777: 1, ...Object.fromEntries(Array.from({ length: 500 }, (_, i) => [i + 1, (i % 3) + 1])) } };
  assert.deepEqual(decodeProgress(`https://example.test/#${encodeProgress(progress)}`), progress);
  assert.ok(encodeProgress(progress).length < 600);
  assert.deepEqual(decodeProgress(encodeProgress({ frontier: 1, stars: {} })), { frontier: 1, stars: {} });
});

test('damaged backups are refused', () => {
  for (const text of ['', null, 'hello', 'progress=0', 'progress=20000', 'progress=5.0-1', 'progress=5.9999-11', 'progress=5.3-9', 'progress=5.3-', 'progress=5.3-12x']) {
    assert.equal(decodeProgress(text), null, String(text));
  }
});

test('restoring never lowers a result', () => {
  const store = { frontier: 10, stars: { 1: 3, 2: 1 } };
  mergeProgress(store, { frontier: 4, stars: { 1: 1, 2: 2, 10: 1 } });
  assert.deepEqual(store, { frontier: 11, stars: { 1: 3, 2: 2, 10: 1 } });
});

test('a backup stays readable after playing past the last listed level', () => {
  const backup = decodeProgress(encodeProgress({ frontier: 10002, stars: { 9999: 3, 10000: 3, 10001: 2 } }));
  assert.deepEqual(backup, { frontier: 10000, stars: { 9999: 3 } });
});
