import type { Level } from '../solo/skills';
import { choice } from './controls';
import { Dialog } from './Dialog';
import { h } from './dom';

/** Picks the bot to play against. */
export class SoloDialog extends Dialog {
  constructor(start: (level: Level) => void) {
    super('Solo vs bot', 'dialog--play');
    const pick = (level: Level) => () => {
      this.close();
      start(level);
    };
    this.body.append(
      h('p', {}, 'Choose your opponent. The match starts right away.'),
      h(
        'div',
        { class: 'choices' },
        choice('Easy', 'Takes its time and makes mistakes. Good for your first match.', 'blue', 'shield', pick('easy')),
        choice('Normal', 'Comes after you and tries to cut you off.', 'gold', 'bomb', pick('normal')),
        choice('Hard', 'Quick, careful, and rarely walks into a trap.', 'red', 'flame', pick('hard')),
      ),
    );
  }
}
