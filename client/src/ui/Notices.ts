import { h } from './dom';

/** Short messages that appear at the top and leave by themselves. */
export class Notices {
  readonly element = h('div', { class: 'notices', attrs: { role: 'status', 'aria-live': 'polite' } });

  /** Messages appear below whichever of these is visible, so they never cover it. */
  constructor(private readonly below: HTMLElement[]) {}

  say(text: string, kind: 'info' | 'error' = 'info'): void {
    // The same message twice in a row is one message.
    for (const old of this.element.children) if (old.textContent === text) old.remove();
    const note = h('p', { class: `notice notice--${kind}` }, text);
    const covered = Math.max(...this.below.map((part) => part.getBoundingClientRect().bottom));
    this.element.style.top = covered > 0 ? `${covered + 8}px` : '';
    this.element.append(note);
    if (this.element.childElementCount > 3) this.element.firstElementChild!.remove();
    setTimeout(() => note.classList.add('notice--leaving'), 3800 + text.length * 25);
    setTimeout(() => note.remove(), 4200 + text.length * 25);
  }

  clear(): void {
    this.element.replaceChildren();
  }
}
