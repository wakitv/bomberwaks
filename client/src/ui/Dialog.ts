import { h } from './dom';
import { icon } from './icons';

/** A window above everything else. The browser keeps the focus inside, and Escape closes it. */
export class Dialog {
  readonly element: HTMLDialogElement;
  protected readonly head: HTMLElement;
  protected readonly body = h('div', { class: 'dialog__body' });
  private readonly heading: HTMLElement;
  onClose: (() => void) | null = null;

  constructor(title: string, className = '') {
    this.heading = h('h2', { class: 'dialog__title' }, title);
    this.head = h(
      'header',
      { class: 'dialog__head' },
      this.heading,
      h('button', { class: 'btn btn--icon', type: 'button', title: 'Close', attrs: { 'aria-label': 'Close' }, onclick: () => this.close() }, icon('close')),
    );
    this.element = h('dialog', { class: `dialog label ${className}`, attrs: { 'aria-label': title } }, this.head, this.body);
    this.element.addEventListener('close', () => this.onClose?.());
    // A press on the dark area around the window also closes it.
    this.element.addEventListener('pointerdown', (event) => {
      if (event.target !== this.element) return;
      const { left, right, top, bottom } = this.element.getBoundingClientRect();
      const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
      if (!inside) this.close();
    });
    document.body.append(this.element);
  }

  get isOpen(): boolean {
    return this.element.open;
  }

  setTitle(title: string): void {
    this.heading.textContent = title;
  }

  open(): void {
    if (!this.element.open) this.element.showModal();
  }

  close(): void {
    if (this.element.open) this.element.close();
  }
}
