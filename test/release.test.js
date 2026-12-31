import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('the offline copy holds every file the game loads, and nothing that is missing', () => {
  const files = [...read('sw.js').match(/const FILES = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  for (const file of files) assert.ok(existsSync(new URL(file, root)), `${file} does not exist`);
  for (const file of readdirSync(new URL('src/', root))) assert.ok(files.includes(`src/${file}`), `src/${file} is not in sw.js`);
  for (const [, file] of read('index.html').matchAll(/(?:href|src)="([^"#]+)"/g)) assert.ok(files.includes(file), `${file} is not in sw.js`);
});

test('progress stays under the name it has always had', () => {
  assert.match(read('src/main.js'), /const SAVE_KEY = 'bus-sort-save-v1';/);
});
