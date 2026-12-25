import type { SettingsStore } from '../settings';
import { soundControls } from './controls';
import { h, show } from './dom';
import { icon } from './icons';

/** Distance to the button and to the edges of the page, in pixels. */
const GAP = 10;

/** The volume controls in a small window of their own. Unlike the settings, it does not interrupt a match. */
export class SoundControl {
  readonly element: HTMLElement;
  private openedBy: HTMLElement | null = null;

  constructor(
    private readonly store: SettingsStore,
    tryOut: () => void,
  ) {
    this.element = h('section', { class: 'sound label', hidden: true, attrs: { 'aria-label': 'Sound' } }, ...soundControls(store, tryOut));
    window.addEventListener('pointerdown', ({ target }) => {
      if (!this.element.contains(target as Node) && !this.openedBy?.contains(target as Node)) this.close();
    });
    window.addEventListener('resize', () => this.close());
  }

  /** A loudspeaker that opens the window next to itself. */
  button(className: string): HTMLButtonElement {
    const button = h('button', { class: className, type: 'button', title: 'Sound (press M to mute)', attrs: { 'aria-label': 'Sound', 'aria-expanded': 'false' } });
    button.onclick = () => (this.openedBy === button ? this.close() : this.openAt(button));
    this.store.watch(({ muted }) => button.replaceChildren(icon(muted ? 'muted' : 'sound')));
    return button;
  }

  get isOpen(): boolean {
    return this.openedBy !== null;
  }

  close(): void {
    this.openedBy?.setAttribute('aria-expanded', 'false');
    this.openedBy = null;
    show(this.element, false);
  }

  private openAt(button: HTMLElement): void {
    this.close();
    this.openedBy = button;
    button.setAttribute('aria-expanded', 'true');
    show(this.element, true);
    const { left, right, top, bottom } = button.getBoundingClientRect();
    const { offsetWidth, offsetHeight } = this.element;
    const x = Math.min((left + right - offsetWidth) / 2, innerWidth - offsetWidth - GAP);
    // Below the button, or above it at the bottom of the page.
    const y = bottom + GAP + offsetHeight <= innerHeight ? bottom + GAP : top - GAP - offsetHeight;
    Object.assign(this.element.style, { left: `${Math.max(GAP, x)}px`, top: `${y}px` });
  }
}
