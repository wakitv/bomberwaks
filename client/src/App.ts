import {
  cleanName,
  modeOf,
  slotsOf,
  type GameEvent,
  type GameMode,
  type InviteView,
  type MatchResult,
  type MatchState,
  type MemberView,
  type PerPlayer,
  type PlayerSlot,
  type RoomClosedReason,
  type RoomView,
  type SearchView,
  type SessionReady,
  type Snapshot,
} from '@bomberwaks/shared';
import type { Accounts } from './accounts';
import { AudioEngine } from './audio/AudioEngine';
import { FollowCamera } from './camera/FollowCamera';
import { Keyboard } from './controls/Keyboard';
import { TouchControls } from './controls/TouchControls';
import { AutoQuality } from './game/AutoQuality';
import { LOOKS } from './game/places';
import { MatchView } from './game/MatchView';
import { armorOf } from './game/might';
import type { PlayerFrame } from './game/PlayerView';
import { Portraits } from './game/Portraits';
import { Showcase, type Scene } from './game/Showcase';
import { Stage } from './game/Stage';
import { tileX, tileZ } from './game/palette';
import { Connection, type Answer, type LinkState } from './multiplayer/Connection';
import { MatchClient, type ControlSample } from './multiplayer/MatchClient';
import { SettingsStore } from './settings';
import { CharacterSelect } from './ui/CharacterSelect';
import { Cover } from './ui/Cover';
import { h, show } from './ui/dom';
import { HowToPlay } from './ui/HowToPlay';
import { InviteCard } from './ui/InviteCard';
import { Hud, type HudPlayer } from './ui/Hud';
import { Leaderboard } from './ui/Leaderboard';
import { Lobby } from './ui/Lobby';
import { Menu } from './ui/Menu';
import { REFUSALS, REQUEST_ERRORS, ROOM_CLOSED, listed, timeToReturn } from './ui/messages';
import { NameDialog } from './ui/NameDialog';
import { Notices } from './ui/Notices';
import { Results } from './ui/Results';
import { SearchDialog } from './ui/SearchDialog';
import { SettingsDialog } from './ui/SettingsDialog';
import { SoundControl } from './ui/SoundControl';
import { TurnHint } from './ui/TurnHint';
import { portraitCanvas } from './ui/portrait';

/** 'choose' is the choice of a character. It covers the menu or the lobby. */
type Screen = 'menu' | 'choose' | 'lobby' | 'match' | 'results';

/** Time to watch the last moment of a match before the result covers it. */
const LAST_LOOK_MS = 2300;
const LATE_SECONDS = 30;
/** For how long the special of a place is explained once the match has begun. */
const NOTE_MS = 3500;
/** Whoever has lost their connection for this long is offered a way out. */
const WAY_OUT_MS = 5000;
/** Whoever is out still sees what happened to them, before the camera moves on to someone else. */
const FAREWELL_MS = 1300;

/** Connects the server, the 3D world, the sound and the interface. */
export class App {
  private readonly settings = new SettingsStore();
  private readonly audio = new AudioEngine();
  private readonly stage: Stage;
  private readonly camera = new FollowCamera();
  private readonly view: MatchView;
  private readonly showcase: Showcase;
  private readonly portraits: Portraits;
  private readonly quality: AutoQuality;
  private readonly keyboard = new Keyboard();
  private readonly touch = new TouchControls();
  private readonly connection: Connection;

  private readonly notices: Notices;
  private readonly menu: Menu;
  private readonly select: CharacterSelect;
  private readonly lobby: Lobby;
  private readonly hud: Hud;
  private readonly results: Results;
  private readonly settingsDialog: SettingsDialog;
  private readonly leaderboard: Leaderboard;
  private readonly nameDialog = new NameDialog();
  private readonly turnHint = new TurnHint();
  private readonly sound: SoundControl;
  private readonly howToPlay = new HowToPlay();
  private readonly searchDialog: SearchDialog;
  private readonly inviteCard: InviteCard;
  private readonly cover = new Cover();
  private readonly insets = h('div', { class: 'safe-area', attrs: { 'aria-hidden': 'true' } });

  private room: RoomView | null = null;
  private client: MatchClient | null = null;
  private result: MatchResult | null = null;
  /** When the result may take over the screen. */
  private resultAt = 0;
  private screen: Screen | null = null;
  private isChoosing = false;
  /** What the server has been told about who is playing. */
  private identity = '';
  private searching = false;
  /** What we search for. Someone who accepts an invitation keeps their own choice in the menu. */
  private searchMode: GameMode = 'duel';
  /** Waiting for the server's answer to creating or joining a room. */
  private entering = false;
  /** The room we last walked out of. News from there may still be on its way. */
  private leftRoom: string | null = null;
  /** A room code from an invite link, until it has been used. */
  private invite: string | null = null;
  private lastFrame = 0;
  private lastCount = 0;
  private wasLate = false;
  private wasCharging = false;
  /** When we were taken out of a match that goes on without us. */
  private outAt: number | null = null;
  private layoutKey = '';

