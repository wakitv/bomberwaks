import type { MatchResult, PlayerSlot, PlayerStats, RoomView, SeriesScore } from '@bomberwaks/shared';
import type { Viewport } from '../game/Stage';
import { freeAreaAround, h, setText, show } from './dom';
import { icon } from './icons';

export interface ResultActions {
  rematch(want: boolean): void;
  /** Back to the lobby, or to the choice of a bot. */
  lobby(): void;
  menu(): void;
  leaderboard(): void;
}

const ROWS: [string, (stats: PlayerStats) => number][] = [
  ['Score', (stats) => stats.score],
  ['Lives left', (stats) => stats.lives],
  ['Hits', (stats) => stats.hits],
  ['Crates', (stats) => stats.crates],
  ['Power-ups', (stats) => stats.pickups],
];

function explain(result: MatchResult): string {
  const { winner, reason, players } = result;
  if (winner === null) {
    if (reason === 'elimination') return 'The same moment took out both players.';
    if (reason === 'time') return 'Time ran out, and both had the same number of lives.';
    return 'The match was called off.';
  }
  const loser = players[winner === 0 ? 1 : 0].name;
  if (reason === 'time') return `Time ran out, and ${players[winner].name} had more lives left.`;
  if (reason === 'elimination') return `${loser} has no lives left.`;
  return `${loser} left the match.`;
}

/** The end of a match. */
export class Results {
  readonly element: HTMLElement;
  private readonly card: HTMLElement;
  private readonly title = h('h2', { class: 'results__title' });
  private readonly reason = h('p', { class: 'results__reason' });
  private readonly best = h('p', { class: 'results__best' }, 'New best score!');
  private readonly table = h('table', { class: 'scores' });
  private readonly series = h('p', { class: 'results__series' });
  private readonly hint = h('p', { class: 'results__hint', attrs: { role: 'status' } });
  private readonly rematch: HTMLButtonElement;
  private readonly lobby: HTMLButtonElement;
  private wanted = false;

  constructor(actions: ResultActions) {
    this.rematch = h('button', { class: 'btn btn--red btn--big', type: 'button', onclick: () => actions.rematch(!this.wanted) }, 'Rematch');
    this.lobby = h('button', { class: 'btn btn--blue', type: 'button', onclick: () => actions.lobby() }, 'Return to lobby');
    this.card = h(
      'section',
      { class: 'results__card label' },
      h(
        'header',
        { class: 'results__head' },
        h('div', { class: 'results__words' }, this.title, this.reason, this.best),
        h('button', { class: 'btn btn--icon results__board', type: 'button', title: 'Leaderboard', attrs: { 'aria-label': 'Leaderboard' }, onclick: () => actions.leaderboard() }, icon('cup')),
      ),
      h('div', { class: 'results__body' }, this.table, this.series),
      this.hint,
      h('div', { class: 'results__actions' }, this.rematch, h('div', { class: 'pair' }, this.lobby, h('button', { class: 'btn btn--paper', type: 'button', onclick: () => actions.menu() }, 'Main menu'))),
    );
    this.element = h('main', { class: 'results screen' }, this.card);
  }

  /** `isBest` says that whoever plays here has never scored as much in one match. */
  show(result: MatchResult, localSlot: PlayerSlot, isBest: boolean): void {
    const { winner, players } = result;
    show(this.best, isBest);
    this.card.dataset.winner = winner === null ? 'none' : String(winner);
    setText(this.title, winner === null ? 'Draw!' : winner === localSlot ? 'You win!' : `${players[winner].name} wins!`);
    setText(this.reason, explain(result));
    this.table.replaceChildren(
      h('thead', {}, h('tr', {}, h('td'), ...players.map((player, slot) => h('th', { class: `scores__name scores__name--${slot}`, scope: 'col' }, player.name)))),
      h('tbody', {}, ...ROWS.map(([label, read]) => h('tr', {}, h('th', { scope: 'row' }, label), ...players.map((player) => h('td', {}, String(read(player.stats))))))),
    );
  }

  update(room: RoomView | null, myId: string | null): void {
    const me = room?.members.find((member) => member?.playerId === myId);
    const other = room?.members.find((member) => member && member.playerId !== myId);
    const open = room?.phase === 'results' && !!me && !!other;
    this.wanted = !!me?.wantsRematch;
    show(this.rematch, open);
    if (open) this.rematch.disabled = !other.online;
    setText(this.rematch, this.wanted ? 'Cancel rematch' : 'Rematch');
    show(this.lobby, !!room);
    setText(this.lobby, 'Return to lobby');
    this.showSeries(open ? room.series : null);

    let hint = '';
    if (!room) hint = 'The room is closed.';
    else if (!other) hint = 'Your opponent has left the room.';
    else if (!open) hint = `${other.name} is back in the lobby.`;
    else if (!other.online) hint = `${other.name} lost connection.`;
    else if (other.wantsRematch) hint = `${other.name} wants a rematch!`;
    else if (this.wanted) hint = `Waiting for ${other.name} to accept.`;
    setText(this.hint, hint);
    show(this.hint, hint !== '');
  }

  /** After a match against a bot there is nobody to wait for. */
  updateSolo(series: SeriesScore): void {
    this.wanted = false;
    show(this.rematch, true);
    this.rematch.disabled = false;
    setText(this.rematch, 'Play again');
    show(this.lobby, true);
    setText(this.lobby, 'Change bot');
    this.showSeries(series);
    show(this.hint, false);
  }

  private showSeries(series: SeriesScore | null): void {
    const { wins, draws } = series ?? { wins: [0, 0], draws: 0 };
    show(this.series, wins[0]! + wins[1]! + draws > 1);
    setText(this.series, `Matches won: ${wins[0]} to ${wins[1]}${draws ? `, ${draws} drawn` : ''}`);
  }

  /** The free part of the page, where the winner stands. */
  freeArea(width: number, height: number): Viewport {
    return freeAreaAround(this.card, width, height);
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }
}
