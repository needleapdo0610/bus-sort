export async function autoplay(number) {
  const { generateLevel } = await import('../src/generator.js');
  const { Renderer } = await import('../src/render.js');
  const { Game } = await import('../src/engine.js');
  const level = generateLevel(number);
  const $ = (id) => document.getElementById(id);
  const mirror = new Renderer(document.createElement('canvas'));
  const relayout = () => {
    const top = ($('tip').hidden ? $('hud') : $('tip')).getBoundingClientRect().bottom + 4;
    mirror.layout({ width: innerWidth, height: innerHeight, top, bottom: $('tools').getBoundingClientRect().top }, level);
  };
  relayout();
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const total = level.queue.length;
  const game = new Game(level);
  const tapped = [];
  for (const id of level.solution) {
    const { x, y } = mirror.lotPose(level.cars[id]);
    if (mirror.carAt(game, x, y) !== id) throw new Error(`car ${id} is not the tap target at its own center`);
    $('stage').dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, bubbles: true }));
    game.dispatch(id);
    game.arrive(id);
    game.boardAll();
    tapped.push(id);
    const expected = String(total - game.head);
    const deadline = performance.now() + 15000;
    while ($('left').textContent !== expected) {
      if (performance.now() > deadline) {
        return { number, failedAfter: tapped, expected, shown: $('left').textContent, toast: $('toast').textContent };
      }
      await wait(20);
    }
    await wait(700);
  }
  await wait(1200);
  return { number, cars: level.cars.length, won: !$('overlay').hidden && $('dialog-title').textContent === '過關！' };
}