  constructor(
    canvas: HTMLCanvasElement,
    root: HTMLElement,
    private readonly accounts: Accounts,
  ) {
    this.stage = new Stage(canvas);
    this.view = new MatchView(this.stage, this.camera, this.audio);
    this.showcase = new Showcase(this.stage, this.view);
    this.portraits = new Portraits(this.stage);
    const { paint } = this.portraits;
    const start = matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
    this.quality = new AutoQuality(start, (level) => this.setQuality(level));

    this.menu = new Menu(
      {
        quickMatch: () => void this.quickMatch(),
        createRoom: () => void this.enterRoom(this.connection.request('room:create', { mode: this.settings.values.mode })),
        joinRoom: (code) => this.enterRoom(this.connection.request('room:join', { code }), true),
        rename: (name) => this.rename(name),
        suggestName: () => this.rename(accounts.suggestName(), true),
        chooseCharacter: () => this.setChoosing(true),
        leaderboard: () => this.leaderboard.openAt(this.settings.values.mode),
        howToPlay: () => this.howToPlay.open(),
        settings: () => this.settingsDialog.open(),
      },
      this.settings,
      paint,
    );
    this.select = new CharacterSelect({ pick: (id) => accounts.setCharacter(id), done: () => this.setChoosing(false) }, paint);
    this.leaderboard = new Leaderboard(accounts, (mode) => this.connection.request('ranking:get', { mode }), paint);
    this.searchDialog = new SearchDialog(
      {
        takeBots: () => void this.takeBots(),
        cancel: () => this.stopSearching(),
        onOffer: () => this.audio.play('join'),
      },
      () => this.connection.serverNow(),
    );
    const tryOutSound = (): void => this.audio.play('powerUp');
    this.sound = new SoundControl(this.settings, tryOutSound);
    this.lobby = new Lobby(
      {
        setReady: (ready) => void this.ask(this.connection.request('room:ready', { ready })),
        chooseCharacter: () => this.setChoosing(true),
        leave: () => this.leaveGame(),
        notify: (text) => this.notices.say(text),
      },
      this.sound.button('btn btn--icon ticket__sound'),
    );
    this.hud = new Hud(() => this.settingsDialog.open(), this.sound.button('cluster__button'), paint);
    this.notices = new Notices([this.lobby.ticket, this.hud.bar, this.hud.warning]);
    this.results = new Results({
      rematch: (want) => void this.ask(this.connection.request('match:rematch', { want })),
      lobby: () => this.returnToLobby(),
      menu: () => this.leaveGame(),
      leaderboard: () => this.leaderboard.openAt(modeOf(this.result!.players)),
    });
    this.settingsDialog = new SettingsDialog(this.settings, () => this.leaveGame(), tryOutSound);
    root.append(
      this.insets,
      this.menu.element,
      this.select.element,
      this.lobby.element,
      this.results.element,
      this.hud.element,
      this.touch.element,
      this.sound.button('btn btn--icon corner'),
      this.sound.element,
      this.notices.element,
    );
    this.inviteCard = new InviteCard(root, { accept: ({ mode }) => void this.acceptInvite(mode), decline: () => void this.connection.request('queue:decline') }, () => this.connection.serverNow());

    this.connection = new Connection({
      identity: () => accounts.identity,
      isUrgent: () => this.client !== null,
      onState: (state) => this.onLink(state),
      onReady: (session) => this.onSession(session),
      events: {
        'queue:state': (search) => this.onSearch(search),
        'queue:invite': (invite) => this.onInvite(invite),
        'room:state': (room) => this.onRoom(room),
        'room:closed': ({ reason }) => this.onRoomClosed(reason),
        'match:start': (match) => this.startMatch(match),
        'match:snapshot': (snapshot) => this.onSnapshot(snapshot),
        'match:end': (result) => this.endMatch(result),
      },
    });

    this.settings.watch((settings) => {
      this.audio.applySettings(settings);
      this.keyboard.setKeys(settings.keys);
      this.hud.ability.setKey(this.keyboard.abilityKey);
      this.camera.shakeEnabled = settings.shake;
      if (settings.quality === 'auto') this.quality.restart(this.quality.level);
      this.setQuality(settings.quality === 'auto' ? this.quality.level : settings.quality);
    });
    accounts.watch(() => this.onAccount());
    // Another window of this browser has saved something. Without a key, someone has deleted everything.
    window.addEventListener('storage', ({ key }) => {
      if (!key || key.endsWith('accounts')) accounts.refresh();
    });
    this.turnHint.onClose = () => {
      if (this.connection.state === 'online') this.useInvite();
    };
    this.readInvite();
    window.addEventListener('hashchange', () => this.readInvite());
    window.addEventListener('keydown', (event) => {
      const { key, target } = event;
      if (key === 'Escape' && this.sound.isOpen) {
        this.sound.close();
      } else if (key === 'Escape' && this.screen === 'choose' && !this.isDialogOpen) {
        this.setChoosing(false);
      } else if (key === 'Escape' && this.screen === 'match' && !this.isDialogOpen) {
        event.preventDefault();
        this.settingsDialog.open();
      } else if (key.toLowerCase() === 'm' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const isTyping = target instanceof HTMLInputElement && target.type === 'text';
        if (!isTyping) this.settings.set('muted', !this.settings.values.muted);
      }
    });
    document.addEventListener('click', (event) => {
      const target = event.target as Element;
      // Bombs and abilities make a sound of their own.
      if (target.closest('.touch, .ability')) return;
      if (target.closest('a, button, summary, label') && !target.matches('[type="range"]')) this.audio.play('click');
    });
    document.addEventListener('visibilitychange', () => this.onVisibility());
  }

