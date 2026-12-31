// Plays the level that is open in the game by its recorded solution, with real taps: await (await import('./tools/autoplay.js')).autoplay()
import { STATUS } from '../src/engine.js';

export async function autoplay(page = window, { pace = 350 } = {}) {
  const { game: at, renderer, world, view, beltIsClear } = page.busSort;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const game = at();
  const { number, solution, cars } = game.level;
  const left = solution.slice();
  const until = performance.now() + 240000;
  while (left.length && performance.now() < until) {
    await wait(60);
    const id = left[0];
    if (game.status[id] !== STATUS.LOT) left.shift();
    else if (world.open && game.freeSlots() && !game.canBoard() && !game.status.includes(STATUS.TRANSIT) && (!cars[id].belt || beltIsClear(cars[id]))) {
      const { x, y } = renderer.carPose(id, page.busSort.beltTime());
      const { zoom } = view();
      page.document.getElementById('stage').dispatchEvent(new page.PointerEvent('pointerdown', { clientX: x * zoom, clientY: (y - 1.9 * renderer.scale) * zoom, bubbles: true, isPrimary: true, pointerId: 1 }));
      page.dispatchEvent(new page.PointerEvent('pointerup', { pointerId: 1 }));
      await wait(pace);
    }
  }
  while (at() === game && performance.now() < until) await wait(30);
  return { number, won: at().level.number === number + 1 };
}
