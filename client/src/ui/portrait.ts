import { PORTRAIT_SIZE } from '../game/Portraits';
import { h } from './dom';

/** A place for the face of a character. The painter fills it. */
export function portraitCanvas(className = ''): HTMLCanvasElement {
  return h('canvas', { class: `portrait ${className}`.trim(), width: PORTRAIT_SIZE, height: PORTRAIT_SIZE, attrs: { 'aria-hidden': 'true' } });
}