  start(): void {
    this.connection.open();
    this.route();
    this.turnHint.offer();
    requestAnimationFrame(this.frame);
  }

  /* ---------------------------------------------------------------- network */

  private onLink(state: LinkState): void {
    this.menu.update(this.connection);
    if (this.connection.isTrying && this.searching) this.searchDialog.end();
    this.client?.setRunning(state === 'online' && this.room?.phase === 'playing', performance.now());
  }

  /** Stands in front of the game for as long as it cannot go on without the server, and says why. */
  private showLink(now: number): void {
    const { cover, connection, room } = this;
    const { state, refusal } = connection;
    if (state === 'replaced') {
      cover.open('The game is open in another tab. Only one of them can play.', { action: { label: 'Play here instead', run: () => connection.retry() } });
    } else if (state === 'refused' && refusal === 'protocol-mismatch') {
      cover.open(REFUSALS['protocol-mismatch'], { action: { label: 'Reload', run: () => location.reload() } });
    } else if (room && state !== 'online') {
      const isInMatch = this.client !== null && !this.result;
      const lostFor = now - connection.heardAt;
      const text = !navigator.onLine ? 'Your device has no internet.' : refusal ? REFUSALS[refusal] : 'Connection lost. Trying to get back in.';
      cover.open(text, {
        note: timeToReturn(isInMatch, (room.members[this.ownPlace]?.graceMs ?? 0) - lostFor),
        action: lostFor > WAY_OUT_MS ? { label: isInMatch ? 'Leave match' : 'Leave room', run: () => this.leaveGame() } : null,
      });
    } else {
      cover.close();
    }
  }

  /** The server knows us again. Continue exactly where we were. */
  private onSession(session: SessionReady): void {
    if (session.room && session.room.code === this.leftRoom) {
      // We left while the line was down, so the server could not know.
      void this.connection.request('room:leave');
      session = { ...session, room: null, match: null, result: null };
    }
    this.inviteCard.set(null);
    const hadRoom = this.room !== null;
    this.room = session.room;
    this.menu.update(this.connection);
    if (session.room && session.match) {
      this.startMatch(session.match);
      if (session.result) {
        this.endMatch(session.result);
        this.resultAt = 0;
      }
    } else {
      if (hadRoom && !session.room) {
        // Only a server that has started anew does not know us any more, and nobody loses because of that.
        const isKnown = session.token === null;
        if (isKnown) this.countAsDefeat();
        this.result = null;
        this.notices.say(isKnown ? 'You were away for too long, so your place is gone.' : 'The server has started anew, so your room is gone.', 'error');
      }
      this.client = null;
      if (this.searching && !session.room) void this.quickMatch(this.searchMode);
    }
    this.useInvite();
    this.route();
  }

