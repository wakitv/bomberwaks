import { MAX_NAME_LENGTH, cleanName } from '@bomberwaks/shared';
import { MAX_ACCOUNTS, type Account, type Accounts } from '../accounts';
import type { PaintPortrait } from '../game/Portraits';
import { Dialog } from './Dialog';
import { h, setText, show } from './dom';
import { points } from './Leaderboard';
import { portraitCanvas } from './portrait';

/** Everyone who plays in this browser. A tap on one of them continues with their account. */
export class AccountsDialog extends Dialog {
  private readonly list = h('div', { class: 'accounts' });
  private readonly input = h('input', { class: 'field__input', maxLength: MAX_NAME_LENGTH, spellcheck: false, placeholder: 'Name', attrs: { autocomplete: 'off', 'aria-label': 'Name of the new account' } });
  private readonly error = h('p', { class: 'form-error', attrs: { role: 'alert' } });
  private readonly form: HTMLElement;
  private readonly note = h('p', { class: 'accounts__note' });

  constructor(
    private readonly accounts: Accounts,
    private readonly paint: PaintPortrait,
    /** Somebody plays with this account from now on. */
    private readonly onChange: (account: Account) => void,
  ) {
    super('Accounts', 'dialog--small');
    this.input.oninput = () => setText(this.error, '');
    this.form = h(
      'form',
      { class: 'accounts__new', onsubmit: (event: SubmitEvent) => this.create(event) },
      this.input,
      h('button', { class: 'btn btn--red', type: 'submit' }, 'Create'),
    );
    this.body.append(this.list, this.form, this.error, this.note);
    accounts.watch(() => {
      if (this.isOpen) this.fill();
    });
  }

  override open(): void {
    this.input.value = '';
    setText(this.error, '');
    this.fill();
    super.open();
    // Nobody wants the keyboard of a phone right away.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  private fill(): void {
    const { accounts } = this;
    this.list.replaceChildren(
      ...accounts.all.map((account) => {
        const { id, name, character, records } = account;
        const isMe = id === accounts.current.id;
        const face = portraitCanvas();
        this.paint(face, character, 0);
        const score = Object.values(records).reduce((sum, each) => sum + each.score, 0);
        return h(
          'button',
          { class: 'account', type: 'button', disabled: isMe, onclick: () => this.play(id) },
          face,
          h('span', { class: 'account__text' }, h('b', {}, name), h('span', {}, `Total score ${points(score)}`)),
          h('span', { class: `account__state ${isMe ? 'account__state--me' : ''}` }, isMe ? 'Playing' : 'Play'),
        );
      }),
    );
    show(this.form, accounts.hasRoom);
    show(this.error, accounts.hasRoom);
    setText(this.note, accounts.hasRoom ? `Up to ${MAX_ACCOUNTS} accounts in this browser. A name cannot be changed later.` : `This browser has ${MAX_ACCOUNTS} accounts, which is as many as there can be.`);
  }

  private play(id: string): void {
    this.accounts.switchTo(id);
    this.done();
  }

  private create(event: SubmitEvent): void {
    event.preventDefault();
    const name = cleanName(this.input.value);
    if (!name) {
      setText(this.error, 'Type a name first.');
      this.input.focus();
    } else if (this.accounts.find(name)) {
      setText(this.error, `There is a ${name} in this browser already.`);
      this.input.select();
    } else if (this.accounts.add(name)) {
      this.done();
    }
  }

  private done(): void {
    this.close();
    this.onChange(this.accounts.current);
  }
}
