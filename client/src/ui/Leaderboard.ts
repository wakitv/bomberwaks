import type { GameMode, Profile, RankingLine, RankingView } from '@bomberwaks/shared';
import type { Accounts, BoardLine } from '../accounts';
import type { PaintPortrait } from '../game/Portraits';
import type { Answer } from '../multiplayer/Connection';
import { CAST } from './cast';
import { Dialog } from './Dialog';
import { h, setText, show } from './dom';
import { icon } from './icons';
import { portraitCanvas } from './portrait';

/** 'everyone' comes from the server. 'browser' is what was played here. */
type Side = 'everyone' | 'browser';

/** How often the shared list is asked for while someone looks at it, and how soon again if that did not work. */
const REFRESH_MS = 10_000;
const RETRY_MS = 3000;

const BOARDS: Readonly<Record<GameMode, string>> = { duel: '2 players', squad: '4 players' };
const SIDES: Readonly<Record<Side, string>> = { everyone: 'Everyone', browser: 'This browser' };
const WHO: Readonly<Record<Exclude<BoardLine['kind'], 'account'>, string>> = { me: 'You', rival: 'Met online', bot: 'Met online' };

export const points = (score: number): string => score.toLocaleString('en-US');
/** A total never stops growing, but its column does. */
const total = (score: number): string => (score < 1_000_000 ? points(score) : score.toLocaleString('en-US', { notation: 'compact', minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** The best players of each mode: all of them on one side, and those of this browser on the other. */
export class Leaderboard extends Dialog {
  private readonly lines = h('tbody');
  /** Whoever plays here, if they are too far down for the list. */
  private readonly own = h('tbody', { class: 'board__own' });
  private readonly table = h(
    'table',
    { class: 'board' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', title: 'Rank' }, '#'), h('th', { scope: 'col' }, 'Player'), h('th', { scope: 'col', title: 'All matches added up' }, h('span', { class: 'board__more' }, 'Total '), 'Score'), h('th', { scope: 'col' }, 'Won'))),
    this.lines,
    this.own,
  );
  private readonly message = h('p');
  private readonly empty = h('div', { class: 'board__empty' }, icon('cup'), this.message);
  private readonly note = h('p', { class: 'board__note' });
  /** Always in sight, however long the list is. */
  private readonly place = h('p', { class: 'dialog__foot board__place', attrs: { role: 'status' } });
  private readonly sides: Record<Side, HTMLInputElement>;
  private readonly modes: Record<GameMode, HTMLInputElement>;
  private side: Side = 'everyone';
  private mode: GameMode = 'duel';
  /** The latest list of each mode. */
  private readonly views = new Map<GameMode, RankingView>();
  private isCutOff = false;
  private isAsking = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** What is on the screen, so that nothing is drawn again without need. */
  private shown = '';

  constructor(
    private readonly accounts: Accounts,
    private readonly ask: (mode: GameMode) => Promise<Answer<RankingView>>,
    private readonly paint: PaintPortrait,
  ) {
    super('Leaderboard', 'dialog--board');
    this.modes = {
      duel: h('input', { type: 'radio', name: 'board-mode', value: 'duel', onchange: () => this.turnTo(this.side, 'duel') }),
      squad: h('input', { type: 'radio', name: 'board-mode', value: 'squad', onchange: () => this.turnTo(this.side, 'squad') }),
    };
    this.sides = {
      everyone: h('input', { type: 'radio', name: 'board', value: 'everyone', onchange: () => this.turnTo('everyone', this.mode) }),
      browser: h('input', { type: 'radio', name: 'board', value: 'browser', onchange: () => this.turnTo('browser', this.mode) }),
    };
    this.head.append(
      h(
        'div',
        { class: 'board__choice' },
        h('div', { class: 'segments', attrs: { role: 'radiogroup', 'aria-label': 'Mode' } }, ...(['duel', 'squad'] as const).map((mode) => h('label', {}, this.modes[mode], h('span', {}, BOARDS[mode])))),
        h('div', { class: 'segments', attrs: { role: 'radiogroup', 'aria-label': 'Whose scores' } }, ...(['everyone', 'browser'] as const).map((side) => h('label', {}, this.sides[side], h('span', {}, SIDES[side])))),
      ),
    );
    this.body.append(this.empty, this.table, this.note);
    this.element.append(this.place);
    this.element.addEventListener('close', () => clearTimeout(this.timer));
    accounts.watch(() => {
      if (this.isOpen) this.fill();
    });
  }

  openAt(mode: GameMode): void {
    this.open();
    this.sides.everyone.checked = true;
    this.modes[mode].checked = true;
    this.turnTo('everyone', mode);
  }

  private turnTo(side: Side, mode: GameMode): void {
    this.side = side;
    this.mode = mode;
    this.fill();
    this.body.scrollTop = 0;
    if (side === 'everyone') void this.refresh();
    else clearTimeout(this.timer);
  }

  /** Asks the server for the latest list, again and again for as long as someone is looking. */
  private async refresh(): Promise<void> {
    clearTimeout(this.timer);
    if (this.isAsking) return;
    this.isAsking = true;
    const { mode } = this;
    const answer = await this.ask(mode);
    this.isAsking = false;
    if (answer.ok) this.views.set(mode, answer.data);
    // Whoever asks too often already has the latest list.
    this.isCutOff = !answer.ok && answer.error !== 'rate-limited';
    if (!this.isOpen || this.side !== 'everyone') return;
    this.fill();
    if (mode !== this.mode) {
      // Turned to the other list while this one was on its way.
      void this.refresh();
      return;
    }
    this.timer = setTimeout(() => void this.refresh(), answer.ok && answer.data.isComplete ? REFRESH_MS : RETRY_MS);
  }

  private fill(): void {
    const { side, mode, isCutOff, accounts } = this;
    const view = this.views.get(mode) ?? null;
    const board = side === 'browser' ? accounts.board(mode) : [];
    const shown = JSON.stringify([side, mode, side === 'browser' ? board : view, isCutOff]);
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
      return this.row({ ...line, isBot: kind === 'bot', rank: i + 1 }, isOurs, kind === 'me', who);
    });
    this.show(rows, [], `Nobody has finished a match with ${BOARDS[this.mode]} here yet. Play one, and you are number one.`);
    setText(this.note, 'What was played in this browser. The score of every match is added up. Only you can see this list.');
    show(this.place, false);
  }

  private fillWithEveryone(view: RankingView | null): void {
    const { isCutOff } = this;
    const row = (line: RankingLine): HTMLElement => {
      const isMe = line.rank === view?.me?.rank;
      // For a few minutes after an update, the page can be newer than the server.
      return this.row({ ...line, score: line.score ?? line.best }, isMe, isMe, h('span', { class: `board__who ${isMe ? 'board__who--me' : ''}` }, isMe ? WHO.me : CAST[line.character].name));
    };
    const { top = [], me = null, total = 0, isKept = true, isComplete = false } = view ?? {};
    const waiting = isCutOff ? 'There is no connection to the game server right now. The list comes as soon as it is back.' : 'Loading the leaderboard.';
    this.show(top.map(row), me && me.rank > top.length ? [row(me)] : [], isComplete ? `Nobody has finished a match with ${BOARDS[this.mode]} yet. Play one, and you are number one.` : waiting);
    setText(
      this.note,
      `Everyone can see this list. Matches against other players/bots count too, and the players/bots have their own places on it. The score of every match is added up.${isKept ? '' : ' It starts over whenever the game server restarts.'}${isComplete || top.length === 0 ? '' : ' Older results are still on their way.'}`,
    );
    const place = me ? `You are number ${points(me.rank)} of ${points(total)}.` : `Finish a match with ${BOARDS[this.mode]}, and you are on this list.`;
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

  private row({ rank, name, character, score, wins, matches }: Profile & Omit<RankingLine, 'name' | 'character' | 'best'>, isBlue: boolean, isMe: boolean, who: HTMLElement): HTMLElement {
    const face = portraitCanvas('board__face');
    this.paint(face, character, isBlue ? 0 : 1);
    return h(
      'tr',
      { class: isMe ? 'board__me' : '' },
      h('td', {}, h('span', { class: `medal medal--${rank}` }, points(rank))),
      h('th', { scope: 'row' }, h('div', { class: 'board__player' }, face, h('div', { class: 'board__names' }, h('b', {}, name), who))),
      h('td', { class: 'board__score' }, total(score)),
      h('td', { attrs: { 'aria-label': `${wins} of ${matches}` } }, h('b', {}, points(wins)), h('span', { class: 'board__of' }, points(matches))),
    );
  }
}
