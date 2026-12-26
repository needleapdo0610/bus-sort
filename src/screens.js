import { paintCar, paintPerson } from './art.js';
import { TIERS, tierOf } from './generator.js';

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

function paintHomeArt() {
  const canvas = $('home-art');
  const ratio = Math.min(3, window.devicePixelRatio || 1) * (innerWidth > 480 ? 2 : 1);
  canvas.width = 340 * ratio;
  canvas.height = 190 * ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  const place = (x, y, scale, paint) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    paint();
    ctx.restore();
  };
  [0, 1, 2, 3, 4, 5, 6].forEach((color, i) => place(46 + i * 41, 66 - (i % 2) * 14, 3, () => paintPerson(ctx, color, i % 4)));
  place(118, 138, 1, () => paintCar(ctx, { type: 'l', color: 3, heading: 0, scale: 8.6, arrow: false }));
  place(268, 146, 1, () => paintCar(ctx, { type: 's', color: 0, heading: 0, scale: 8.6, arrow: false }));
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

  paintHomeArt();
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
