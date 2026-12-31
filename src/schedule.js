// Which kind of car park every level gets. Neighbours never share a kind, a hard level is followed by a calm one, and
// each new kind first comes in an easy level.
import { createRng, mixSeed } from './rng.js';

export const FIRST_SEEN = { outline: 6, belt: 8, streets: 12, garden: 16, lanes: 19, carousel: 27, train: 34, belts: 41, lift: 49 };
// Kinds that are planned for but not in the game yet. Their levels borrow another kind until then, so that nothing else
// moves when they come.
export const COMING = [];
// The calm levels go through these one after the other.
export const PICTURES = ['heart', 'star', 'tree', 'cat', 'fish', 'clover', 'house', 'bear', 'crown', 'diamond', 'mushroom', 'butterfly'];

const OPENING = `
  block block block block block outline block belt outline block
  outline streets belt outline block garden belt streets lanes block
  outline lanes block streets belt outline carousel garden lanes belt
  outline streets carousel train block outline lanes carousel garden belt
  belts streets train lanes block outline garden carousel lift belts
`.trim().split(/\s+/);
const VARIED = ['streets', 'garden', 'lanes', 'carousel', 'train', 'lift'];

// Ten levels from the fifty-first on: 1 and 6 are calm pictures, 5 and 10 the big piles, the others take turns.
function decade(index) {
  const turns = createRng(mixSeed(index, 0x10d)).shuffle(VARIED.slice());
  const [pile, end] = [['block', 'belt'], ['belts', 'block'], ['belt', 'belts']][index % 3];
  return ['outline', ...turns.slice(0, 3), pile, 'outline', ...turns.slice(3), end];
}

const wished = (level) => (level <= OPENING.length ? OPENING[level - 1] : decade(Math.floor((level - 1) / 10))[(level - 1) % 10]);

export function kindOf(level) {
  const wish = wished(level);
  if (!COMING.includes(wish)) return wish;
  // Borrow what neither neighbour has. Two borrowers in a row take from different ends of the list.
  const around = [level > 1 ? wished(level - 1) : null, wished(level + 1)];
  const choices = (level % 2 ? ['belt', 'streets', 'lanes', 'garden'] : ['block', 'garden', 'streets', 'lanes']).filter((kind) => level > (FIRST_SEEN[kind] ?? 0) && !around.includes(kind));
  return choices[0];
}

export const pictureOf = (level) => {
  let count = 0;
  if (level <= OPENING.length) for (let i = 0; i < level - 1; i++) count += OPENING[i] === 'outline';
  else count = OPENING.filter((kind) => kind === 'outline').length + Math.floor((level - OPENING.length - 1) / 10) * 2 + ((level - 1) % 10 > 4 ? 1 : 0);
  return PICTURES[count % PICTURES.length];
};

// The kind of a level that has been laid out already.
export const kindIn = ({ lot, belt }) => (lot ? (lot.round ? 'garden' : lot.kind === 'outline' && lot.lines[1] ? 'ring' : lot.kind) : belt ? 'belt' : 'block');

// Under which name a kind is remembered once it has been won. The garden first came without its road, as 'garden'.
export const metAs = (kind) => (kind === 'garden' ? 'round' : kind);

// Whoever is already past the level that introduces a kind meets it in an easy version once.
export const needsGentle = (level, met) => {
  const kind = kindOf(level);
  return ![...'block belt outline'.split(' ')].includes(kind) && level > FIRST_SEEN[kind] && !met[metAs(kind)];
};

export const isFirst = (level) => level !== FIRST_SEEN.belt && level !== FIRST_SEEN.outline && Object.entries(FIRST_SEEN).some(([kind, first]) => first === level && kindOf(level) === kind);
