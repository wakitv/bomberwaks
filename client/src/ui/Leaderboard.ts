import type { Profile, RankingLine, RankingView } from '@bomberwaks/shared';
import type { Accounts, BoardLine } from '../accounts';
import type { PaintPortrait } from '../game/Portraits';
import type { Answer } from '../multiplayer/Connection';
import { CAST } from './cast';
import { Dialog } from './Dialog';
import { h, setText, show } from './dom';
import { icon } from './icons';
import { portraitCanvas } from './portrait';

/** 'everyone' comes from the server. 'browser' is what was played here, also against bots. */
type Side = 'everyone' | 'browser';

/** How often the shared list is asked for while someone looks at it, and how soon again if that did not work. */
const REFRESH_MS = 10_000;
const RETRY_MS = 3000;

const SIDES: Readonly<Record<Side, string>> = { everyone: 'Everyone', browser: 'This browser' };
const WHO: Readonly<Record<Exclude<BoardLine['kind'], 'account'>, string>> = { me: 'You', rival: 'Met online', bot: 'Bot' };

export const points = (score: number): string => score.toLocaleString('en-US');

/** The best players: all of them on one side, and those of this browser on the other. */
export class Leaderboard extends Dialog {
  private readonly lines = h('tbody');
  /** Whoever plays here, if they are too far down for the list. */
  private readonly own = h('tbody', { class: 'board__own' });
  private readonly table = h(
    'table',
    { class: 'board' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', title: 'Rank' }, '#'), h('th', { scope: 'col' }, 'Player'), h('th', { scope: 'col' }, 'Best', h('span', { class: 'board__more' }, ' score')), h('th', { scope: 'col' }, 'Won'))),
    this.lines,
    this.own,
  );
  private readonly message = h('p');
  private readonly empty = h('div', { class: 'board__empty' }, icon('cup'), this.message);
  private readonly note = h('p', { class: 'board__note' });
  /** Always in sight, however long the list is. */
  private readonly place = h('p', { class: 'dialog__foot board__place', attrs: { role: 'status' } });
  private readonly choices: Record<Side, HTMLInputElement>;
  private side: Side = 'everyone';
  private view: RankingView | null = null;
  private isCutOff = false;
  private isAsking = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** What is on the screen, so that nothing is drawn again without need. */
  private shown = '';

  constructor(
    private readonly accounts: Accounts,
    private readonly ask: () => Promise<Answer<RankingView>>,
    private readonly paint: PaintPortrait,
  ) {
    super('Leaderboard', 'dialog--board');
    const choice = (side: Side): HTMLInputElement => h('input', { type: 'radio', name: 'board', value: side, onchange: () => this.turnTo(side) });
    this.choices = { everyone: choice('everyone'), browser: choice('browser') };
    this.head.append(
      h(
        'div',
        { class: 'segments board__sides', attrs: { role: 'radiogroup', 'aria-label': 'Whose scores' } },
        ...(['everyone', 'browser'] as const).map((side) => h('label', {}, this.choices[side], h('span', {}, SIDES[side]))),
      ),
    );
    this.body.append(this.empty, this.table, this.note);
    this.element.append(this.place);
    this.element.addEventListener('close', () => clearTimeout(this.timer));
    accounts.watch(() => {
      if (this.isOpen) this.fill();
    });
  }

  openAt(side: Side): void {
    this.open();
    this.choices[side].checked = true;
    this.turnTo(side);
    this.body.scrollTop = 0;
  }

  private turnTo(side: Side): void {
    this.side = side;
    this.fill();
    if (side === 'everyone') void this.refresh();
    else clearTimeout(this.timer);
  }

  /** Asks the server for the latest list, again and again for as long as someone is looking. */
  private async refresh(): Promise<void> {
    clearTimeout(this.timer);
    if (this.isAsking) return;
    this.isAsking = true;
    const answer = await this.ask();
    this.isAsking = false;
    if (answer.ok) this.view = answer.data;
    // Whoever asks too often already has the latest list.
    this.isCutOff = !answer.ok && answer.error !== 'rate-limited';
    if (!this.isOpen || this.side !== 'everyone') return;
    this.fill();
    this.timer = setTimeout(() => void this.refresh(), answer.ok && answer.data.isComplete ? REFRESH_MS : RETRY_MS);
  }

  private fill(): void {
    const { side, view, isCutOff, accounts } = this;
    const board = side === 'browser' ? accounts.board : [];
    const shown = JSON.stringify([side, side === 'browser' ? board : view, isCutOff]);
    if (shown === this.shown) return;
    this.shown = shown;
    if (side === 'browser') this.fillWithBrowser(board);
    else this.fillWithEveryone(view);
  }

  private fillWithBrowser(board: BoardLine[]): void {
    const rows = board.map((line, i) => {
      const { id, kind, name } = line;
      const isOurs = kind === 'me' || kind === 'account';
      const who =
        kind === 'account'
          ? h('button', { class: 'board__switch', type: 'button', onclick: () => this.accounts.switchTo(id!) }, `Play as ${name}`)
          : h('span', { class: `board__who board__who--${kind}` }, WHO[kind]);
      return this.row({ ...line, rank: i + 1 }, isOurs, kind === 'me', who);
    });
    this.show(rows, [], 'Nobody has finished a match here yet. Play one, and you are number one.');
    setText(this.note, 'Every match in this browser, also those against bots. Only you can see this list.');
    show(this.place, false);
  }

  private fillWithEveryone(view: RankingView | null): void {
    const { isCutOff } = this;
    const row = (line: RankingLine): HTMLElement => {
      const isMe = line.rank === view?.me?.rank;
      return this.row(line, isMe, isMe, h('span', { class: `board__who ${isMe ? 'board__who--me' : ''}` }, isMe ? WHO.me : CAST[line.character].name));
    };
    const { top = [], me = null, total = 0, isKept = true, isComplete = false } = view ?? {};
    const waiting = isCutOff ? 'There is no connection to the game server right now. The list comes as soon as it is back.' : 'Loading the leaderboard.';
    this.show(top.map(row), me && me.rank > top.length ? [row(me)] : [], isComplete ? 'Nobody has finished a match online yet. Play one, and you are number one.' : waiting);
    setText(
      this.note,
      `Only online matches against other people count here, and everyone can see this list.${isKept ? '' : ' It starts over whenever the game server restarts.'}${isComplete || top.length === 0 ? '' : ' Older results are still on their way.'}`,
    );
    const place = me ? `You are number ${points(me.rank)} of ${points(total)}.` : 'Finish a match online, and you are on this list.';
    setText(this.place, isCutOff ? 'No connection. This is how it was before.' : place);
    show(this.place, top.length > 0);
  }

  private show(rows: HTMLElement[], own: HTMLElement[], message: string): void {
    this.lines.replaceChildren(...rows);
    this.own.replaceChildren(...own);
    setText(this.message, message);
    show(this.table, rows.length > 0);
    show(this.empty, rows.length === 0);
  }

  private row({ rank, name, character, best, wins, matches }: Profile & Omit<RankingLine, 'name' | 'character'>, isBlue: boolean, isMe: boolean, who: HTMLElement): HTMLElement {
    const face = portraitCanvas('board__face');
    // Whoever plays here is blue, just like in a match against a bot.
    this.paint(face, character, isBlue ? 0 : 1);
    return h(
      'tr',
      { class: isMe ? 'board__me' : '' },
      h('td', {}, h('span', { class: `medal medal--${rank}` }, points(rank))),
      h('th', { scope: 'row' }, h('div', { class: 'board__player' }, face, h('div', { class: 'board__names' }, h('b', {}, name), who))),
      h('td', { class: 'board__best' }, points(best)),
      h('td', { attrs: { 'aria-label': `${wins} of ${matches}` } }, h('b', {}, points(wins)), h('span', { class: 'board__of' }, points(matches))),
    );
  }
}
