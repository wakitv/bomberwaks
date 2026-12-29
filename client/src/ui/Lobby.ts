import { slotsOf, type PlayerSlot, type RoomView } from '@bomberwaks/shared';
import type { Viewport } from '../game/Stage';
import { CAST } from './cast';
import { copyText, h, replay, setText, show } from './dom';
import { icon } from './icons';
import { MODE_NAMES, listed } from './messages';

export interface LobbyActions {
  setReady(ready: boolean): void;
  chooseCharacter(): void;
  leave(): void;
  notify(text: string): void;
}

/** One player's place: a label with a window into the 3D world. */
class Seat {
  readonly element: HTMLElement;
  readonly window = h('div', { class: 'seat__window' });
  private readonly name = h('h3', { class: 'seat__name' });
  private readonly link = h('p', { class: 'seat__link' });
  /** The character, and what it can do. */
  private readonly role = h('p', { class: 'seat__cast' });
  /** Small screens leave this out: the green dot says the same. */
  private readonly connected = h('span', { class: 'seat__connected' }, 'Connected, ');
  private readonly state = h('span', { class: 'seat__state' });
  private readonly host = h('span', { class: 'seat__host' });
  private readonly you = h('span', {}, 'You');
  private readonly stamp = h('div', { class: 'stamp' }, 'Ready');
  private readonly empty = h('p', { class: 'seat__empty' }, 'Waiting for a player');
  private readonly change: HTMLButtonElement;

  constructor(
    readonly slot: PlayerSlot,
    chooseCharacter: () => void,
  ) {
    this.change = h('button', { class: 'btn btn--gold btn--small seat__change', type: 'button', title: 'Choose character', attrs: { 'aria-label': 'Choose character' }, onclick: chooseCharacter }, 'Choose');
    this.link.append(h('i', { class: 'dot' }), this.connected, this.state);
    this.window.append(this.change, this.stamp, this.empty);
    this.element = h(
      'article',
      { class: `seat seat--${slot}`, attrs: { 'data-slot': String(slot) } },
      h('header', { class: 'seat__head' }, h('b', {}, `Player ${slot + 1}`), h('span', { class: 'seat__role' }, this.host, this.you)),
      this.window,
      h('div', { class: 'seat__foot' }, this.name, this.role, this.link),
    );
  }

  /** `canChoose` is false for whoever has picked their character already. */
  update(room: RoomView, myId: string | null, canChoose: boolean): void {
    const member = room.members[this.slot];
    this.element.classList.toggle('seat--empty', !member);
    show(this.empty, !member);
    setText(this.name, member?.name ?? 'Open place');
    const isMe = !!member && member.playerId === myId;
    show(this.you, isMe);
    show(this.host, !!member?.isHost);
    setText(this.host, isMe ? 'Host, ' : 'Host');
    show(this.link, !!member);
    this.link.dataset.state = member?.online ? 'online' : 'busy';
    const ready = !!member?.ready;
    show(this.connected, !!member?.online && !ready);
    setText(this.state, !member?.online ? 'Lost connection' : ready ? 'Ready to play' : 'not ready');
    if (ready && this.stamp.hidden) replay(this.stamp, 'stamp--hit');
    show(this.stamp, ready);
    // Whoever is ready has made up their mind.
    show(this.change, isMe && !ready && canChoose);
    show(this.role, !!member);
    if (!member || this.role.dataset.shows === member.character) return;
    this.role.dataset.shows = member.character;
    const { name, ability } = CAST[member.character];
    this.role.title = ability.text;
    this.role.replaceChildren(icon(ability.icon), h('span', {}, `${name}: ${ability.name}`));
  }
}

/** The room before a match. */
export class Lobby {
  readonly element: HTMLElement;
  /** The label with the room code. */
  readonly ticket: HTMLElement;
  private seats: Seat[] = [];
  private readonly table = h('div', { class: 'seats' });
  private readonly heading = h('p', { class: 'ticket__title' });
  private readonly code = h('p', { class: 'ticket__code' });
  private readonly share: HTMLElement;
  private readonly series = h('p', { class: 'versus__score' });
  private readonly hint = h('p', { class: 'lobby__hint', attrs: { role: 'status' } });
  private readonly ready: HTMLButtonElement;
  private room: RoomView | null = null;
  private iAmReady = false;

