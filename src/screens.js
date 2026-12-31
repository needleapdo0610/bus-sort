import { PALETTE, rgbOf } from './art.js';
import { TIERS, tierOf } from './generator.js';
import { Stage } from './gl.js';
import { createShapes } from './models.js';
import { SOFT_LIGHT } from './portrait.js';

const PAGE_SIZE = 20;
export const LAST_LEVEL = 9999;
const GOALS = [
  { stars: 3, text: '不用任何道具過關', met: (used) => used === 0 },
  { stars: 2, text: '只用 1–2 次道具過關', met: (used) => used >= 1 && used <= 2 },
  { stars: 1, text: '用 3 次以上道具過關', met: (used) => used >= 3 },
];
const $ = (id) => document.getElementById(id);

export const starsFor = (used) => GOALS.find((goal) => goal.met(used)).stars;
export const starText = (count) => '★'.repeat(count) + '☆'.repeat(3 - count);

export function goalList(used) {
  return GOALS.map(({ stars, text, met }) => {
    const row = document.createElement('li');
    const mark = document.createElement('b');
    mark.textContent = starText(stars);
    mark.setAttribute('aria-label', `${stars} 顆星`);
    row.append(mark, text);
    row.classList.toggle('now', used !== undefined && met(used));
    return row;
  });
}

// The picture on the title page: a coach, a hatchback and the people waiting for them.
function paintHomeArt() {
  const stage = new Stage($('home-art'), createShapes(), { clear: true });
  const paint = () => {
    stage.resize(340, 190, Math.min(3, window.devicePixelRatio || 1) * (innerWidth > 480 ? 2 : 1));
    const shadow = stage.picture('shadow', 64, 64, (ctx) => {
      const fill = ctx.createRadialGradient(0, 0, 0, 0, 0, 32);
      fill.addColorStop(0, 'rgba(20,30,70,.5)');
      fill.addColorStop(1, 'rgba(20,30,70,0)');
      ctx.fillStyle = fill;
      ctx.fillRect(-32, -32, 64, 64);
    });
    const place = (name, x, y, heading, scale, color, width) => {
      stage.drawPicture('ground', shadow, x, y + 2, { scaleX: width / 64, scaleY: (width * 0.55) / 64, flat: true });
      stage.drawShape(name, x, y, 0, heading, scale, scale, scale, rgbOf(color));
    };
    [6, 1, 2, 3, 4, 5, 7, 0].forEach((color, i) => place('person', 30 + i * 40, 76 - (i % 2) * 12, Math.PI / 2, 1.5, PALETTE[color].person, 46));
    place('l', 112, 150, 0.12, 9, PALETTE[2].bus, 230);
    place('s', 266, 156, 0.3, 9, PALETTE[0].bus, 160);
    stage.render(SOFT_LIGHT);
  };
  stage.onRestore = paint;
  paint();
}

export function createScreens({ store, onPlay, onPickLevel, onClose }) {
  let page = 0;
  const totalStars = () => Object.values(store.stars).reduce((sum, stars) => sum + stars, 0);

  const show = (name) => {
    document.body.dataset.screen = name;
    $('home').hidden = name !== 'home';
    $('levels').hidden = name !== 'levels';
    $('home-stars').textContent = $('levels-stars').textContent = `★ ${totalStars()}`;
  };

  const drawPage = () => {
    const first = page * PAGE_SIZE + 1;
    $('page-name').textContent = `${first}–${first + PAGE_SIZE - 1}`;
    $('page-back').disabled = page === 0;
    $('page-next').disabled = first + PAGE_SIZE > LAST_LEVEL;
    $('level-grid').replaceChildren(...Array.from({ length: PAGE_SIZE }, (_, i) => {
      const number = first + i;
      const stars = store.stars[number] ?? 0;
      const tile = document.createElement('button');
      const label = document.createElement('b');
      const mark = document.createElement('span');
      label.textContent = number;
      mark.textContent = starText(stars);
      tile.append(label, mark);
      tile.disabled = number > LAST_LEVEL;
      tile.dataset.tier = tierOf(number);
      tile.dataset.stars = stars;
      tile.classList.toggle('current', number === store.frontier);
      tile.setAttribute('aria-label', `第 ${number} 關，${TIERS[tierOf(number)]}，${stars} 顆星`);
      tile.onclick = () => onPickLevel(number);
      return tile;
    }));
  };

  const turnTo = (next) => {
    page = Math.max(0, Math.min(Math.floor((LAST_LEVEL - 1) / PAGE_SIZE), next));
    drawPage();
  };

  const screens = {
    isOpen: () => Boolean(document.body.dataset.screen),
    openHome() {
      show('home');
      $('play-number').textContent = `第 ${store.number} 關`;
      $('newest').hidden = store.number === store.frontier;
      $('newest').textContent = `最新進度：第 ${store.frontier} 關`;
      $('home-sound').textContent = store.sound ? '音效：開' : '音效：關';
      $('home-theme').textContent = store.theme === 'dark' ? '外觀：深色' : '外觀：淺色';
    },
    openLevels() {
      show('levels');
      turnTo(Math.floor((store.number - 1) / PAGE_SIZE));
    },
    close() {
      delete document.body.dataset.screen;
      $('home').hidden = $('levels').hidden = true;
      onClose();
    },
  };

  try {
    paintHomeArt();
  } catch {
    $('home-art').hidden = true;
  }
  $('play').addEventListener('click', onPlay);
  $('newest').addEventListener('click', () => onPickLevel(store.frontier));
  $('choose').addEventListener('click', screens.openLevels);
  $('levels-back').addEventListener('click', screens.openHome);
  $('page-back').addEventListener('click', () => turnTo(page - 1));
  $('page-next').addEventListener('click', () => turnTo(page + 1));
  $('jump').addEventListener('submit', (event) => {
    event.preventDefault();
    const number = Math.floor(Number($('jump-number').value));
    if (!(number >= 1 && number <= LAST_LEVEL)) return;
    $('jump-number').value = '';
    $('jump-number').blur();
    turnTo(Math.floor((number - 1) / PAGE_SIZE));
    onPickLevel(number);
  });
  return screens;
}