  private onRoom(room: RoomView): void {
    const before = this.room;
    if (before?.code !== room.code && !this.searching && !this.entering) {
      // Either old news, or an opponent who was found just after we stopped searching.
      if (room.code !== this.leftRoom) void this.connection.request('room:leave');
      return;
    }
    this.room = room;
    const isMe = (member: MemberView | null): boolean => member?.playerId === this.connection.playerId;
    /** Everyone else who is a person. */
    const peopleIn = (from: RoomView | null): MemberView[] => (from?.members ?? []).filter((member) => member !== null && !member.isBot && !isMe(member)).map((member) => member!);
    const [people, previous] = [peopleIn(room), peopleIn(before)];
    const missingIn = (from: MemberView[], { playerId }: MemberView): boolean => !from.some((member) => member.playerId === playerId);
    if (this.searching && room.members.every(Boolean)) {
      this.endSearch();
      const others = room.members.filter((member) => !isMe(member)).map((member) => member!.name);
      if (people.length === 0) this.announce(`${listed(others)} ${others.length === 1 ? 'plays' : 'play'} with you.`);
      else this.announce(room.mode === 'duel' ? 'Opponent found.' : 'All opponents found.');
    } else if (before && room.phase === 'lobby') {
      const joined = people.filter((member) => missingIn(previous, member)).map(({ name }) => name);
      if (joined.length > 0 && !this.searching) this.announce(`${listed(joined)} joined your room.`);
    }
    const gone = previous.filter((member) => missingIn(people, member)).map(({ name }) => name);
    // After a duel, the result says so itself.
    if (gone.length > 0 && (!this.result || room.mode === 'squad')) this.notices.say(`${listed(gone)} left the ${this.client && !this.result ? 'match' : 'room'}.`);
    const isNew = (what: 'ready' | 'wantsRematch', { playerId, [what]: is }: MemberView): boolean => is && !before!.members.some((member) => member?.playerId === playerId && member[what]);
    if (before && [...people, ...room.members.filter(isMe).map((member) => member!)].some((member) => isNew('ready', member))) this.audio.play('ready');
    if (before && before.phase !== 'playing' && room.phase === 'playing') this.sayGo(performance.now());
    if (before && people.some((member) => isNew('wantsRematch', member))) this.audio.play('join');
    this.client?.setRunning(room.phase === 'playing', performance.now());
    // Instead of a rematch, someone went back to the lobby. Whoever waited for them goes there as well.
    if (this.result && room.phase === 'lobby' && before?.phase === 'results' && before.members.some((member) => isMe(member) && member!.wantsRematch)) this.returnToLobby();
    else this.route();
  }

  private onRoomClosed(reason: RoomClosedReason): void {
    if (!this.room && !this.searching) return;
    this.room = null;
    this.client = null;
    this.endSearch();
    // Without a rematch, there is nothing left to wait for. Otherwise, the result stays until someone has read it.
    if (reason === 'rematch-declined') this.result = null;
    this.route();
    this.notices.say(ROOM_CLOSED[reason], reason === 'rematch-declined' ? 'info' : 'error');
  }

  private onSnapshot(snapshot: Snapshot): void {
    this.client?.receive(snapshot, performance.now());
    // Hidden tabs draw nothing, but the server has to know that we are still here.
    if (document.hidden) this.client?.heartbeat();
  }

  /** Shows a match from its current state. */
  private startMatch(match: MatchState): void {
    const { players, rules } = match;
    const slot = slotsOf(players).find((each) => players[each].playerId === this.connection.playerId);
    if (!this.room || slot === undefined) return;
    const { character } = players[slot];
    this.result = null;
    this.isChoosing = false;
    this.wasLate = false;
    this.wasCharging = false;
    this.lastCount = 0;
    this.outAt = match.stats[slot].alive ? null : -Infinity;
    this.client = new MatchClient(match, slot, {
      sample: () => this.sampleControls(),
      send: (input) => this.connection.sendInput(input),
      onEvent: (event) => this.onEvent(event),
      onPredictedBomb: (bomb) => this.view.showPlacing(bomb.owner, bomb.col),
      onPredictedAbility: () => this.view.showAbility(slot),
      onPredictedSmash: (index) => this.view.showSmash(index),
      onSmashRevoked: (index) => this.view.undoSmash(index),
    });
    this.client.setRunning(this.isPlaying, performance.now());
    this.notices.clear();
    this.inviteCard.set(null);
    this.endSearch();
    for (const dialog of [this.settingsDialog, this.howToPlay, this.leaderboard, this.nameDialog, this.turnHint]) dialog.close();
    (document.activeElement as HTMLElement | null)?.blur();
    this.keyboard.clear();
    this.touch.clear();
    this.showcase.close();
    this.view.load(match, slot);
    this.hud.begin(players, slot, rules.startingLives);
    this.hud.ability.begin(character);
    this.touch.ability.begin(character);
    const faces = slotsOf(players).map((each) => {
      const face = portraitCanvas();
      this.portraits.paint(face, players[each].character, each);
      return face;
    });
    this.portraits.takeAll();
    this.view.showFaces(faces);
    this.accounts.settle();
    this.route();
    this.placeCamera();
  }

  private endMatch(result: MatchResult): void {
    if (!this.client) return;
    const now = performance.now();
    const { slot } = this.client;
    this.result = result;
    this.client.finish(result, now);
    this.resultAt = now + (result.reason === 'forfeit' ? 900 : LAST_LOOK_MS);
    this.settingsDialog.close();
    const isBest = result.reason !== 'abandoned' && this.accounts.record(modeOf(result.players), result, slot);
    this.results.show(result, slot, isBest);
    this.audio.setSong(null);
    const sound = result.winner === null ? 'draw' : result.winner === slot ? 'victory' : 'defeat';
    setTimeout(() => {
      if (this.result === result) this.audio.play(sound);
    }, Math.max(0, this.resultAt - now - 200));
  }

