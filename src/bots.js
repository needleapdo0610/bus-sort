import { CAR_TYPES } from './geometry.js';
import { STATUS } from './engine.js';

const CARELESS = 0.08;

// Plays like an attentive person: fills cars the ring can fill now, otherwise digs towards one, and guards the last slots.
function chooseWisely(game, options, rng) {
  if (rng.chance(CARELESS)) return rng.pick(options);
  const demand = new Map();
  for (const color of game.ring) if (color >= 0) demand.set(color, (demand.get(color) ?? 0) + 1);
  for (const id of game.parked) demand.set(game.colors[id], (demand.get(game.colors[id]) ?? 0) - game.seatsLeft(id));
  const appeal = (id) => {
    if (!game.revealed[id]) return 0;
    return Math.max(0, Math.min(1, (demand.get(game.colors[id]) ?? 0) / CAR_TYPES[game.level.cars[id].type].capacity));
  };
  const opens = new Map();
  game.level.cars.forEach((car, id) => {
    if (game.status[id] !== STATUS.LOT || !game.isBlocked(id)) return;
    const worth = appeal(id);
    if (!worth) return;
    const standing = (ids) => ids.filter((b) => b !== id && game.status[b] === STATUS.LOT);
    // Round the flower bed one way out is enough: the one with the fewest buses in it.
    const inTheWay = [...new Set([...standing(car.blockers), ...(car.round ? game.level.lot.round.ways.map(standing).sort((a, b) => a.length - b.length)[0] : [])])];
    for (const b of inTheWay) opens.set(b, Math.max(opens.get(b) ?? 0, worth / inTheWay.length));
  });
  let best = [];
  let bestScore = -Infinity;
  for (const id of options) {
    const partner = game.partnerOf(id);
    const now = partner < 0 ? appeal(id) : (appeal(id) + appeal(partner)) / 2;
    const score = (now === 1 ? 3 : now) + 0.8 * Math.max(opens.get(id) ?? 0, opens.get(partner) ?? 0);
    if (score > bestScore) {
      bestScore = score;
      best = [];
    }
    if (score === bestScore) best.push(id);
  }
  return rng.pick(best);
}

export function playOut(start, rng, wise) {
  const game = start.clone();
  game.settleTransit();
  game.boardAll();
  const order = [];
  while (!game.isWon()) {
    const options = game.departures();
    if (!options.length) return null;
    const id = wise ? chooseWisely(game, options, rng) : rng.pick(options);
    order.push(id);
    game.dispatch(id);
    game.settleTransit();
    game.boardAll();
  }
  return order;
}

export function winRate(game, rng, runs, wise) {
  let wins = 0;
  for (let i = 0; i < runs; i++) if (playOut(game, rng, wise)) wins++;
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
