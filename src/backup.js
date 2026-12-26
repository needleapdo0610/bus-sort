import { LAST_LEVEL } from './screens.js';

const FORMAT = /progress=(\d{1,5})((?:\.\d{1,4}-[1-3]+)*)(?![\w.-])/;

export function encodeProgress({ frontier, stars }) {
  const runs = [];
  let previous = NaN;
  for (const number of Object.keys(stars).map(Number).filter((n) => n <= LAST_LEVEL).sort((a, b) => a - b)) {
    if (number !== previous + 1) runs.push(`.${number}-`);
    runs[runs.length - 1] += stars[number];
    previous = number;
  }
  return `progress=${Math.min(frontier, LAST_LEVEL + 1)}${runs.join('')}`;
}

export function decodeProgress(text) {
  const match = FORMAT.exec(text ?? '');
  if (!match) return null;
  const stars = {};
  for (const run of match[2].split('.').slice(1)) {
    const [first, results] = run.split('-');
    [...results].forEach((result, i) => (stars[Number(first) + i] = Number(result)));
  }
  const frontier = Number(match[1]);
  const inRange = [frontier - 1, ...Object.keys(stars).map(Number)].every((number) => number <= LAST_LEVEL);
  return frontier >= 1 && inRange && !stars[0] ? { frontier, stars } : null;
}

export function mergeProgress(store, { frontier, stars }) {
  store.frontier = Math.max(store.frontier, frontier);
  for (const [number, count] of Object.entries(stars)) store.stars[number] = Math.max(store.stars[number] ?? 0, count);
  while (store.stars[store.frontier]) store.frontier += 1;
}

export function progressLink(store) {
  return `${new URL('./', document.baseURI).href}#${encodeProgress(store)}`;
}

const COOKIE_LIFE = 60 * 60 * 24 * 400;
const COOKIE_LIMIT = 3800;

// iOS gives every home screen icon its own empty storage, but copies Safari's cookies into it when the icon is added.
export function carryIntoIcon(store) {
  if (navigator.standalone !== false) return;
  const full = encodeProgress(store);
  const value = full.length <= COOKIE_LIMIT ? full : encodeProgress({ frontier: store.frontier, stars: {} });
  document.cookie = `${value}; path=${new URL('./', document.baseURI).pathname}; max-age=${COOKIE_LIFE}; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}`;
}

export const progressFromSafari = () => (navigator.standalone ? decodeProgress(document.cookie) : null);
