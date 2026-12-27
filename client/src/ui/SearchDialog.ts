import { MODES, type GameMode, type SearchView } from '@bomberwaks/shared';
import { Dialog } from './Dialog';
import { h, setText, show } from './dom';

export interface SearchActions {
  /** Does not want to wait for more people. */
  takeBots(): void;
  cancel(): void;
  /** The offer to play with bots has just appeared. */
  onOffer(): void;
}

const HEADINGS: Readonly<Record<GameMode, string>> = { duel: 'Looking for an opponent', squad: 'Looking for three opponents' };

/** Shown while the server looks for people. After a while, it offers bots. */
export class SearchDialog extends Dialog {
  private readonly time = h('p', { class: 'search__time' });
  private readonly text = h('p', { attrs: { role: 'status' } });
  private readonly question = h('h3', { class: 'offer__title' });
  private readonly yes = h('button', { class: 'btn btn--red', type: 'button' }, 'Yes');
  private readonly offer: HTMLElement;
  private search: SearchView | null = null;
  /** The search in which someone said that they would rather wait. */
  private declined = 0;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly actions: SearchActions,
    private readonly serverNow: () => number,
  ) {
    super('Looking for an opponent', 'dialog--small');
    this.yes.onclick = () => {
      this.yes.disabled = true;
      actions.takeBots();
    };
    const no = h('button', { class: 'btn btn--paper', type: 'button', onclick: () => this.decline() }, 'No, keep searching');
    this.offer = h('div', { class: 'offer', hidden: true, attrs: { role: 'alert' } }, this.question, h('div', { class: 'offer__answers' }, this.yes, no));
    this.body.append(
      h('div', { class: 'search__fuse' }, h('i')),
      this.time,
      this.text,
      this.offer,
      h('button', { class: 'btn btn--paper btn--wide', type: 'button', onclick: () => this.close() }, 'Cancel'),
    );
    this.onClose = () => {
      clearInterval(this.timer);
      const wasSearching = this.search !== null;
      this.search = null;
      if (wasSearching) actions.cancel();
    };
  }

  /** The server has not answered yet. */
  begin(mode: GameMode): void {
    const now = this.serverNow();
    this.set({ mode, waiting: 1, needed: MODES[mode].players, since: now, offerAt: Infinity, fillAt: Infinity, asked: 0 });
    this.open();
    clearInterval(this.timer);
    // Not once per frame: whoever looks at another tab should hear about the offer, too.
    this.timer = setInterval(() => this.update(), 250);
  }

  set(search: SearchView): void {
    if (this.search === null && !this.isOpen && search.offerAt !== Infinity) return;
    this.search = search;
    this.yes.disabled = false;
    this.setTitle(HEADINGS[search.mode]);
    this.update();
  }

  /** The search is over, for whatever reason. */
  end(): void {
    this.search = null;
    this.close();
  }

  private decline(): void {
    this.declined = this.search?.since ?? 0;
    this.update();
  }

  private update(): void {
    const { search } = this;
    if (!search) return;
    const { mode, waiting, needed, since, offerAt, fillAt, asked } = search;
    const now = this.serverNow();
    const seconds = Math.max(0, Math.floor((now - since) / 1000));
    setText(this.time, `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);

    const isSquad = mode === 'squad';
    const isOffered = now >= offerAt && this.declined !== since;
    const missing = needed - waiting;
    const here = isSquad ? `${waiting} of ${needed} players are here.` : 'Nobody else is searching yet.';
    const asking = `Asking ${asked} online ${asked === 1 ? 'player' : 'players'} to join.`;
    const found = asked === 0 ? here : isSquad ? `${here} ${asking}` : asking;
    let text = isSquad ? `${found} The match starts when all four are.` : 'You will be paired with the next player who searches too.';
    if (asked > 0) text = found;
    // Bots only come before they are offered if there is nobody to wait for.
    const isAlone = fillAt < offerAt;
    if (isOffered) text = found;
    else if (isAlone || now >= offerAt) {
      const left = Math.max(1, Math.ceil((fillAt - now) / 1000));
      const arrival = `${missing > 1 ? 'bots join' : 'a bot joins'} in ${left} ${left === 1 ? 'second' : 'seconds'}.`;
      text = isAlone ? `Nobody else is online right now, so ${arrival}` : `${found} If nobody comes, ${arrival}`;
    }
    setText(this.text, text);
    setText(this.question, missing > 1 ? `Play with ${missing} bots?` : 'Play with a bot?');
    if (isOffered && this.offer.hidden) this.actions.onOffer();
    show(this.offer, isOffered);
  }
}
