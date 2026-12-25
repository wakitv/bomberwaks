import { Dir } from '@bomberwaks/shared';
import type { KeySet } from '../settings';
import { Directions } from './Directions';

type Action = Dir | 'bomb';

/** By physical position, so WASD also works on other keyboard layouts. */
const KEYS: Record<Exclude<KeySet, 'both'>, Record<string, Action>> = {
  wasd: { KeyW: Dir.Up, KeyS: Dir.Down, KeyA: Dir.Left, KeyD: Dir.Right, Space: 'bomb' },
  arrows: { ArrowUp: Dir.Up, ArrowDown: Dir.Down, ArrowLeft: Dir.Left, ArrowRight: Dir.Right, Enter: 'bomb', NumpadEnter: 'bomb' },
};

export class Keyboard {
  /** Off while a menu is open, so its keys keep their usual meaning. */
  enabled = false;
  private keys: Record<string, Action> = {};
  private readonly directions = new Directions();
  private bomb = false;

  constructor() {
    this.setKeys('both');
    window.addEventListener('keydown', (event) => {
      const action = this.actionFor(event);
      if (action === undefined) return;
      event.preventDefault();
      if (event.repeat) return;
      if (action === 'bomb') this.bomb = true;
      else this.directions.press(action);
    });
    window.addEventListener('keyup', (event) => {
      const action = this.keys[event.code];
      if (action === undefined) return;
      // Some browsers press the focused button only now, when the space bar comes up.
      if (this.enabled) event.preventDefault();
      if (action !== 'bomb') this.directions.release(action);
    });
    // A key released in another window is never reported, so let go of everything.
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }

  setKeys(set: KeySet): void {
    this.keys = set === 'both' ? { ...KEYS.wasd, ...KEYS.arrows } : KEYS[set];
    this.clear();
  }

  clear(): void {
    this.directions.clear();
    this.bomb = false;
  }

  sample(): { dir: Dir; alt: Dir; bomb: boolean } {
    const { bomb } = this;
    this.bomb = false;
    return { ...this.directions.sample(), bomb };
  }

  private actionFor(event: KeyboardEvent): Action | undefined {
    if (!this.enabled || event.ctrlKey || event.metaKey || event.altKey) return undefined;
    return this.keys[event.code];
  }
}
