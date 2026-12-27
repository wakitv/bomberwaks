import { MAX_NAME_LENGTH, ROOM_CODE_LENGTH, parseRoomCode } from '@bomberwaks/shared';
import type { Account } from '../accounts';
import type { PaintPortrait } from '../game/Portraits';
import type { Connection } from '../multiplayer/Connection';
import { choice } from './controls';
import { Dialog } from './Dialog';
import { freeAreaAround, h, setText, show } from './dom';
import { points } from './Leaderboard';
import { logo } from './Logo';
import { REFUSALS } from './messages';
import { portraitCanvas } from './portrait';

export interface MenuActions {
  quickMatch(): void;
  cancelQuickMatch(): void;
  createRoom(): void;
  /** Resolves to a message if the room cannot be joined. */
  joinRoom(code: string): Promise<string | null>;
  /** Someone has typed a name. */
  rename(name: string): void;
  chooseCharacter(): void;
  solo(): void;
  leaderboard(): void;
  howToPlay(): void;
  settings(): void;
}

/** Who is playing: a face and a name. The menu and the "play online" window each have one. */
class ProfileField {
  readonly element: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly face = portraitCanvas();
  private readonly best = h('span', { class: 'me__best' });

  constructor(
    onRename: (name: string) => void,
    onFace: () => void,
    private readonly paint: PaintPortrait,
  ) {
    this.input = h('input', {
      class: 'field__input',
      maxLength: MAX_NAME_LENGTH,
      spellcheck: false,
      attrs: { autocomplete: 'nickname' },
      onchange: () => onRename(this.input.value),
      onkeydown: (event: KeyboardEvent) => {
        if (event.key === 'Enter') this.input.blur();
      },
    });
    this.element = h(
      'div',
      { class: 'me' },
      h('button', { class: 'me__face', type: 'button', title: 'Change character', attrs: { 'aria-label': 'Change character' }, onclick: onFace }, this.face, h('span', { class: 'me__change' }, 'Change')),
      h('label', { class: 'me__name' }, h('span', { class: 'me__label' }, 'Your name'), this.best, this.input),
    );
  }

  set({ name, character, best }: Account): void {
    if (document.activeElement !== this.input) this.input.value = name;
    this.paint(this.face, character, 0);
    show(this.best, best > 0);
    setText(this.best, `Best score ${points(best)}`);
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
  readonly profile: ProfileField;

  constructor(actions: MenuActions, join: () => void, paint: PaintPortrait) {
    super('Play online', 'dialog--play');
    const then = (run: () => void) => () => {
      this.close();
      run();
    };
    this.profile = new ProfileField((name) => actions.rename(name), then(() => actions.chooseCharacter()), paint);
    this.body.append(
      this.profile.element,
      h(
        'div',
        { class: 'choices' },
        choice('Quick match', 'Play the next person who is looking for a game.', 'red', 'bomb', then(() => actions.quickMatch())),
        choice('Create private room', 'Get a code and send it to a friend.', 'blue', 'crown', then(() => actions.createRoom())),
        choice('Join room', 'Enter the code a friend sent you.', 'gold', 'door', then(join)),
      ),
    );
  }
}

/** The start screen. */
export class Menu {
  readonly element: HTMLElement;
  readonly join: JoinDialog;
  private readonly play: PlayDialog;
  private readonly profile: ProfileField;
  private readonly status = h('p', { class: 'menu__status', attrs: { role: 'status' } });
  private readonly statusText = h('span');
  private readonly buttons: HTMLButtonElement[];
  private readonly searching: Dialog;
  private readonly searchTime = h('p', { class: 'search__time' });
  private searchStartedAt = 0;

  constructor(actions: MenuActions, paint: PaintPortrait) {
    this.join = new JoinDialog(actions);
    this.play = new PlayDialog(actions, () => this.join.openWith(), paint);
    this.profile = new ProfileField((name) => actions.rename(name), () => actions.chooseCharacter(), paint);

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
          this.profile.element,
          online[0]!,
          h('div', { class: 'pair' }, online[1]!, online[2]!),
          online[3]!,
          h('div', { class: 'pair' }, button('Solo vs bot', 'btn--gold', () => actions.solo()), button('Leaderboard', 'btn--gold', () => actions.leaderboard())),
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
    return freeAreaAround(this.element.firstElementChild!, width, height);
  }

  setAccount(account: Account): void {
    this.profile.set(account);
    this.play.profile.set(account);
  }

  update(connection: Connection): void {
    const { state, playersOnline } = connection;
    const online = state === 'online';
    const isTrying = navigator.onLine ? 'Connection lost. Trying again.' : 'No internet. You can still play against a bot.';
    for (const button of this.buttons) if (button.disabled === online) button.disabled = !online;
    this.status.dataset.state = online ? 'online' : state === 'refused' || state === 'unconfigured' ? 'error' : 'busy';
    const text = {
      connecting: navigator.onLine ? 'Connecting to the server' : isTrying,
      waking: navigator.onLine ? 'Waking up the server. This can take a minute.' : isTrying,
      online: playersOnline > 1 ? `Connected. ${playersOnline} players online.` : 'Connected. You are the first one here.',
      reconnecting: isTrying,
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
