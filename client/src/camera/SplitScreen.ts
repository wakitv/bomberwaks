import type { PlayerSlot } from '@bomberwaks/shared';
import type { Stage, Viewport } from '../game/Stage';
import { FollowCamera, MIN_ACROSS } from './FollowCamera';

export type SplitMode = 'auto' | 'side' | 'stacked';
export type SplitDirection = Exclude<SplitMode, 'auto'>;

export interface SplitLayout {
  direction: SplitDirection;
  views: [Viewport, Viewport];
  divider: Viewport;
}

/** Side by side when the area is wide, one above the other when it is tall. */
export function layoutSplit(area: Viewport, mode: SplitMode, thickness: number): SplitLayout {
  const direction = mode === 'auto' ? (area.width >= area.height ? 'side' : 'stacked') : mode;
  const { x, y, width, height } = area;
  if (direction === 'side') {
    const half = Math.floor((width - thickness) / 2);
    return {
      direction,
      views: [
        { x, y, width: half, height },
        { x: x + width - half, y, width: half, height },
      ],
      divider: { x: x + half, y, width: width - half * 2, height },
    };
  }
  const half = Math.floor((height - thickness) / 2);
  return {
    direction,
    views: [
      { x, y, width, height: half },
      { x, y: y + height - half, width, height: half },
    ],
    divider: { x, y: y + half, width, height: height - half * 2 },
  };
}

/**
 * Two cameras, one world. The left (or top) view follows Player 1 and the right
 * (or bottom) view follows Player 2. Both draw the same scene in the same frame,
 * so nothing is ever duplicated or out of step.
 */
export class SplitScreen {
  readonly cameras: Record<PlayerSlot, FollowCamera> = { 0: new FollowCamera(), 1: new FollowCamera() };
  private layout: SplitLayout | null = null;

  /** `panelHeight` is how much of each view a status panel covers at the top, in pixels. */
  setLayout(layout: SplitLayout, panelHeight = 0): void {
    this.layout = layout;
    for (const slot of [0, 1] as const) {
      const { width, height } = layout.views[slot];
      // Small screens show fewer tiles, so that everything stays large enough to read.
      const across = Math.min(MIN_ACROSS, Math.max(7.8, width / 42));
      this.cameras[slot].setView(width / Math.max(1, height), Math.min(0.3, panelHeight / Math.max(1, height)), across);
    }
  }

  setShake(enabled: boolean): void {
    this.cameras[0].shakeEnabled = this.cameras[1].shakeEnabled = enabled;
  }

  snap(): void {
    this.cameras[0].snap();
    this.cameras[1].snap();
  }

  update(dt: number): void {
    this.cameras[0].update(dt);
    this.cameras[1].update(dt);
  }

  render(stage: Stage): void {
    if (!this.layout) return;
    stage.draw(this.cameras[0].camera, this.layout.views[0]);
    stage.draw(this.cameras[1].camera, this.layout.views[1]);
  }
}
