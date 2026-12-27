import { h, setText, show } from './dom';

/**
 * Stands in front of everything while the game cannot go on. It is a modal
 * window itself, because nothing else can appear above an open window such as
 * the settings.
 */
export class Cover {
  private readonly text = h('p', { id: 'cover-text' });
  private readonly note = h('p', { class: 'cover__note' });
  private readonly button = h('button', { class: 'btn btn--gold', type: 'button' });
  private readonly element = h(
    'dialog',
    { class: 'cover', attrs: { role: 'alertdialog', 'aria-labelledby': 'cover-text', closedby: 'none' } },
    // It may appear while someone is pressing keys, so the button must not be the one that gets them.
    h('div', { class: 'cover__box label', tabIndex: -1, autofocus: true }, h('div', { class: 'search__fuse' }, h('i')), this.text, this.note, this.button),
  );
  private wanted = false;

  constructor() {
    // Escape must not close it. Browsers may insist when it is pressed twice, so then it comes back.
    this.element.addEventListener('cancel', (event) => event.preventDefault());
    this.element.addEventListener('close', () => this.sync());
    document.body.append(this.element);
  }

  /** Can be called again and again, to change what it says. */
  open(text: string, { note = '', action = null }: { note?: string; action?: { label: string; run: () => void } | null } = {}): void {
    setText(this.text, text);
    setText(this.note, note);
    show(this.note, note !== '');
    show(this.button, action !== null);
    setText(this.button, action?.label ?? '');
    this.button.onclick = action?.run ?? null;
    this.wanted = true;
    this.sync();
  }

  close(): void {
    this.wanted = false;
    this.sync();
  }

  private sync(): void {
    if (this.wanted === this.element.open) return;
    if (this.wanted) this.element.showModal();
    else this.element.close();
  }
}
