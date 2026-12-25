import { STATUS } from './engine.js';

function colorsNeededNext(game) {
  const unserved = new Map();
  for (const color of game.ring) if (color >= 0) unserved.set(color, (unserved.get(color) ?? 0) + 1);
  for (const id of game.parked) unserved.delete(game.colors[id]);
  return [...unserved].sort((a, b) => b[1] - a[1]).map(([color]) => color);
}

function chooseGreedy(game, movable, rng) {
  if (rng.chance(0.1)) return rng.pick(movable);
  const needed = colorsNeededNext(game);
  let best = [];
  let bestRank = Infinity;
  for (const id of movable) {
    const rank = needed.indexOf(game.colors[id]);
    const score = rank < 0 ? needed.length : rank;
    if (score < bestRank) {
      bestRank = score;
      best = [];
    }
    if (score === bestRank) best.push(id);
  }
  return rng.pick(best);
}

export function playOut(start, rng, greedy) {
  const game = start.clone();
  game.settleTransit();
  game.boardAll();
  while (!game.isWon()) {
    if (!game.hasFreeSlot()) return false;
    const movable = game.movableCars();
    if (movable.length === 0) return false;
    const id = greedy ? chooseGreedy(game, movable, rng) : rng.pick(movable);
    game.dispatch(id);
    game.arrive(id);
    game.boardAll();
  }
  return true;
}

export function winRate(game, rng, runs, greedy) {
  let wins = 0;
  for (let i = 0; i < runs; i++) if (playOut(game, rng, greedy)) wins++;
  return wins / runs;
}

const SHUFFLE_ATTEMPTS = 60;
const PLAYOUTS_PER_ATTEMPT = 12;

export function shuffleCarColors(game, rng) {
  const waiting = game.status.flatMap((s, id) => (s <= STATUS.LOT ? [id] : []));
  const byType = {};
  for (const id of waiting) (byType[game.level.cars[id].type] ??= []).push(id);

  for (let attempt = 0; attempt < SHUFFLE_ATTEMPTS; attempt++) {
    const trial = game.clone();
    for (const ids of Object.values(byType)) {
      const colors = rng.shuffle(ids.map((id) => game.colors[id]));
      ids.forEach((id, i) => (trial.colors[id] = colors[i]));
    }
    if (waiting.every((id) => trial.colors[id] === game.colors[id])) continue;
    for (let i = 0; i < PLAYOUTS_PER_ATTEMPT; i++) {
      if (playOut(trial, rng, true)) {
        game.colors = trial.colors;
        return true;
      }
    }
  }
  return false;
}
