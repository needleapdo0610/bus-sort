import test from 'node:test';
import assert from 'node:assert/strict';
import { SIGHTS, sightOf } from '../src/street.js';

test('the road to the next stop never looks the same twice in a row, and shows everything it has', () => {
  for (let number = 1; number < 9999; number++) assert.notEqual(sightOf(number), sightOf(number + 1), `after level ${number}`);
  for (let block = 0; block < 200; block++) {
    assert.equal(new Set(SIGHTS.map((_, i) => sightOf(block * SIGHTS.length + i))).size, SIGHTS.length, `block ${block}`);
  }
  const orders = new Set(Array.from({ length: 20 }, (_, block) => SIGHTS.map((_, i) => sightOf(block * SIGHTS.length + i)).join()));
  assert.ok(orders.size > 15, `only ${orders.size} different orders`);
});