  private onEvent(event: GameEvent): void {
    if (!document.hidden) this.view.handle(event);
  }

  /* --------------------------------------------------------------- accounts */

  /** Someone else plays now, or the same person has another name, face or record. */
  private onAccount(): void {
    const { current } = this.accounts;
    this.menu.setAccount(current, this.accounts.best);
    const identity = JSON.stringify(this.accounts.identity);
    if (this.identity && this.identity !== identity) void this.connection.updateProfile();
    this.identity = identity;
    if (this.screen) this.route();
  }

  /** Someone has typed a name in the menu, or asked for a suggestion. */
  private rename(typed: string, isSuggested = false): void {
    const { accounts } = this;
    const { current } = accounts;
    const name = cleanName(typed);
    const known = name ? accounts.find(name) : current;
    if (!name || name === current.name) {
      this.menu.setAccount(current, accounts.best);
    } else if (known && known.id !== current.id) {
      accounts.switchTo(known.id);
      this.notices.say(`Welcome back, ${known.name}!`);
    } else if (known || !accounts.isEstablished) {
      accounts.rename(name, isSuggested);
    } else {
      this.nameDialog.ask(current.name, name, {
        isNew: () => accounts.add(name),
        isSame: () => accounts.rename(name),
        cancel: () => this.menu.setAccount(current, accounts.best),
      });
    }
  }

  private setChoosing(on: boolean): void {
    this.isChoosing = on;
    this.route();
    if (on) this.select.focus();
  }

  /** Walking out of a match is a defeat, and nobody else can tell this browser. */
  private countAsDefeat(): void {
    const { client } = this;
    if (!client || this.result) return;
    const { match, slot, stats } = client;
    const mode = modeOf(match.players);
    // A duel is over with that. A squad plays on, and we will not hear how it ends.
    const other = mode === 'duel' ? (slot === 0 ? 1 : 0) : null;
    const players = slotsOf(match.players).map((each) => ({ ...match.players[each], stats: stats[each], place: each === other ? 1 : each === slot ? match.players.length : null }));
    this.accounts.record(mode, { matchId: match.matchId, winner: other, players }, slot);
  }

  /* ---------------------------------------------------------------- actions */

  private async quickMatch(mode = this.settings.values.mode): Promise<void> {
    this.searchMode = mode;
    this.searching = true;
    this.inviteCard.set(null);
    this.menu.closeDialogs();
    this.searchDialog.begin(mode);
    const answer = await this.connection.request('queue:join', { mode });
    if (answer.ok) {
      this.onSearch(answer.data);
      return;
    }
    // The search goes on as soon as the connection is back.
    if (answer.error === 'offline' && this.connection.state !== 'online') return;
    this.endSearch();
    this.complain(answer.error);
  }

  private onSearch(search: SearchView): void {
    if (!this.searching) return;
    if (!this.searchDialog.isOpen) this.searchDialog.begin(search.mode);
    this.searchDialog.set(search);
  }

  private onInvite(invite: InviteView | null): void {
    // Whoever has just begun to search or play does not need one any more.
    if (invite && (this.searching || (this.room && this.room.phase !== 'lobby'))) return;
    this.inviteCard.set(invite);
    if (!invite) return;
    this.audio.play('join');
    if (document.hidden) document.title = `${invite.name} wants to play! Bomberwaks`;
  }

  private async acceptInvite(mode: GameMode): Promise<void> {
    this.searchMode = mode;
    this.searching = true;
    const lobby = this.room?.code;
    const answer = await this.connection.request('queue:accept', { mode });
    if (!answer.ok) {
      this.endSearch();
      this.complain(answer.error);
      return;
    }
    // The server has taken us out of the lobby where we sat with bots.
    if (lobby && this.room?.code === lobby) {
      this.leftRoom = lobby;
      this.room = null;
    }
    this.isChoosing = false;
    this.route();
    // If that makes enough players, the match begins without a word.
    if (answer.data.waiting < answer.data.needed) this.onSearch(answer.data);
  }

  /** Plays with bots instead of waiting for more people. */
  private async takeBots(): Promise<void> {
    const answer = await this.connection.request('queue:bots');
    // Someone may have been found in the same moment.
    if (!answer.ok && this.searching) this.complain(answer.error);
  }

  private stopSearching(): void {
    if (!this.searching) return;
    this.searching = false;
    void this.connection.request('queue:leave');
  }

  private endSearch(): void {
    this.searching = false;
    this.searchDialog.end();
    this.menu.closeDialogs();
  }

