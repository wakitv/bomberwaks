import type { Pair, PlayerSlot, RoomView } from '@bomberwaks/shared';
import type { Viewport } from '../game/Stage';
import { CAST } from './cast';
import { copyText, h, replay, setText, show } from './dom';
import { icon } from './icons';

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
  private readonly empty = h('p', { class: 'seat__empty' }, 'Waiting for a second player');
  private readonly change: HTMLButtonElement;

  constructor(
    readonly slot: PlayerSlot,
    chooseCharacter: () => void,
  ) {
    this.change = h('button', { class: 'btn btn--gold btn--small seat__change', type: 'button', title: 'Change character', attrs: { 'aria-label': 'Change character' }, onclick: chooseCharacter }, 'Change');
    this.link.append(h('i', { class: 'dot' }), this.connected, this.state);
    this.window.append(this.change, this.stamp, this.empty);
    this.element = h(
      'article',
      { class: `seat seat--${slot}` },
      h('header', { class: 'seat__head' }, h('b', {}, `Player ${slot + 1}`), h('span', { class: 'seat__role' }, this.host, this.you)),
      this.window,
      h('div', { class: 'seat__foot' }, this.name, this.role, this.link),
    );
  }

  update(room: RoomView, myId: string | null): void {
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
    show(this.change, isMe && !ready);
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
  private readonly seats: Pair<Seat>;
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
    const choose = (): void => actions.chooseCharacter();
    this.seats = [new Seat(0, choose), new Seat(1, choose)];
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
      h('div', { class: 'seats' }, this.seats[0].element, h('div', { class: 'versus' }, h('span', {}, 'VS'), this.series), this.seats[1].element),
      this.hint,
      h(
        'footer',
        { class: 'lobby__actions' },
        h('button', { class: 'btn btn--paper', type: 'button', onclick: () => actions.leave() }, icon('door'), 'Leave'),
        this.ready,
      ),
    );
  }

  update(room: RoomView, myId: string | null): void {
    this.room = room;
    for (const seat of this.seats) seat.update(room, myId);
    const me = room.members.find((member) => member?.playerId === myId);
    const other = room.members.find((member) => member && member.playerId !== myId);
    const isPrivate = room.kind === 'private';
    setText(this.heading, isPrivate ? 'Room code' : 'Quick match');
    if (this.code.dataset.code !== room.code) {
      this.code.dataset.code = room.code;
      this.code.setAttribute('aria-label', [...room.code].join(' '));
      this.code.replaceChildren(...[...room.code].map((symbol) => h('span', {}, symbol)));
    }
    show(this.code, isPrivate);
    show(this.share, isPrivate && !other);

    const { wins, draws } = room.series;
    const played = wins[0] + wins[1] + draws > 0;
    show(this.series, played);
    if (played) setText(this.series, `${wins[0]} : ${wins[1]}`);

    this.iAmReady = !!me?.ready;
    setText(this.ready, this.iAmReady ? 'Not ready' : 'Ready');
    this.ready.classList.toggle('btn--gold', !this.iAmReady);
    this.ready.classList.toggle('btn--paper', this.iAmReady);

    let hint: string;
    if (!other) hint = isPrivate ? 'Send the code to a friend. The match starts as soon as you are both ready.' : 'Your opponent left. Leave the room to search again.';
    else if (!other.online) hint = `${other.name} lost connection. Their place is kept for a moment.`;
    else if (!me?.ready) hint = other.ready ? `${other.name} is ready. The match starts when you are too.` : 'The match starts as soon as you are both ready.';
    else hint = other.ready ? 'Here we go!' : `Waiting for ${other.name} to be ready.`;
    setText(this.hint, hint);
  }

  /** Where on the page the two portraits belong. Their edges end under the printed border. */
  windows(): Pair<Viewport> {
    return this.seats.map((seat) => {
      const { left, top, width, height } = seat.window.getBoundingClientRect();
      return { x: left + 1.5, y: top - 1.5, width: width - 3, height: height + 3 };
    }) as Pair<Viewport>;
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
