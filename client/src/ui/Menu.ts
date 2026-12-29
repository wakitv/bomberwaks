import { MAX_NAME_LENGTH, ROOM_CODE_LENGTH, parseRoomCode, withScheme } from '@bomberwaks/shared';
import type { Account } from '../accounts';
import type { PaintPortrait } from '../game/Portraits';
import { LINKS } from '../links';
import type { Connection } from '../multiplayer/Connection';
import type { SettingsStore } from '../settings';
import { choice, modeSwitch } from './controls';
import { Dialog } from './Dialog';
import { freeAreaAround, h, setText, show } from './dom';
import { icon } from './icons';
import { points } from './Leaderboard';
import { logo } from './Logo';
import { REFUSALS } from './messages';
import { portraitCanvas } from './portrait';

export interface MenuActions {
  /** These two are about the mode in the settings. */
  quickMatch(): void;
  createRoom(): void;
  /** Resolves to a message if the room cannot be joined. */
  joinRoom(code: string): Promise<string | null>;
  /** Someone has typed a name, which only works once. */
  rename(name: string): void;
  /** Someone would like a name from the game. */
  suggestName(): void;
  /** To another account in this browser, or to a new one. */
  accounts(): void;
  chooseCharacter(): void;
  leaderboard(): void;
  howToPlay(): void;
  settings(): void;
}

/** Who is playing: a face and a name. The menu and the "play online" window each have one. */
class ProfileField {
  readonly element: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly portrait = portraitCanvas();
  private readonly best = h('span', { class: 'me__best' });
  private readonly dice: HTMLElement;
  private readonly choose = h('span', { class: 'me__change' }, 'Choose');
  private readonly face: HTMLButtonElement;

  constructor(
    { rename, suggestName, accounts }: Pick<MenuActions, 'rename' | 'suggestName' | 'accounts'>,
    onFace: () => void,
    private readonly paint: PaintPortrait,
  ) {
    this.input = h('input', {
      class: 'field__input',
      maxLength: MAX_NAME_LENGTH,
      spellcheck: false,
      attrs: { autocomplete: 'nickname' },
      onchange: () => rename(this.input.value),
      onkeydown: (event: KeyboardEvent) => {
        if (event.key === 'Enter') this.input.blur();
      },
    });
    this.face = h('button', { class: 'me__face', type: 'button', title: 'Choose character', attrs: { 'aria-label': 'Choose character' }, onclick: onFace }, this.portrait, this.choose);
    this.dice = h('button', { class: 'me__button', type: 'button', title: 'Suggest a name', attrs: { 'aria-label': 'Suggest a name' }, onclick: suggestName }, icon('dice'));
    this.element = h(
      'div',
      { class: 'me' },
      this.face,
      h(
        'div',
        { class: 'me__name' },
        h('label', {}, h('span', { class: 'me__label' }, 'Your name'), this.best, this.input),
        h('div', { class: 'me__buttons' }, this.dice, h('button', { class: 'me__button', type: 'button', title: 'Accounts', attrs: { 'aria-label': 'Accounts' }, onclick: accounts }, icon('people'))),
      ),
    );
  }

  set({ name, character, isNameSuggested, isCharacterPicked }: Account, best: number): void {
    if (document.activeElement !== this.input || !isNameSuggested) this.input.value = name;
    // A name that was chosen stays for good.
    this.input.readOnly = !isNameSuggested;
    show(this.dice, isNameSuggested);
    // The same goes for the character.
    this.face.disabled = isCharacterPicked;
    show(this.choose, !isCharacterPicked);
    this.paint(this.portrait, character, 0);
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

/** The way in for new players: a name, a mode, and three ways to find someone to play with. */
class PlayDialog extends Dialog {
  readonly profile: ProfileField;

  constructor(actions: MenuActions, store: SettingsStore, join: () => void, paint: PaintPortrait) {
    super('Play online', 'dialog--play');
    const then = (run: () => void) => () => {
      this.close();
      run();
    };
    this.profile = new ProfileField(actions, then(() => actions.chooseCharacter()), paint);
    this.body.append(
      this.profile.element,
      modeSwitch(store, 'mode-play'),
      h(
        'div',
        { class: 'choices' },
        choice('Quick match', 'Play whoever is looking for a game right now.', 'red', 'bomb', then(() => actions.quickMatch())),
        choice('Create private room', 'Get a code and send it to your friends.', 'blue', 'crown', then(() => actions.createRoom())),
        choice('Join room', 'Enter the code a friend sent you.', 'gold', 'door', then(join)),
      ),
    );
  }
}

/** The buttons to the pages in links.ts. They open a new tab, so the game stays where it is. */
function socialLinks(): HTMLElement | null {
  const sites = ([['x', 'X'], ['telegram', 'Telegram']] as const).filter(([site]) => LINKS[site]);
  if (sites.length === 0) return null;
  return h(
    'nav',
    { class: 'menu__links', attrs: { 'aria-label': 'Social media' } },
    ...sites.map(([site, name]) =>
      h('a', { class: `btn btn--icon menu__link menu__link--${site}`, href: withScheme(LINKS[site]), target: '_blank', rel: 'noopener', title: name, attrs: { 'aria-label': `${name}, opens in a new tab` } }, icon(site)),
    ),
  );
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

  constructor(actions: MenuActions, store: SettingsStore, paint: PaintPortrait) {
    this.join = new JoinDialog(actions);
    this.play = new PlayDialog(actions, store, () => this.join.openWith(), paint);
    this.profile = new ProfileField(actions, () => actions.chooseCharacter(), paint);

    const button = (text: string, tone: string, run: () => void) => h('button', { class: `btn ${tone}`, type: 'button', onclick: run }, text);
    const online = [
      button('Play online', 'btn--red btn--big', () => this.play.open()),
      button('Quick match', 'btn--blue', () => actions.quickMatch()),
      button('Join room', 'btn--blue', () => this.join.openWith()),
      button('Create room', 'btn--blue', () => actions.createRoom()),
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
          modeSwitch(store, 'mode-menu'),
          online[0]!,
          h('div', { class: 'pair' }, online[1]!, button('Leaderboard', 'btn--gold', () => actions.leaderboard())),
          h('div', { class: 'pair' }, online[2]!, online[3]!),
          h(
            'div',
            { class: 'pair' },
            button('How to play', 'btn--paper btn--small', () => actions.howToPlay()),
            button('Settings', 'btn--paper btn--small', () => actions.settings()),
          ),
        ),
        this.status,
      ),
      socialLinks(),
    );
  }

  closeDialogs(): void {
    this.play.close();
    this.join.close();
  }

  /** The free part of the page, where the 3D scene should show the characters. */
  freeArea(width: number, height: number): { x: number; y: number; width: number; height: number } {
    return freeAreaAround(this.element.firstElementChild!, width, height);
  }

  /** `best` is their highest score. */
  setAccount(account: Account, best: number): void {
    this.profile.set(account, best);
    this.play.profile.set(account, best);
  }

  update(connection: Connection): void {
    const { state, playersOnline } = connection;
    const online = state === 'online';
    const isTrying = navigator.onLine ? 'Connection lost. Trying again.' : 'No internet. Trying again.';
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
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }
}
