import { Dir } from '@bomberwaks/shared';
import type { KeySet } from '../settings';
import { Directions } from './Directions';

type Action = Dir | 'bomb' | 'ability';

/** By physical position, so WASD also works on other keyboard layouts. */
const KEYS: Record<Exclude<KeySet, 'both'>, Record<string, Action>> = {
  wasd: { KeyW: Dir.Up, KeyS: Dir.Down, KeyA: Dir.Left, KeyD: Dir.Right, Space: 'bomb', KeyE: 'ability' },
  arrows: { ArrowUp: Dir.Up, ArrowDown: Dir.Down, ArrowLeft: Dir.Left, ArrowRight: Dir.Right, Enter: 'bomb', NumpadEnter: 'bomb', Slash: 'ability', Numpad0: 'ability' },
};

export class Keyboard {
  /** Off while a menu is open, so its keys keep their usual meaning. */
  enabled = false;
  private keys: Record<string, Action> = {};
  private readonly directions = new Directions();
  private readonly pressed = { bomb: false, ability: false };

  constructor() {
    this.setKeys('both');
    window.addEventListener('keydown', (event) => {
      const action = this.actionFor(event);
      if (action === undefined) return;
      event.preventDefault();
      if (typeof action === 'string') {
        if (!event.repeat) this.pressed[action] = true;
      } else if (!event.repeat || !this.directions.isHeld(action)) {
        // A key that repeats but is not known as held was already down when the match began, or a menu closed.
        this.directions.press(action);
      }
    });
    window.addEventListener('keyup', (event) => {
      const action = this.keys[event.code];
      if (action === undefined) return;
      // Some browsers press the focused button only now, when the space bar comes up.
      if (this.enabled) event.preventDefault();
      if (typeof action !== 'string') this.directions.release(action);
    });
    // A key released in another window is never reported, so let go of everything.
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }

  setKeys(set: KeySet): void {
    this.keys = set === 'both' ? { ...KEYS.wasd, ...KEYS.arrows } : KEYS[set];
    this.clear();
  }

  /** What the key for the ability is called. */
  get abilityKey(): string {
    return this.keys.KeyE ? 'E' : '/';
  }

  clear(): void {
    this.directions.clear();
    this.pressed.bomb = this.pressed.ability = false;
  }

  sample(): { dir: Dir; alt: Dir; bomb: boolean; ability: boolean } {
    const { bomb, ability } = this.pressed;
    this.pressed.bomb = this.pressed.ability = false;
    return { ...this.directions.sample(), bomb, ability };
  }

  private actionFor(event: KeyboardEvent): Action | undefined {
    if (!this.enabled || event.ctrlKey || event.metaKey || event.altKey) return undefined;
    return this.keys[event.code];
  }
}
