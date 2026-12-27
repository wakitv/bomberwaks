import type { CharacterId } from '@bomberwaks/shared';
import type { AbilityState } from '../multiplayer/MatchClient';
import { CAST } from './cast';
import { h, replay, setText, show } from './dom';
import { icon } from './icons';

/** The button for the ability. A ring around it fills up until it is ready again. */
export class AbilityButton {
  readonly element: HTMLButtonElement;
  private readonly picture = h('span', { class: 'ability__icon' });
  private readonly seconds = h('b', { class: 'ability__seconds' });
  private readonly key = h('kbd', { class: 'ability__key', hidden: true });
  private state = '';
  private pressed = false;

  constructor(className: string) {
    this.element = h('button', { class: `ability ${className}`, type: 'button', tabIndex: -1 }, this.picture, this.seconds, this.key);
    this.element.addEventListener('pointerdown', (event) => {
      // The keys of the keyboard keep their meaning, because the button does not take the focus.
      event.preventDefault();
      this.pressed = true;
      this.element.classList.add('ability--held');
      if (event.pointerType === 'touch') navigator.vibrate?.(12);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      this.element.addEventListener(type, () => this.element.classList.remove('ability--held'));
    }
  }

  begin(id: CharacterId): void {
    const { ability } = CAST[id];
    this.picture.replaceChildren(icon(ability.icon));
    this.element.setAttribute('aria-label', ability.name);
    this.element.title = `${ability.name}: ${ability.text}`;
    this.state = '';
    this.pressed = false;
  }

  /** Also shows what to press on a keyboard. */
  setKey(key: string): void {
    setText(this.key, key);
    show(this.key, true);
  }

  update({ wait, cooldown, usable }: AbilityState): void {
    const state = wait > 0 ? 'waiting' : usable ? 'ready' : 'idle';
    if (state !== this.state) {
      if (this.state === 'waiting') replay(this.element, 'ability--charged');
      this.state = state;
      this.element.dataset.state = state;
      show(this.seconds, wait > 0);
    }
    this.element.style.setProperty('--charge', (1 - Math.min(1, wait / cooldown)).toFixed(3));
    if (wait > 0) setText(this.seconds, String(Math.ceil(wait / 1000)));
  }

  /** Whether it was pressed since the last time someone asked. */
  take(): boolean {
    const { pressed } = this;
    this.pressed = false;
    return pressed;
  }
}
