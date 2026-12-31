// Just enough of a page to run the whole game without a browser: elements that remember what is set on them, a screen that
// takes every drawing call and shows nothing, and a clock that only moves when a test says so.
import { readFileSync } from 'node:fs';
import { generateLevel, levelSpec } from '../src/generator.js';

const nothing = () => {};
const canvasContext = () => new Proxy({ measureText: () => ({ width: 12 }), createLinearGradient: () => ({ addColorStop: nothing }), createRadialGradient: () => ({ addColorStop: nothing }) }, {
  get: (own, name) => (name in own ? own[name] : nothing),
  set: (own, name, value) => ((own[name] = value), true),
});
const screenContext = () => new Proxy({ getExtension: () => screenContext(), getShaderParameter: () => true, isContextLost: () => false }, {
  get: (own, name) => (name in own ? own[name] : typeof name === 'string' && /^[A-Z_0-9]+$/.test(name) ? name : /^create|^getUniform/.test(String(name)) ? () => ({}) : nothing),
});

class Element extends EventTarget {
  constructor(tag, screen = false) {
    super();
    Object.assign(this, { tag, id: '', hidden: false, className: '', textContent: '', innerHTML: '', value: '', dataset: {}, children: [], attributes: {}, width: 300, height: 150 });
    const own = {};
    this.style = Object.assign(own, { setProperty: (name, value) => (own[name] = value) });
    this.classList = {
      add: (name) => this.classList.toggle(name, true), remove: (name) => this.classList.toggle(name, false), contains: (name) => this.className.split(' ').includes(name),
      toggle: (name, on = !this.classList.contains(name)) => (this.className = [...this.className.split(' ').filter((one) => one && one !== name), ...(on ? [name] : [])].join(' ')),
    };
    this.context = tag === 'canvas' ? (screen ? screenContext() : canvasContext()) : null;
    this.screen = screen;
  }

  getContext(kind) { return (kind === '2d') === !this.screen ? this.context : null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  getAttribute(name) { return this.attributes[name]; }
  append(...more) { this.children.push(...more); }
  replaceChildren(...all) { this.children = all; }
  getBoundingClientRect() { return this.id === 'tools' ? { top: innerHeight - 95, left: 0, width: innerWidth, height: 95 } : { top: 0, left: 0, bottom: 60, width: 100, height: 40 }; }
  get offsetHeight() { return 300; }
  get offsetWidth() { return 300; }
  get clientHeight() { return innerHeight; }
  focus() {}
  blur() {}
  click() {
    this.onclick?.();
    this.dispatchEvent(new Event('click'));
  }
}

let opened = 0;

// Opens the game at a level. Every call is a new page.
// `worker` stands in for the helper that lays levels out: it answers after that many milliseconds.
export async function openPage(level, { width = 390, height = 844, ratio = 3, worker = 0 } = {}) {
  const page = { now: 1000, errors: [] };
  const elements = new Map();
  for (const [, tag, id] of readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/<(\w+)[^>]*\bid="([^"]+)"/g)) elements.set(id, Object.assign(new Element(tag, id === 'stage'), { id }));
  const document = Object.assign(new EventTarget(), {
    body: new Element('body'), documentElement: new Element('html'), hidden: false, cookie: '', baseURI: 'https://game.test/',
    createElement: (tag) => new Element(tag), getElementById: (id) => elements.get(id) ?? null, querySelector: () => new Element('meta'), elementFromPoint: () => null,
  });
  let timers = [];
  let frames = [];
  let count = 0;
  const events = new EventTarget();
  const set = (name, value) => Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  for (const [name, value] of Object.entries({
    document, window: globalThis, innerWidth: width, innerHeight: height, devicePixelRatio: ratio, screen: { width, height }, navigator: {}, history: { replaceState: nothing },
    location: { search: `?level=${level}`, hash: '', pathname: '/', protocol: 'https:', href: 'https://game.test/' }, localStorage: { getItem: () => null, setItem: nothing, removeItem: nothing },
    matchMedia: () => ({ matches: false, addEventListener: nothing }), getComputedStyle: () => ({ zoom: 1 }), Path2D: class {}, Worker: worker ? class { postMessage({ number, gentle }) { setTimeout(() => this.onmessage({ data: { number, level: generateLevel(number, levelSpec(number, { gentle })) } }), worker); } } : undefined,
    addEventListener: (...all) => events.addEventListener(...all), dispatchEvent: (event) => events.dispatchEvent(event),
    setTimeout: (run, wait = 0) => (timers.push({ id: ++count, at: page.now + wait, run }), count), clearTimeout: (id) => (timers = timers.filter((one) => one.id !== id)),
    requestAnimationFrame: (run) => (frames.push(run), ++count),
  })) set(name, value);
  set('performance', { now: () => page.now });

  await import(`../src/main.js?page=${++opened}`);
  page.game = globalThis.busSort;
  page.$ = (id) => elements.get(id);
  // One picture, `ms` after the last.
  page.tick = (ms = 1000 / 60) => {
    page.now += ms;
    const due = timers.filter(({ at }) => at <= page.now);
    timers = timers.filter(({ at }) => at > page.now);
    for (const { run } of due) run();
    const now = frames;
    frames = [];
    for (const run of now) run(page.now);
  };
  const finger = (x, y) => ({ clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'touch', isPrimary: true });
  page.press = (x, y) => {
    events.dispatchEvent(Object.assign(new Event('pointerdown'), finger(x, y)));
    elements.get('stage').dispatchEvent(Object.assign(new Event('pointerdown'), finger(x, y)));
  };
  page.lift = (x, y) => events.dispatchEvent(Object.assign(new Event('pointerup'), finger(x, y)));
  page.tap = (x, y) => {
    page.press(x, y);
    page.lift(x, y);
  };
  page.resize = (w, h) => {
    set('innerWidth', w);
    set('innerHeight', h);
    events.dispatchEvent(new Event('resize'));
  };
  return page;
}