  /** Returns a message instead of showing it when `quiet` is set. */
  private async enterRoom(request: Promise<Answer<RoomView>>, quiet = false): Promise<string | null> {
    this.entering = true;
    const answer = await request;
    this.entering = false;
    if (answer.ok) {
      this.leftRoom = null;
      this.isChoosing = false;
      // News about the room can overtake the answer.
      if (this.room?.code !== answer.data.code) this.room = answer.data;
      this.route();
      return null;
    }
    this.audio.play('error');
    if (!quiet) this.notices.say(REQUEST_ERRORS[answer.error], 'error');
    return REQUEST_ERRORS[answer.error];
  }

  private async ask(request: Promise<Answer<unknown>>): Promise<void> {
    const answer = await request;
    if (!answer.ok) this.complain(answer.error);
  }

  /** Back to the main menu. */
  private leaveGame(): void {
    if (this.room) {
      this.countAsDefeat();
      this.leftRoom = this.room.code;
      void this.connection.request('room:leave');
    }
    this.room = null;
    this.client = null;
    this.result = null;
    this.route();
  }

  private returnToLobby(): void {
    if (this.room?.phase === 'results') void this.ask(this.connection.request('room:return'));
    this.client = null;
    this.result = null;
    // The server's answer is on its way. Until then, show the lobby as it will be.
    if (this.room?.phase === 'results') this.room = { ...this.room, phase: 'lobby' };
    this.route();
  }

  private complain(error: keyof typeof REQUEST_ERRORS): void {
    this.audio.play('error');
    this.notices.say(REQUEST_ERRORS[error], 'error');
  }

  /** Good news that may also reach someone who is looking at another tab. */
  private announce(text: string): void {
    this.audio.play('join');
    this.notices.say(text);
    if (document.hidden) document.title = `${text} Bomberwaks`;
  }

  private readInvite(): void {
    const code = new URLSearchParams(location.hash.slice(1)).get('room');
    if (!code) return;
    this.invite = code;
    // Used once. Reloading the page should not ask again.
    history.replaceState(null, '', location.pathname + location.search);
    if (this.connection?.state === 'online') this.useInvite();
  }

  private useInvite(): void {
    if (!this.invite || this.turnHint.isOpen) return;
    if (this.room) this.notices.say('Leave this room before you follow another invite.');
    else this.menu.join.openWith(this.invite.toUpperCase());
    this.invite = null;
  }

  /* ---------------------------------------------------------------- screens */

  private get isDialogOpen(): boolean {
    return document.querySelector('dialog[open]') !== null;
  }

  /** Whether the match is running. */
  private get isPlaying(): boolean {
    return this.room?.phase === 'playing';
  }

  private get wantedScreen(): Screen {
    if (this.result) return performance.now() >= this.resultAt ? 'results' : 'match';
    if (this.client) return 'match';
    if (this.isChoosing) return 'choose';
    return this.room ? 'lobby' : 'menu';
  }

  /** What stands behind the current screen, in 3D. A match looks after itself. */
  private get scene(): Scene | null {
    const { room, result, accounts } = this;
    const { character } = accounts.current;
    switch (this.screen) {
      case 'menu':
        return { kind: 'menu', character };
      case 'choose':
        return { kind: 'choose', character, slot: this.ownPlace };
      case 'lobby':
        return { kind: 'lobby', characters: room!.members.map((member) => member?.character ?? null) };
      case 'results':
        return { kind: 'results', players: result!.players, winner: result!.winner };
      default:
        return null;
    }
  }

  /** Where we sit in the room. Alone, everyone is Player 1. */
  private get ownPlace(): PlayerSlot {
    const { room, connection } = this;
    return (room && slotsOf(room.members).find((slot) => room.members[slot]?.playerId === connection.playerId)) ?? 0;
  }

  /** Shows the right screen for the current state, and keeps it up to date. */
  private route(): void {
    const wanted = this.wantedScreen;
    const { room, connection } = this;
    const isNew = wanted !== this.screen;
    if (isNew) {
      this.screen = wanted;
      document.body.dataset.screen = wanted;
      this.sound.close();
      this.menu.setVisible(wanted === 'menu');
      this.select.setVisible(wanted === 'choose');
      this.lobby.setVisible(wanted === 'lobby');
      this.hud.setVisible(wanted === 'match');
      this.results.setVisible(wanted === 'results');
      this.settingsDialog.setPlace(wanted === 'match' ? modeOf(this.client!.match.players) : 'menu');
      if (wanted === 'match') this.audio.setSong('battle');
      else if (wanted !== 'results') this.audio.setSong('menu');
    }
    // The result stays what it is. Everything else may have changed.
    const { scene } = this;
    if (scene && (isNew || wanted !== 'results')) this.showcase.open(scene);
    if (wanted === 'choose') this.select.update(this.accounts.current.character, this.ownPlace);
    if (wanted === 'lobby') this.lobby.update(room!, connection.playerId);
    if (wanted === 'results') this.results.update(room, connection.playerId, connection.serverNow());
  }

