import { MAX_NAME_LENGTH, ROOM_CODE_LENGTH, parseRoomCode } from '@bomberwaks/shared';
import type { Connection } from '../multiplayer/Connection';
import { Dialog } from './Dialog';
import { h, setText, show } from './dom';
import { icon } from './icons';
import { logo } from './Logo';
import { REFUSALS } from './messages';

export interface MenuActions {
  quickMatch(): void;
  cancelQuickMatch(): void;
  createRoom(): void;
  /** Resolves to a message if the room cannot be joined. */
  joinRoom(code: string): Promise<string | null>;
  rename(name: string): void;
  howToPlay(): void;
  settings(): void;
}

/** A name field. The menu and the "play online" window each have one. */
class NameField {
  readonly input: HTMLInputElement;
  readonly element: HTMLElement;

  constructor(onChange: (name: string) => void) {
    this.input = h('input', {
      class: 'field__input',
      maxLength: MAX_NAME_LENGTH,
      spellcheck: false,
      attrs: { autocomplete: 'nickname' },
      onchange: () => onChange(this.input.value),
      onkeydown: (event: KeyboardEvent) => {
        if (event.key === 'Enter') this.input.blur();
      },
    });
    this.element = h('label', { class: 'field' }, h('span', { class: 'field__label' }, 'Your name'), this.input);
  }

  set(name: string): void {
    if (document.activeElement !== this.input) this.input.value = name;
  }
}

/** Asks for a room code. */
export class JoinDialog extends Dialog {
  private readonly input: HTMLInputElement;
  private readonly error = h('p', { class: 'form-error', attrs: { role: 'alert' } });
  private readonly submit = h('button', { class: 'btn btn--red btn--wide', type: 'submit' }, 'Join room');

  constructor(private readonly actions: MenuActions) {
    super('Join a room', 'dialog--small');
    this.input = h('input', {
      class: 'code-input',
      maxLength: ROOM_CODE_LENGTH + 4,
      autocomplete: 'off',
      spellcheck: false,
      placeholder: 'ABC234',
      attrs: { 'aria-label': 'Room code', autocapitalize: 'characters', inputmode: 'text', enterkeyhint: 'go' },
      oninput: () => {
        setText(this.error, '');
        this.input.value = this.input.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
      },
    });
    this.body.append(
      h('p', {}, 'Type the six characters your friend sees in their lobby.'),
      h('form', { class: 'stack', onsubmit: (event: SubmitEvent) => void this.join(event) }, this.input, this.error, this.submit),
    );
  }

  openWith(code = ''): void {
    this.input.value = code;
    setText(this.error, '');
    this.open();
    this.input.focus();
  }

  private async join(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const code = parseRoomCode(this.input.value);
    if (!code) {
      const { length } = this.input.value;
      setText(this.error, length < ROOM_CODE_LENGTH ? `A room code has six characters. This one has ${length}.` : 'This cannot be a room code. They never contain I, L, O, 0 or 1.');
      this.input.focus();
      return;
    }
    this.submit.disabled = true;
    const problem = await this.actions.joinRoom(code);
    this.submit.disabled = false;
    if (problem) {
      setText(this.error, problem);
      this.input.select();
    } else {
      this.close();
    }
  }
}

/** The way in for new players: a name, and three ways to find an opponent. */
class PlayDialog extends Dialog {
  readonly name: NameField;

  constructor(actions: MenuActions, join: () => void) {
    super('Play online', 'dialog--play');
    this.name = new NameField((name) => actions.rename(name));
    const choice = (title: string, text: string, tone: string, symbol: 'bomb' | 'crown' | 'door', run: () => void) =>
      h(
        'button',
        {
          class: `choice choice--${tone}`,
          type: 'button',
          onclick: () => {
            this.close();
            run();
          },
        },
        h('span', { class: 'choice__icon' }, icon(symbol)),
        h('span', { class: 'choice__text' }, h('b', {}, title), h('span', {}, text)),
      );
    this.body.append(
      this.name.element,
      h(
        'div',
        { class: 'choices' },
        choice('Quick match', 'Play the next person who is looking for a game.', 'red', 'bomb', () => actions.quickMatch()),
        choice('Create private room', 'Get a code and send it to a friend.', 'blue', 'crown', () => actions.createRoom()),
        choice('Join room', 'Enter the code a friend sent you.', 'gold', 'door', join),
      ),
    );
  }
}

