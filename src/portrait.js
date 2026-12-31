import { PALETTE, rgbOf } from './art.js';
import { Stage } from './gl.js';
import { createShapes } from './models.js';

export const SOFT_LIGHT = { sky: [1.09, 1.09, 1.1], shade: [0.78, 0.77, 0.9] };

// Single passengers as ordinary pictures, for the places that are drawn with the 2D canvas.
export function portraits(colors, size) {
  const canvas = document.createElement('canvas');
  const stage = new Stage(canvas, createShapes(), { clear: true });
  return colors.map((color) => {
    stage.resize(size, size * 1.5, 1);
    const scale = size / 24;
    stage.drawShape('person', size / 2, size * 1.36, 0, Math.PI / 2, scale, scale, scale, rgbOf(PALETTE[color].person));
    stage.render(SOFT_LIGHT);
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d').drawImage(canvas, 0, 0);
    return copy;
  });
}
