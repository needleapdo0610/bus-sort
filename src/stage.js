import { Stage } from './gl.js';
import { createShapes } from './models.js';
import { SoftStage } from './soft.js';
import { createLotShapes } from './lotshapes.js';

// `clear` leaves the ground see-through, for pictures that lie on a page.
export function openStage(canvas, options) {
  try {
    return new Stage(canvas, { ...createShapes(), ...createLotShapes() }, options);
  } catch {
    return new SoftStage(canvas, { ...createShapes(), ...createLotShapes() }, options);
  }
}