  private onVisibility(): void {
    if (document.hidden) return;
    document.title = 'Bomberwaks';
    // Nothing was drawn in the meantime, so build the scene from the current state.
    if (this.client && !this.result) {
      this.view.load(this.client.state(), this.client.slot);
      this.placeCamera();
    }
  }

  private sampleControls(): ControlSample {
    const keys = this.keyboard.sample();
    const touch = this.touch.sample();
    const isClicked = this.hud.ability.take();
    const { dir, alt } = touch.dir ? touch : keys;
    const bomb = keys.bomb || touch.bomb;
    const ability = keys.ability || touch.ability || (this.keyboard.enabled && isClicked);
    // Playing on means the volume is right.
    if (this.sound.isOpen && (dir || bomb || ability)) this.sound.close();
    return { dir, alt, bomb, ability };
  }

  /* ------------------------------------------------------------------ frame */

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const elapsed = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const dt = Math.min(0.1, Math.max(0, elapsed));
    if (this.settings.values.quality === 'auto') this.quality.frame(elapsed);
    if (this.screen !== this.wantedScreen) this.route();
    this.showLink(now);

    const playing = this.screen === 'match' && !this.result && !this.isDialogOpen;
    if (this.keyboard.enabled !== playing) {
      this.keyboard.enabled = this.touch.enabled = playing;
      this.keyboard.clear();
      this.touch.clear();
      this.hud.ability.take();
    }
    show(this.touch.element, this.screen === 'match' && this.touch.active && this.view.watched === this.client?.slot);