/** The start screen. */
export class Menu {
  readonly element: HTMLElement;
  readonly join: JoinDialog;
  private readonly play: PlayDialog;
  private readonly name: NameField;
  private readonly status = h('p', { class: 'menu__status', attrs: { role: 'status' } });
  private readonly statusText = h('span');
  private readonly buttons: HTMLButtonElement[];
  private readonly searching: Dialog;
  private readonly searchTime = h('p', { class: 'search__time' });
  private searchStartedAt = 0;

  constructor(actions: MenuActions) {
    this.join = new JoinDialog(actions);
    this.play = new PlayDialog(actions, () => this.join.openWith());
    this.name = new NameField((name) => actions.rename(name));

    const button = (text: string, tone: string, run: () => void) => h('button', { class: `btn ${tone}`, type: 'button', onclick: run }, text);
    const online = [
      button('Play online', 'btn--red btn--big', () => this.play.open()),
      button('Quick match', 'btn--blue', () => actions.quickMatch()),
      button('Join room', 'btn--blue', () => this.join.openWith()),
      button('Create private room', 'btn--blue btn--wide', () => actions.createRoom()),
    ];
    this.buttons = online;
    this.status.append(h('i', { class: 'dot' }), this.statusText);

    this.element = h(
      'main',
      { class: 'menu screen' },
      h(
        'div',
        { class: 'menu__label label' },
        h('div', { class: 'menu__crest' }, logo()),
        h(
          'div',
          { class: 'menu__actions' },
          this.name.element,
          online[0]!,
          h('div', { class: 'pair' }, online[1]!, online[2]!),
          online[3]!,
          h(
            'div',
            { class: 'pair' },
            button('How to play', 'btn--paper btn--small', () => actions.howToPlay()),
            button('Settings', 'btn--paper btn--small', () => actions.settings()),
          ),
        ),
        this.status,
      ),
    );

    this.searching = new (class extends Dialog {
      constructor(time: HTMLElement, cancel: () => void) {
        super('Looking for an opponent', 'dialog--small');
        this.body.append(
          h('div', { class: 'search__fuse' }, h('i')),
          time,
          h('p', {}, 'You will be paired with the next player who searches too.'),
          h('button', { class: 'btn btn--paper btn--wide', type: 'button', onclick: () => this.close() }, 'Cancel'),
        );
        this.onClose = cancel;
      }
    })(this.searchTime, () => {
      if (this.searchStartedAt) actions.cancelQuickMatch();
      this.searchStartedAt = 0;
    });
  }

  setSearching(on: boolean): void {
    if (on) {
      this.searchStartedAt = Date.now();
      this.searching.open();
    } else {
      this.searchStartedAt = 0;
      this.searching.close();
    }
  }

  closeDialogs(): void {
    this.play.close();
    this.join.close();
    this.setSearching(false);
  }

  /** The free part of the page, where the 3D scene should show the characters. */
  freeArea(width: number, height: number): { x: number; y: number; width: number; height: number } {
    const { right, top, width: used } = this.element.firstElementChild!.getBoundingClientRect();
    // A panel over the whole width sits at the bottom, otherwise at the left.
    if (used > width * 0.75) return { x: 0, y: 0, width, height: Math.max(80, top) };
    return { x: right, y: 0, width: width - right, height };
  }

  update(connection: Connection): void {
    const { state, playersOnline } = connection;
    const online = state === 'online';
    for (const button of this.buttons) if (button.disabled === online) button.disabled = !online;
    if (online) {
      this.name.set(connection.name);
      this.play.name.set(connection.name);
    }
    this.status.dataset.state = online ? 'online' : state === 'refused' || state === 'unconfigured' ? 'error' : 'busy';
    const text = {
      connecting: 'Connecting to the server',
      waking: 'Waking up the server. This can take a minute.',
      online: playersOnline > 1 ? `Connected. ${playersOnline} players online.` : 'Connected. You are the first one here.',
      reconnecting: 'Connection lost. Trying again.',
      replaced: 'You opened the game in another tab.',
      refused: connection.refusal ? (REFUSALS[connection.refusal] ?? 'The server refused the connection.') : '',
      unconfigured: 'This copy of the game has no server address yet. See the README.',
    }[state];
    setText(this.statusText, text);
    if (this.searchStartedAt) {
      const seconds = Math.floor((Date.now() - this.searchStartedAt) / 1000);
      setText(this.searchTime, `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    }
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }
}
