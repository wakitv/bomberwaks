import type { GameMode } from '@bomberwaks/shared';
import type { Settings, SettingsStore } from '../settings';
import { soundControls, toggle } from './controls';
import { Dialog } from './Dialog';
import { h, show } from './dom';

type ChoiceKey = 'view' | 'quality' | 'keys';
type Place = 'menu' | GameMode;

const WARNINGS: Readonly<Record<Place, string>> = {
  menu: '',
  duel: 'Really leave? Your opponent wins.',
  squad: 'Really leave? The others play on without you.',
};

export class SettingsDialog extends Dialog {
  private readonly matchNote = h('p', { class: 'settings__note' }, 'The match goes on while this window is open.');
  private readonly warning = h('p', { class: 'settings__warning', attrs: { role: 'alert' } });
  private readonly leave: HTMLButtonElement;
  /** What to do about the match. Always in sight, even when the settings above have to scroll. */
  private readonly foot: HTMLElement;
  private place: Place = 'menu';
  private confirming = false;

  constructor(
    private readonly store: SettingsStore,
    leaveMatch: () => void,
    tryOutSound: () => void,
  ) {
    super('Settings', 'dialog--settings');
    this.leave = h('button', { class: 'btn', type: 'button' });
    this.leave.onclick = () => {
      if (!this.confirming) {
        this.setConfirming(true);
        return;
      }
      this.close();
      leaveMatch();
    };
    this.foot = h(
      'footer',
      { class: 'dialog__foot' },
      this.warning,
      h('div', { class: 'pair' }, h('button', { class: 'btn btn--gold', type: 'button', onclick: () => this.close() }, 'Continue'), this.leave),
    );
    this.body.append(
      this.matchNote,
      ...soundControls(store, tryOutSound),
      this.choice('View (V)', 'view', { above: 'From above', eyes: 'First person' }),
      this.choice('Graphics', 'quality', { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' }),
      this.choice('Keys', 'keys', { both: 'Both sets', wasd: 'WASD + Space', arrows: 'Arrows + Enter' }),
      toggle(store, 'Shake the camera in explosions', 'shake'),
    );
    this.element.append(this.foot);
    // Some of this can be changed without this window.
    store.watch((settings) => {
      for (const input of this.body.querySelectorAll<HTMLInputElement>('input[type="radio"]')) input.checked = settings[input.name.replace('setting-', '') as ChoiceKey] === input.value;
    });
    this.setPlace('menu');
  }

  /** Where the player is when opening this window. */
  setPlace(place: Place): void {
    this.place = place;
    show(this.matchNote, place !== 'menu');
    show(this.foot, place !== 'menu');
    this.setTitle(place === 'menu' ? 'Settings' : 'Menu');
  }

  override open(): void {
    this.setConfirming(false);
    super.open();
  }

  private setConfirming(confirming: boolean): void {
    this.confirming = confirming;
    this.leave.textContent = confirming ? 'Yes, leave' : 'Leave match';
    this.leave.classList.toggle('btn--red', confirming);
    this.warning.textContent = confirming ? WARNINGS[this.place] : '';
    show(this.warning, confirming);
  }

  private choice<K extends ChoiceKey>(label: string, key: K, options: Record<Settings[K], string>): HTMLElement {
    const entries = Object.entries(options) as [Settings[K], string][];
    return h(
      'fieldset',
      { class: 'setting setting--choice' },
      h('legend', {}, label),
      h(
        'div',
        { class: 'segments' },
        ...entries.map(([value, text]) => {
          const input = h('input', { type: 'radio', name: `setting-${key}`, value, checked: this.store.values[key] === value });
          input.onchange = () => this.store.set(key, value);
          return h('label', {}, input, h('span', {}, text));
        }),
      ),
    );
  }
}