    this.portraits.takeNext();
    this.stage.beginFrame();
    if (this.screen === 'match') {
      this.drawMatch(dt, now);
      return;
    }
    this.showcase.update(dt);
    const { width, height } = this.stage.size;
    if (this.screen === 'lobby') this.showcase.drawLobby(this.lobby.windows());
    else if (this.screen === 'choose') this.showcase.drawChoice(this.select.freeArea(width, height));
    else if (this.screen === 'results') {
      if (this.room?.rematchEndsAt) this.results.update(this.room, this.connection.playerId, this.connection.serverNow());
      this.showcase.drawResults(this.results.freeArea(width, height));
    }
    else {
      this.menu.update(this.connection);
      this.showcase.drawMenu(this.menu.freeArea(width, height));
    }
  };

  private drawMatch(dt: number, now: number): void {
    const client = this.client!;
    client.update(now);
    const { clock, stats, match, left, slot } = client;
    const players = this.playerFrames(client, now);
    this.view.watched = this.whomToWatch(client, players, now);
    this.view.update(dt, { clock: client.ownClock, players, bombs: client.shownBombs, powerUps: client.powerUps.values(), danger: client.danger, fires: client.fires });
    this.layOut();
    this.camera.update(dt);
    this.stage.draw(this.camera.camera, { x: 0, y: 0, ...this.stage.size });
    const { watched } = this.view;
    this.hud.pointAt(client.opponents.filter((each) => each !== watched).map((each) => ({ slot: each, ...this.camera.locate(players[each].x, 0.5, players[each].z) })));
    const { ping } = this.connection;
    const signal = client.signalAt(now, ping);
    const lines = slotsOf(players).map((each): HudPlayer => ({ stats: stats[each], ability: client.ability(each), isSilent: client.isSilent(each, now), hasLeft: left.has(each) })) as PerPlayer<HudPlayer>;
    this.hud.update({ players: lines, clock, matchMs: match.rules.matchMs, ping, signal, watched: watched === slot ? null : match.players[watched].name }, now);
    const own = lines[slot].ability;
    this.hud.ability.update(own);
    this.touch.ability.update(own);
    if (this.wasCharging && own.wait === 0) this.audio.play('charged');
    this.wasCharging = own.wait > 0;
    this.showWaiting(now, signal === 'lost');

    const secondsLeft = (match.rules.matchMs - clock) / 1000;
    if (!this.wasLate && secondsLeft <= LATE_SECONDS && this.isPlaying) {
      this.wasLate = true;
      this.audio.play('warning');
      this.audio.setSpeed(1.12);
    }
  }

  /** Ourselves, or once we are out, whoever is closest and still plays. */
  private whomToWatch(client: MatchClient, players: PerPlayer<PlayerFrame>, now: number): PlayerSlot {
    const { slot, stats, opponents } = client;
    if (stats[slot].alive) return slot;
    this.outAt ??= now;
    const before = this.view.watched ?? slot;
    const isStillIn = before !== slot && stats[before].alive;
    // With only one left, the match is decided.
    if (isStillIn || opponents.length < 2 || now < this.outAt + FAREWELL_MS) return before;
    const distance = (other: PlayerSlot): number => Math.hypot(players[other].x - players[before].x, players[other].z - players[before].z);
    return opponents.reduce((best, other) => (distance(other) < distance(best) ? other : best));
  }

  private playerFrames(client: MatchClient, now: number): PerPlayer<PlayerFrame> {
    return slotsOf(client.stats).map((slot): PlayerFrame => {
      const { x, y, facing, speed, busy, slowed } = client.pose(slot, now);
      const { shieldUntil, protectedUntil } = client.stats[slot];
      const clock = slot === client.slot ? client.ownClock : client.clock;
      return {
        x: tileX(x),
        z: tileZ(y),
        facing,
        speed,
        busy,
        slowed,
        shielded: shieldUntil > clock,
        shieldLeft: shieldUntil - clock,
        protected: protectedUntil > clock,
        armor: armorOf(client.stats[slot], client.match.rules),
      };
    }) as PerPlayer<PlayerFrame>;
  }

  private sayGo(now: number): void {
    this.hud.showCount('GO!', 750, now);
    this.audio.play('go');
  }

  /** Milliseconds until play begins or goes on, if that is decided. */
  private timeToGo(): number | null {
    const { room } = this;
    const goesOnAt = room?.countdownEndsAt ?? room?.pause?.resumesAt ?? null;
    return goesOnAt === null ? null : goesOnAt - this.connection.serverNow();
  }

  /** The countdown before play, what is new at this place, and the reason why nothing moves. */
  private showWaiting(now: number, isCutOff: boolean): void {
    const { room } = this;
    const wait = this.timeToGo();
    const { clock, match } = this.client!;
    this.hud.setNote(clock < NOTE_MS && !this.result && room?.phase !== 'paused' ? LOOKS[match.map.place].special.text : null);
    if (wait !== null) {
      const count = Math.ceil(wait / 1000);
      if (count !== this.lastCount && count > 0) {
        this.lastCount = count;
        this.hud.showCount(count > 3 ? LOOKS[match.map.place].name : String(count), 1100, now);
        if (count <= 3) this.audio.play('countdown');
      }
    } else {
      this.lastCount = 0;
    }
    if (isCutOff) {
      this.hud.setBanner('No signal', 'Your player waits until it is back.');
      return;
    }
    if (room?.phase !== 'paused' || this.result) {
      this.hud.setBanner(null);
      return;
    }
    const { waitingFor, forfeitAt } = room.pause!;
    const missing = listed(waitingFor.map((slot) => room.members[slot]?.name ?? ''));
    if (waitingFor.length === 0) this.hud.setBanner('Everyone is back', 'Get ready, the match goes on.');
    else {
      const seconds = Math.max(0, Math.ceil(((forfeitAt ?? 0) - this.connection.serverNow()) / 1000));
      this.hud.setBanner(`${missing} lost connection`, `The match waits ${seconds} more ${seconds === 1 ? 'second' : 'seconds'}.`);
    }
  }

  /** Places the touch controls, and tells the camera which part of the page is left for the arena. */
  private layOut(): void {
    const { width, height } = this.stage.size;
    const touch = this.touch.active;
    const top = this.hud.bar.offsetHeight;
    const { map } = this.client!.match;
    const key = `${width} ${height} ${touch} ${top} ${map.cols}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;

    const safe = getComputedStyle(this.insets);
    const [right, bottom, left] = [safe.paddingRight, safe.paddingBottom, safe.paddingLeft].map(parseFloat) as [number, number, number];
    const covered = { top, bottom, side: Math.max(left, right) };
    const portrait = height > width;
    this.hud.element.classList.toggle('hud--touch', touch);
    if (touch && portrait) {
      // The controls sit below the arena, where thumbs are.
      covered.bottom = Math.max(bottom, Math.min(230, Math.max(150, height * 0.25)));
      Object.assign(this.touch.element.style, { top: `${height - covered.bottom}px`, height: `${covered.bottom}px` });
    } else if (touch) {
      // The controls sit beside the arena, so thumbs never cover a player.
      covered.side = Math.max(covered.side, Math.min(150, width * 0.155));
      Object.assign(this.touch.element.style, { top: '0', height: `${height}px` });
      this.touch.element.style.setProperty('--side', `${covered.side}px`);
      this.touch.element.style.setProperty('--bar', `${top}px`);
    }
    this.touch.element.dataset.layout = portrait ? 'below' : 'beside';
    this.hud.setView(width, height, covered);
    this.camera.setView(width, height, covered, map);
  }

  /** Points the camera at the player without gliding there. */
  private placeCamera(): void {
    if (!this.client) return;
    this.layOut();
    const { x, z } = this.playerFrames(this.client, performance.now())[this.view.watched ?? this.client.slot];
    this.camera.follow(x, z);
    this.camera.snap();
  }

  private setQuality(level: Stage['quality']): void {
    if (this.stage.quality !== level) this.stage.setQuality(level);
    this.view.applyQuality();
  }
}
