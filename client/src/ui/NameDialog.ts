import { choice } from './controls';
import { Dialog } from './Dialog';
import { h } from './dom';

/** Someone with a record has typed another name. Is that someone else, or do they just want to be called something else? */
export class NameDialog extends Dialog {
  constructor() {
    super('Who is playing?', 'dialog--play');
  }

  ask(before: string, name: string, answers: { isNew(): void; isSame(): void; cancel(): void }): void {
    let answer = answers.cancel;
    const pick = (run: () => void) => () => {
      answer = run;
      this.close();
    };
    this.onClose = () => answer();
    this.body.replaceChildren(
      h('p', {}, `This browser knows you as ${before}.`),
      h(
        'div',
        { class: 'choices choices--two' },
        choice(`${name} is new here`, `Starts with an empty record. ${before} keeps theirs.`, 'gold', 'star', pick(answers.isNew)),
        choice('Just change my name', `The record of ${before} moves along.`, 'blue', 'copy', pick(answers.isSame)),
      ),
    );
    this.open();
    // It can come up while the enter key is still down, which must not press a button.
    (document.activeElement as HTMLElement | null)?.blur();
  }
}
