import type { Settings, SettingsStore } from '../settings';
import { soundControls, toggle } from './controls';
import { Dialog } from './Dialog';
import { h, show } from './dom';

type ChoiceKey = 'quality' | 'keys';

export class SettingsDialog extends Dialog {
  private readonly matchNote = h('p', { class: 'settings__note' }, 'The match goes on while this window is open.');
  private readonly leave: HTMLButtonElement;
  private confirming = false;

  constructor(
    private readonly store: SettingsStore,
    leaveMatch: () => void,
    tryOutSound: () => void,
  ) {
    super('Settings', 'dialog--settings');
    this.leave = h('button', { class: 'btn btn--paper btn--wide', type: 'button' });
    this.leave.onclick = () => {
      if (!this.confirming) {
        this.confirming = true;
        this.leave.textContent = 'Really leave? Your opponent wins.';
        this.leave.classList.replace('btn--paper', 'btn--red');
        return;
      }
      this.close();
      leaveMatch();
    };
    this.body.append(
      this.matchNote,
      ...soundControls(store, tryOutSound),
      this.choice('Graphics', 'quality', { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' }),
      this.choice('Keys', 'keys', { both: 'Both sets', wasd: 'WASD + Space', arrows: 'Arrows + Enter' }),
      toggle(store, 'Shake the camera in explosions', 'shake'),
      this.leave,
    );
    this.setInMatch(false);
  }

  setInMatch(inMatch: boolean): void {
    show(this.matchNote, inMatch);
    show(this.leave, inMatch);
    this.setTitle(inMatch ? 'Menu' : 'Settings');
  }

  override open(): void {
    this.confirming = false;
    this.leave.textContent = 'Leave match';
    this.leave.classList.replace('btn--red', 'btn--paper');
    super.open();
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
