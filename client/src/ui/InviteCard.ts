import type { InviteView } from '@bomberwaks/shared';
import { h, setText, show } from './dom';
import { MODE_NAMES } from './messages';

/** "Someone wants to play." It goes away by itself, and never takes the focus from whoever is typing. */
export class InviteCard {
  readonly element: HTMLElement;
  private readonly title = h('p', { class: 'invite__title' });
  private readonly text = h('p', { class: 'invite__text' });
  private readonly time = h('i');
  private readonly accept: HTMLButtonElement;
  private invite: InviteView | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly home: HTMLElement,
    actions: { accept(invite: InviteView): void; decline(): void },
    private readonly serverNow: () => number,
  ) {
    this.accept = h('button', { class: 'btn btn--red', type: 'button', onclick: () => {
      const { invite } = this;
      this.set(null);
      if (invite) actions.accept(invite);
    } }, 'Accept');
    this.element = h(
      'section',
      { class: 'invite label', hidden: true, attrs: { role: 'alert' } },
      h('div', { class: 'invite__words' }, this.title, this.text),
      h('div', { class: 'invite__answers' }, this.accept, h('button', { class: 'btn btn--paper', type: 'button', onclick: () => {
        this.set(null);
        actions.decline();
      } }, 'Not now')),
      h('div', { class: 'invite__time', attrs: { 'aria-hidden': 'true' } }, this.time),
    );
    home.append(this.element);
  }

  get isOpen(): boolean {
    return this.invite !== null;
  }

  set(invite: InviteView | null): void {
    clearInterval(this.timer);
    this.invite = invite;
    show(this.element, invite !== null);
    if (!invite) return;
    setText(this.title, `${invite.name} wants to play ${MODE_NAMES[invite.mode]}`);
    this.time.style.animationDuration = `${Math.max(0, invite.endsAt - this.serverNow())}ms`;
    // Not once per frame: this also has to end in a tab that nobody looks at.
    this.timer = setInterval(() => this.update(), 200);
    this.update();
  }

  private update(): void {
    const left = Math.ceil((this.invite!.endsAt - this.serverNow()) / 1000);
    if (left <= 0) {
      this.set(null);
      return;
    }
    setText(this.text, `Accept the match? ${left} ${left === 1 ? 'second' : 'seconds'} left.`);
    // While a window is open, nothing outside it can be pressed.
    const place = document.querySelector<HTMLElement>('dialog[open]') ?? this.home;
    if (this.element.parentElement !== place) place.append(this.element);
  }
}