  constructor(
    private readonly actions: LobbyActions,
    soundButton: HTMLElement,
  ) {
    this.share = h(
      'div',
      { class: 'ticket__share' },
      h('button', { class: 'btn btn--paper btn--small', type: 'button', onclick: () => void this.copy('code') }, icon('copy'), 'Copy code'),
      h('button', { class: 'btn btn--gold btn--small', type: 'button', onclick: () => void this.copy('link') }, icon('link'), 'Copy invite link'),
    );
    this.ready = h('button', { class: 'btn btn--gold btn--big', type: 'button', onclick: () => actions.setReady(!this.iAmReady) }, 'Ready');
    this.ticket = h('header', { class: 'ticket label' }, this.heading, this.code, this.share, soundButton);
    this.element = h(
      'main',
      { class: 'lobby screen' },
      this.ticket,
      this.table,
      this.hint,
      h(
        'footer',
        { class: 'lobby__actions' },
        h('button', { class: 'btn btn--paper', type: 'button', onclick: () => actions.leave() }, icon('door'), 'Leave'),
        this.ready,
      ),
    );
  }

  /** One place for each player the mode needs. */
  private setTable(room: RoomView): void {
    if (this.seats.length === room.members.length) return;
    this.seats = slotsOf(room.members).map((slot) => new Seat(slot, () => this.actions.chooseCharacter()));
    const [first, ...others] = this.seats.map(({ element }) => element);
    this.table.dataset.places = String(this.seats.length);
    if (room.mode === 'duel') this.table.replaceChildren(first!, h('div', { class: 'versus' }, h('span', {}, 'VS'), this.series), ...others);
    else this.table.replaceChildren(first!, ...others);
  }

  update(room: RoomView, myId: string | null, canChoose: boolean): void {
    this.room = room;
    this.setTable(room);
    for (const seat of this.seats) seat.update(room, myId, canChoose);
    const me = room.members.find((member) => member?.playerId === myId);
    const others = room.members.filter((member) => member !== null && member.playerId !== myId).map((member) => member!);
    const open = room.members.length - others.length - 1;
    const isPrivate = room.kind === 'private';
    setText(this.heading, isPrivate ? 'Room code' : `Quick match, ${MODE_NAMES[room.mode]}`);
    if (this.code.dataset.code !== room.code) {
      this.code.dataset.code = room.code;
      this.code.setAttribute('aria-label', [...room.code].join(' '));
      this.code.replaceChildren(...[...room.code].map((symbol) => h('span', {}, symbol)));
    }
    show(this.code, isPrivate);
    show(this.share, isPrivate && open > 0);

    const { wins, draws } = room.series;
    show(this.series, wins[0] + wins[1] + draws > 0);
    setText(this.series, `${wins[0]} : ${wins[1]}`);

    this.iAmReady = !!me?.ready;
    setText(this.ready, this.iAmReady ? 'Not ready' : 'Ready');
    this.ready.classList.toggle('btn--gold', !this.iAmReady);
    this.ready.classList.toggle('btn--paper', this.iAmReady);

    const everyone = room.mode === 'squad' ? 'everyone is' : 'you are both';
    const away = others.filter(({ online }) => !online).map(({ name }) => name);
    const undecided = others.filter(({ ready }) => !ready).map(({ name }) => name);
    let hint: string;
    if (open > 0 && !isPrivate) hint = 'Your opponent left. Leave the room to search again.';
    else if (open > 1) hint = `Send the code to your friends. ${open} more can join, and the match needs all four.`;
    else if (open > 0) hint = `Send the code to a friend. The match starts as soon as ${everyone} ready.`;
    else if (away.length > 0) hint = `${listed(away)} lost connection. Their place is kept for a moment.`;
    else if (!me?.ready) hint = undecided.length === 0 && others.length === 1 ? `${others[0]!.name} is ready. The match starts when you are too.` : undecided.length === 0 ? 'Everyone else is ready. The match starts when you are too.' : `The match starts as soon as ${everyone} ready.`;
    else hint = undecided.length === 0 ? 'Here we go!' : `Waiting for ${listed(undecided)} to be ready.`;
    setText(this.hint, hint);
  }

  /** Where on the page the portraits belong. Their edges end under the printed border. */
  windows(): Viewport[] {
    return this.seats.map((seat) => {
      const { left, top, width, height } = seat.window.getBoundingClientRect();
      return { x: left + 1.5, y: top - 1.5, width: width - 3, height: height + 3 };
    });
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }

  private async copy(what: 'code' | 'link'): Promise<void> {
    if (!this.room) return;
    const { code } = this.room;
    const text = what === 'code' ? code : `${location.origin}${location.pathname}#room=${code}`;
    if (what === 'link' && navigator.share && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({ title: 'Bomberwaks', text: `Play Bomberwaks with me. Room code: ${code}`, url: text });
        return;
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
      }
    }
    const copied = await copyText(text);
    this.actions.notify(copied ? (what === 'code' ? 'Room code copied.' : 'Invite link copied. Send it to a friend.') : `Copying is blocked here. ${what === 'code' ? 'The code is' : 'The link is'} ${text}`);
  }
}
