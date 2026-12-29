import { choice } from './controls';
import { Dialog } from './Dialog';
import { h } from './dom';
import type { IconName } from './icons';

export interface Keepsake {
  title: string;
  text: string;
  /** The button that takes it. */
  yes: string;
  icon: IconName;
  take(): void;
  cancel?(): void;
}

/** Asks once more before something is taken for good: a name, or a character. */
export class KeepDialog extends Dialog {
  constructor() {
    super('For good?', 'dialog--play');
  }

  ask({ title, text, yes, icon, take, cancel }: Keepsake): void {
    let answer = cancel;
    const pick = (run?: () => void) => () => {
      answer = run;
      this.close();
    };
    this.onClose = () => answer?.();
    this.setTitle(title);
    this.body.replaceChildren(
      h('p', {}, text),
      h(
        'div',
        { class: 'choices choices--two' },
        choice(yes, 'Take it for good.', 'gold', icon, pick(take)),
        choice('Not yet', 'Go back and look again.', 'blue', 'arrow', pick(cancel)),
      ),
    );
    this.open();
    // It can come up while the enter key is still down, which must not press a button.
    (document.activeElement as HTMLElement | null)?.blur();
  }
}
