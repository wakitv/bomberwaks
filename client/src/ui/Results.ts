import type { MatchResult, PlayerSlot, ResultLine, RoomView } from '@bomberwaks/shared';
import type { Viewport } from '../game/Stage';
import { freeAreaAround, h, setText, show } from './dom';
import { icon } from './icons';
import { listed } from './messages';

export interface ResultActions {
  rematch(want: boolean): void;
  lobby(): void;
  menu(): void;
  leaderboard(): void;
}

const PLACES = ['1st', '2nd', '3rd', '4th'];
const ROWS: [string, (line: ResultLine) => number][] = [
  ['Score', ({ stats }) => stats.score],
  ['Lives left', ({ stats }) => stats.lives],
  ['Hits', ({ stats }) => stats.hits],
  ['Crates', ({ stats }) => stats.crates],
  ['Power-ups', ({ stats }) => stats.pickups],
];

function explain({ winner, reason, players }: MatchResult): string {
  const isDuel = players.length === 2;
  if (winner === null) {
    const first = isDuel ? 'both' : listed(players.filter(({ place }) => place === 1).map(({ name }) => name));
    if (reason === 'elimination') return `The same moment took out ${isDuel ? 'both players' : first}.`;
    if (reason === 'time') return `Time ran out, and ${first} had the same number of lives.`;
    return 'The match was called off.';
  }
  const { name } = players[winner];
  if (reason === 'only-bots') return 'Only bots were left, so the best of them wins.';
  if (reason === 'time') return `Time ran out, and ${name} had ${isDuel ? 'more' : 'the most'} lives left.`;
  if (!isDuel) return `${name} is the last one standing.`;
  const loser = players[winner === 0 ? 1 : 0].name;
  return reason === 'elimination' ? `${loser} has no lives left.` : `${loser} left the match.`;
}

/** With four columns, a name that ends with four digits, like those of the bots, only fits in two lines. */
function inTwoLines(name: string): (string | HTMLElement)[] {
  const [, word, digits] = /^(.+?)(\d{4})$/.exec(name) ?? [];
  return word && digits ? [word, h('span', { class: 'scores__digits' }, digits)] : [name];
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
  /** Which of them we were. People may have other places in the room by now. */
  private localSlot: PlayerSlot = 0;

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
    this.localSlot = localSlot;
    show(this.best, isBest);
    if (winner === null) delete this.card.dataset.slot;
    else this.card.dataset.slot = String(winner);
    setText(this.title, winner === null ? 'Draw!' : winner === localSlot ? 'You win!' : `${players[winner].name} wins!`);
    setText(this.reason, explain(result));
    // A duel has a blue and a red side. More players stand in the order of their places.
    const isDuel = players.length === 2;
    const columns = players.map((player, slot) => ({ player, slot })).sort((a, b) => (isDuel ? 0 : a.player.place - b.player.place));
    this.table.classList.toggle('scores--squad', !isDuel);
    const row = (label: string, read: (line: ResultLine) => string): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, label), ...columns.map(({ player }) => h('td', {}, read(player))));
    this.table.replaceChildren(
      h('thead', {}, h('tr', {}, h('td'), ...columns.map(({ player, slot }) => h('th', { class: `scores__name scores__name--${slot}`, scope: 'col', title: player.name, attrs: { 'data-slot': String(slot) } }, ...(isDuel ? [player.name] : inTwoLines(player.name)))))),
      h('tbody', {}, ...(isDuel ? [] : [row('Place', ({ place }) => PLACES[place - 1]!)]), ...ROWS.map(([label, read]) => row(label, (line) => String(read(line))))),
    );
  }

  update(room: RoomView | null, myId: string | null, now: number): void {
    const members = room?.members ?? [];
    const me = members.find((member) => member?.playerId === myId);
    const others = members.filter((member) => member !== null && member.playerId !== myId).map((member) => member!);
    const isOpen = room?.phase === 'results' && !!me && members.every(Boolean);
    const isDuel = members.length === 2;
    this.wanted = !!me?.wantsRematch;
    show(this.rematch, isOpen);
    this.rematch.disabled = others.some(({ online }) => !online);
    setText(this.rematch, this.wanted ? 'Cancel rematch' : 'Rematch');
    show(this.lobby, !!room);

    const { wins, draws } = room?.series ?? { wins: [0, 0], draws: 0 };
    const total = wins.reduce((sum, count) => sum + count, draws);
    show(this.series, isOpen && total > 1);
    setText(this.series, isDuel ? `Matches won: ${wins[0]} to ${wins[1]}${draws ? `, ${draws} drawn` : ''}` : `You have won ${wins[this.localSlot]} of ${total} matches here.`);

    // A bot always wants to play again, so there is nothing to say about it.
    const people = others.filter(({ isBot }) => !isBot);
    const away = people.filter(({ online }) => !online).map(({ name }) => name);
    const keen = people.filter(({ wantsRematch }) => wantsRematch).map(({ name }) => name);
    const undecided = people.filter(({ wantsRematch }) => !wantsRematch).map(({ name }) => name);
    const left = Math.max(1, Math.ceil(((room?.rematchEndsAt ?? now) - now) / 1000));
    const seconds = `${left} ${left === 1 ? 'second' : 'seconds'}`;
    let hint = '';
    if (!room) hint = 'The room is closed.';
    else if (isDuel && others.length === 0) hint = 'Your opponent has left the room.';
    else if (!isOpen) hint = isDuel ? `${others[0]!.name} is back in the lobby.` : 'The room is back in the lobby.';
    else if (away.length > 0) hint = `${listed(away)} lost connection.`;
    else if (this.wanted) hint = undecided.length > 0 ? `Waiting for ${listed(undecided)} to accept. Back to the main menu in ${seconds}.` : '';
    else if (keen.length > 0) hint = `${listed(keen)} ${keen.length === 1 ? 'wants' : 'want'} a rematch! You have ${seconds} to accept.`;
    setText(this.hint, hint);
    show(this.hint, hint !== '');
  }

  /** The free part of the page, where the winner stands. */
  freeArea(width: number, height: number): Viewport {
    return freeAreaAround(this.card, width, height);
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }
}
