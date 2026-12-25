import { h, setText, show } from './dom';

/**
 * Stands in front of everything while the game cannot go on. It is a modal
 * window itself, because nothing else can appear above an open window such as
 * the settings.
 */
export class Cover {
  private readonly text = h('p', { id: 'cover-text' });
  private readonly button = h('button', { class: 'btn btn--gold', type: 'button' });
  private readonly element = h(
    'dialog',
    { class: 'cover', attrs: { role: 'alertdialog', 'aria-labelledby': 'cover-text', closedby: 'none' } },
    h('div', { class: 'cover__box label' }, h('div', { class: 'search__fuse' }, h('i')), this.text, this.button),
  );
  private wanted = false;

  constructor() {
    // Escape must not close it. Browsers may insist when it is pressed twice, so then it comes back.
    this.element.addEventListener('cancel', (event) => event.preventDefault());
    this.element.addEventListener('close', () => this.sync());
    document.body.append(this.element);
  }

  open(text: string, action: { label: string; run: () => void } | null = null): void {
    setText(this.text, text);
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
