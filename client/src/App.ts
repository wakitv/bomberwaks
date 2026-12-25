import type {
  GameEvent,
  MatchResult,
  MatchState,
  Pair,
  PlayerSlot,
  RoomClosedReason,
  RoomView,
  SessionReady,
  Snapshot,
} from '@bomberwaks/shared';
import { AudioEngine } from './audio/AudioEngine';
import { FollowCamera } from './camera/FollowCamera';
import { Keyboard } from './controls/Keyboard';
import { TouchControls } from './controls/TouchControls';
import { AutoQuality } from './game/AutoQuality';
import { MatchView } from './game/MatchView';
import type { PlayerFrame } from './game/PlayerView';
import { Showcase } from './game/Showcase';
import { Stage } from './game/Stage';
import { tileX, tileZ } from './game/palette';
import { Connection, type Answer, type LinkState } from './multiplayer/Connection';
import { MatchClient, type ControlSample, type MatchHooks } from './multiplayer/MatchClient';
import { SettingsStore } from './settings';
import { SoloGame } from './solo/SoloGame';
import type { Level } from './solo/skills';
import { Cover } from './ui/Cover';
import { h, show } from './ui/dom';
import { HowToPlay } from './ui/HowToPlay';
import { Hud } from './ui/Hud';
import { Lobby } from './ui/Lobby';
import { Menu } from './ui/Menu';
import { REFUSALS, REQUEST_ERRORS, ROOM_CLOSED } from './ui/messages';
import { Notices } from './ui/Notices';
import { Results } from './ui/Results';
import { SettingsDialog } from './ui/SettingsDialog';
import { SoloDialog } from './ui/SoloDialog';
import { SoundControl } from './ui/SoundControl';

type Screen = 'menu' | 'lobby' | 'match' | 'results';

/** Time to watch the last moment of a match before the result covers it. */
const LAST_LOOK_MS = 2300;
const LATE_SECONDS = 30;

/** Connects the server, the 3D world, the sound and the interface. */
export class App {
  private readonly settings = new SettingsStore();
  private readonly audio = new AudioEngine();
  private readonly stage: Stage;
  private readonly camera = new FollowCamera();
  private readonly view: MatchView;
  private readonly showcase: Showcase;
  private readonly quality: AutoQuality;
  private readonly keyboard = new Keyboard();
  private readonly touch = new TouchControls();
  private readonly connection: Connection;

  private readonly notices: Notices;
  private readonly menu: Menu;
  private readonly lobby: Lobby;
  private readonly hud: Hud;
  private readonly results: Results;
  private readonly settingsDialog: SettingsDialog;
  private readonly sound: SoundControl;
  private readonly howToPlay = new HowToPlay();
  private readonly soloDialog = new SoloDialog((level) => this.playSolo(level));
  private readonly cover = new Cover();
  private readonly insets = h('div', { class: 'safe-area', attrs: { 'aria-hidden': 'true' } });

  private room: RoomView | null = null;
  /** Set while playing against a bot. Nothing the server says matters then. */
  private solo: SoloGame | null = null;
  private client: MatchClient | null = null;
  private result: MatchResult | null = null;
  /** When the result may take over the screen. */
  private resultAt = 0;
  private screen: Screen | null = null;
  private searching = false;
  /** Waiting for the server's answer to creating or joining a room. */
  private entering = false;
  /** The room we last walked out of. News from there may still be on its way. */
  private leftRoom: string | null = null;
  /** A room code from an invite link, until it has been used. */
  private invite: string | null = null;
  private lastFrame = 0;
  private lastCount = 0;
  private wasLate = false;
  private layoutKey = '';

  constructor(canvas: HTMLCanvasElement, root: HTMLElement) {
    this.stage = new Stage(canvas);
    this.view = new MatchView(this.stage, this.camera, this.audio);
    this.showcase = new Showcase(this.stage, this.view);
    const start = matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
    this.quality = new AutoQuality(start, (level) => this.setQuality(level));

    this.menu = new Menu({
      quickMatch: () => void this.quickMatch(),
      cancelQuickMatch: () => this.stopSearching(),
      createRoom: () => void this.enterRoom(this.connection.request('room:create')),
      joinRoom: (code) => this.enterRoom(this.connection.request('room:join', { code }), true),
      rename: (name) => void this.connection.rename(name),
      solo: () => this.soloDialog.open(),
      howToPlay: () => this.howToPlay.open(),
      settings: () => this.settingsDialog.open(),
    });
    const tryOutSound = (): void => this.audio.play('powerUp');
    this.sound = new SoundControl(this.settings, tryOutSound);
    this.lobby = new Lobby(
      {
        setReady: (ready) => void this.ask(this.connection.request('room:ready', { ready })),
        start: () => void this.ask(this.connection.request('room:start')),
        leave: () => this.leaveGame(),
        notify: (text) => this.notices.say(text),
      },
      this.sound.button('btn btn--icon ticket__sound'),
    );
    this.hud = new Hud(() => this.settingsDialog.open(), this.sound.button('cluster__button'));
    this.notices = new Notices([this.lobby.ticket, this.hud.bar]);
    this.results = new Results({
      rematch: (want) => (this.solo ? this.nextSoloMatch() : void this.ask(this.connection.request('match:rematch', { want }))),
      lobby: () => (this.solo ? this.soloDialog.open() : this.returnToLobby()),
      menu: () => this.leaveGame(),
    });
    this.settingsDialog = new SettingsDialog(this.settings, () => this.leaveGame(), tryOutSound);
    root.append(
      this.insets,
      this.menu.element,
      this.lobby.element,
      this.results.element,
      this.hud.element,
      this.touch.element,
      this.sound.button('btn btn--icon corner'),
      this.sound.element,
      this.notices.element,
    );

    this.connection = new Connection({
      onState: (state) => this.onLink(state),
      onReady: (session) => this.onSession(session),
      events: {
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
      this.camera.shakeEnabled = settings.shake;
      if (settings.quality === 'auto') this.quality.restart(this.quality.level);
      this.setQuality(settings.quality === 'auto' ? this.quality.level : settings.quality);
    });
    this.readInvite();
    window.addEventListener('hashchange', () => this.readInvite());
    window.addEventListener('keydown', (event) => {
      const { key, target } = event;
      if (key === 'Escape' && this.sound.isOpen) {
        this.sound.close();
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
      if (target.closest('button, summary, label') && !target.matches('[type="range"]')) this.audio.play('click');
    });
    document.addEventListener('visibilitychange', () => this.onVisibility());
  }

  start(): void {
    this.connection.open();
    this.route();
    requestAnimationFrame(this.frame);
  }

  /* ---------------------------------------------------------------- network */

  private onLink(state: LinkState): void {
    this.menu.update(this.connection);
    if (this.solo) return;
    const lost = state === 'reconnecting' || state === 'connecting' || state === 'waking';
    if (state === 'replaced') {
      this.cover.open('The game is open in another tab. Only one of them can play.', { label: 'Play here instead', run: () => this.connection.retry() });
    } else if (state === 'refused' && this.connection.refusal === 'protocol-mismatch') {
      this.cover.open(REFUSALS['protocol-mismatch'], { label: 'Reload', run: () => location.reload() });
    } else if (lost && this.room) {
      this.cover.open('Connection lost. Trying to get back in.');
    } else {
      this.cover.close();
    }
    if (lost && this.searching) this.menu.setSearching(false);
    this.client?.setRunning(state === 'online' && this.room?.phase === 'playing', performance.now());
  }

  /** The server knows us again. Continue exactly where we were. */
  private onSession(session: SessionReady): void {
    if (session.room && (this.solo || session.room.code === this.leftRoom)) {
      // We left while the line was down, so the server could not know.
      void this.connection.request('room:leave');
      session = { ...session, room: null, match: null, result: null };
    }
    if (this.solo) return;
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
      this.client = null;
      if (hadRoom && !session.room) {
        this.result = null;
        this.notices.say('You were away for too long, so your place is gone.', 'error');
      }
      if (this.searching && !session.room) void this.quickMatch();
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
    if (this.searching && room.members[1]) {
      this.searching = false;
      this.menu.closeDialogs();
      this.announce('Opponent found.');
    }
    const opponent = this.opponentIn(room);
    const previous = before && this.opponentIn(before);
    if (opponent && !previous && before && room.phase === 'lobby') this.announce(`${opponent.name} joined your room.`);
    if (previous && !opponent && !this.result) this.notices.say(`${previous.name} left the room.`);
    if (before && room.members.some((member, slot) => member?.ready && !before.members[slot]?.ready)) this.audio.play('ready');
    if (before && before.phase !== 'playing' && room.phase === 'playing') this.sayGo(performance.now());
    if (opponent?.wantsRematch && !previous?.wantsRematch) this.audio.play('join');
    this.client?.setRunning(room.phase === 'playing', performance.now());
    this.route();
  }

  private onRoomClosed(reason: RoomClosedReason): void {
    if (!this.room && !this.searching) return;
    this.room = null;
    this.client = null;
    this.searching = false;
    this.menu.closeDialogs();
    this.notices.say(ROOM_CLOSED[reason], 'error');
    this.route();
  }

  private onSnapshot(snapshot: Snapshot): void {
    this.client?.receive(snapshot, performance.now());
    // Hidden tabs draw nothing, but the server has to know that we are still here.
    if (document.hidden) this.client?.heartbeat();
  }

  private startMatch(match: MatchState): void {
    const slot = match.players.findIndex((player) => player.playerId === this.connection.playerId);
    if (!this.room || (slot !== 0 && slot !== 1)) return;
    this.openMatch(match, slot, (input) => this.connection.sendInput(input));
  }

  /** Shows a match from its current state, whoever runs it. */
  private openMatch(match: MatchState, slot: PlayerSlot, send: MatchHooks['send']): void {
    this.result = null;
    this.wasLate = false;
    this.lastCount = 0;
    this.client = new MatchClient(match, slot, {
      sample: () => this.sampleControls(),
      send,
      onEvent: (event) => this.onEvent(event),
      onPredictedBomb: (bomb) => this.view.showPlacing(bomb.owner, bomb.col),
    });
    this.client.setRunning(this.isPlaying, performance.now());
    this.notices.clear();
    this.menu.closeDialogs();
    this.settingsDialog.close();
    this.howToPlay.close();
    this.soloDialog.close();
    (document.activeElement as HTMLElement | null)?.blur();
    this.keyboard.clear();
    this.touch.clear();
    this.showcase.close();
    this.view.load(match, slot);
    this.hud.begin([match.players[0].name, match.players[1].name], slot, match.rules.startingLives, !this.solo);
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
    this.results.show(result, slot);
    this.audio.setSong(null);
    const sound = result.winner === null ? 'draw' : result.winner === slot ? 'victory' : 'defeat';
    setTimeout(() => {
      if (this.result === result) this.audio.play(sound);
    }, Math.max(0, this.resultAt - now - 200));
  }

  private onEvent(event: GameEvent): void {
    if (!document.hidden) this.view.handle(event);
  }

  /* ------------------------------------------------------------------- solo */

  private playSolo(level: Level): void {
    if (this.room) this.leaveGame();
    this.solo = new SoloGame(level, this.connection.name || 'Player 1');
    this.nextSoloMatch();
  }

  private nextSoloMatch(): void {
    const { solo } = this;
    if (!solo) return;
    this.openMatch(solo.begin(performance.now()), 0, (input) => solo.send(input));
  }

  /** What the server does for an online match. Any open window pauses the match. */
  private runSolo(solo: SoloGame, client: MatchClient, now: number): void {
    if (solo.update(now, this.isDialogOpen)) this.sayGo(now);
    client.setRunning(solo.isPlaying, now);
    client.update(now);
    for (const snapshot of solo.play()) client.receive(snapshot, now);
    const result = solo.takeResult();
    if (result) this.endMatch(result);
  }

  /* ---------------------------------------------------------------- actions */

  private async quickMatch(): Promise<void> {
    this.searching = true;
    this.menu.setSearching(true);
    const answer = await this.connection.request('queue:join');
    if (answer.ok) return;
    this.searching = false;
    this.menu.setSearching(false);
    this.complain(answer.error);
  }

  private stopSearching(): void {
    if (!this.searching) return;
    this.searching = false;
    void this.connection.request('queue:leave');
  }

  /** Returns a message instead of showing it when `quiet` is set. */
  private async enterRoom(request: Promise<Answer<RoomView>>, quiet = false): Promise<string | null> {
    this.entering = true;
    const answer = await request;
    this.entering = false;
    if (answer.ok && this.solo) {
      // Started to play against a bot in the meantime.
      void this.connection.request('room:leave');
      return null;
    }
    if (answer.ok) {
      this.leftRoom = null;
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

  /** Back to the main menu, from a room or from a match against a bot. */
  private leaveGame(): void {
    if (this.room) {
      this.leftRoom = this.room.code;
      void this.connection.request('room:leave');
    }
    const wasSolo = this.solo !== null;
    this.room = null;
    this.solo = null;
    this.client = null;
    this.result = null;
    this.route();
    if (!wasSolo) return;
    // Catch up on what happened to the connection in the meantime.
    this.onLink(this.connection.state);
    if (this.connection.state === 'online') this.useInvite();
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
    if (this.solo) this.notices.say('The invite opens as soon as you leave this match.');
    else if (this.connection?.state === 'online') this.useInvite();
  }

  private useInvite(): void {
    if (!this.invite) return;
    if (this.room) this.notices.say('Leave this room before you follow another invite.');
    else this.menu.join.openWith(this.invite.toUpperCase());
    this.invite = null;
  }

  /* ---------------------------------------------------------------- screens */

  private opponentIn(room: RoomView) {
    return room.members.find((member) => member && member.playerId !== this.connection.playerId) ?? null;
  }

  private get isDialogOpen(): boolean {
    return document.querySelector('dialog[open]') !== null;
  }

  /** Whether the match is running. Online the server decides, against a bot we do. */
  private get isPlaying(): boolean {
    return this.solo ? this.solo.isPlaying : this.room?.phase === 'playing';
  }

  private get wantedScreen(): Screen {
    if (this.result) return performance.now() >= this.resultAt ? 'results' : 'match';
    if (this.client) return 'match';
    return this.room ? 'lobby' : 'menu';
  }

  /** Shows the right screen for the current state, and keeps it up to date. */
  private route(): void {
    const wanted = this.wantedScreen;
    const { room, connection } = this;
    if (wanted !== this.screen) {
      this.screen = wanted;
      document.body.dataset.screen = wanted;
      this.sound.close();
      this.menu.setVisible(wanted === 'menu');
      this.lobby.setVisible(wanted === 'lobby');
      this.hud.setVisible(wanted === 'match');
      this.results.setVisible(wanted === 'results');
      this.settingsDialog.setPlace(wanted !== 'match' ? 'menu' : this.solo ? 'solo' : 'online');
      if (wanted === 'menu') this.showcase.open({ kind: 'menu' });
      if (wanted === 'results') this.showcase.open({ kind: 'results', winner: this.result!.winner });
      if (wanted === 'match') this.audio.setSong('battle');
      else if (wanted !== 'results') this.audio.setSong('menu');
    }
    if (wanted === 'lobby' && room) {
      this.lobby.update(room, connection.playerId);
      this.showcase.open({ kind: 'lobby', present: [room.members[0] !== null, room.members[1] !== null] });
    }
    if (wanted === 'results' && this.solo) this.results.updateSolo(this.solo.series);
    else if (wanted === 'results') this.results.update(room, connection.playerId);
  }

  private onVisibility(): void {
    if (document.hidden) {
      // Nobody is watching. Coming back, the player decides when the match goes on.
      if (this.solo && this.client && !this.result) this.settingsDialog.open();
      return;
    }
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
    const { dir, alt } = touch.dir ? touch : keys;
    const bomb = keys.bomb || touch.bomb;
    // Playing on means the volume is right.
    if (this.sound.isOpen && (dir || bomb)) this.sound.close();
    return { dir, alt, bomb };
  }

  /* ------------------------------------------------------------------ frame */

  private readonly frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const elapsed = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    const dt = Math.min(0.1, Math.max(0, elapsed));
    if (this.settings.values.quality === 'auto') this.quality.frame(elapsed);
    if (this.screen !== this.wantedScreen) this.route();

    const playing = this.screen === 'match' && !this.result && !this.isDialogOpen;
    if (this.keyboard.enabled !== playing) {
      this.keyboard.enabled = this.touch.enabled = playing;
      this.keyboard.clear();
      this.touch.clear();
    }
    show(this.touch.element, this.screen === 'match' && this.touch.active);

    this.stage.beginFrame();
    if (this.screen === 'match') {
      this.drawMatch(dt, now);
      return;
    }
    this.showcase.update(dt);
    const { width, height } = this.stage.size;
    if (this.screen === 'lobby') this.showcase.drawLobby(this.lobby.windows());
    else if (this.screen === 'results') this.showcase.drawResults(this.results.freeArea(width, height));
    else {
      this.menu.update(this.connection);
      this.showcase.drawMenu(this.menu.freeArea(width, height));
    }
  };

  private drawMatch(dt: number, now: number): void {
    const client = this.client!;
    if (this.solo) this.runSolo(this.solo, client, now);
    else client.update(now);
    const { clock, stats, match } = client;
    const players = this.playerFrames(client, now);
    this.view.update(dt, { clock, players, bombs: client.shownBombs, powerUps: client.powerUps.values() });
    this.layOut();
    this.camera.update(dt);
    this.stage.draw(this.camera.camera, { x: 0, y: 0, ...this.stage.size });
    const opponent = players[client.slot === 0 ? 1 : 0];
    this.hud.pointAt(this.camera.locate(opponent.x, 0.5, opponent.z));
    this.hud.update({ stats, clock, matchMs: match.rules.matchMs, ping: this.connection.ping }, now);
    this.showWaiting(now);

    const secondsLeft = (match.rules.matchMs - clock) / 1000;
    if (!this.wasLate && secondsLeft <= LATE_SECONDS && this.isPlaying) {
      this.wasLate = true;
      this.audio.play('warning');
      this.audio.setSpeed(1.12);
    }
  }

  private playerFrames(client: MatchClient, now: number): Pair<PlayerFrame> {
    return ([0, 1] as const).map((slot): PlayerFrame => {
      const { x, y, facing, speed } = client.pose(slot, now);
      const { shieldUntil, protectedUntil } = client.stats[slot];
      return {
        x: tileX(x),
        z: tileZ(y),
        facing,
        speed,
        shielded: shieldUntil > client.clock,
        shieldLeft: shieldUntil - client.clock,
        protected: protectedUntil > client.clock,
      };
    }) as Pair<PlayerFrame>;
  }

  private sayGo(now: number): void {
    this.hud.showCount('GO!', 750, now);
    this.audio.play('go');
  }

  /** Milliseconds until play begins or goes on, if that is decided. */
  private timeToGo(now: number): number | null {
    const { room, solo } = this;
    if (solo) return solo.goesOnAt === null ? null : solo.goesOnAt - now;
    const goesOnAt = room?.countdownEndsAt ?? room?.pause?.resumesAt ?? null;
    return goesOnAt === null ? null : goesOnAt - this.connection.serverNow();
  }

  /** The countdown before play, and the reason for a pause. */
  private showWaiting(now: number): void {
    const { room } = this;
    const wait = this.timeToGo(now);
    if (wait !== null) {
      const count = Math.ceil(wait / 1000);
      if (count !== this.lastCount && count > 0) {
        this.lastCount = count;
        this.hud.showCount(count > 3 ? this.client!.match.map.name : String(count), 1100, now);
        if (count <= 3) this.audio.play('countdown');
      }
    } else {
      this.lastCount = 0;
    }
    if (room?.phase !== 'paused' || this.result) {
      this.hud.setBanner(null);
      return;
    }
    const { waitingFor, forfeitAt } = room.pause!;
    const missing = waitingFor.map((slot) => room.members[slot]?.name).join(' and ');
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
    const key = `${width} ${height} ${touch} ${top}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;

    const safe = getComputedStyle(this.insets);
    const [right, bottom, left] = [safe.paddingRight, safe.paddingBottom, safe.paddingLeft].map(parseFloat) as [number, number, number];
    const covered = { top, bottom, side: Math.max(left, right) };
    const portrait = height > width;
    if (touch && portrait) {
      // The controls sit below the arena, where thumbs are.
      covered.bottom = Math.max(bottom, Math.min(230, Math.max(150, height * 0.25)));
      Object.assign(this.touch.element.style, { top: `${height - covered.bottom}px`, height: `${covered.bottom}px` });
    } else if (touch) {
      // The controls sit beside the arena, so thumbs never cover a player.
      covered.side = Math.max(covered.side, Math.min(150, width * 0.155));
      Object.assign(this.touch.element.style, { top: '0', height: `${height}px` });
      this.touch.element.style.setProperty('--side', `${covered.side}px`);
    }
    this.touch.element.dataset.layout = portrait ? 'below' : 'beside';
    this.hud.setView(width, height, covered);
    this.camera.setView(width, height, covered);
  }

  /** Points the camera at the player without gliding there. */
  private placeCamera(): void {
    if (!this.client) return;
    this.layOut();
    const { x, z } = this.playerFrames(this.client, performance.now())[this.client.slot];
    this.camera.follow(x, z);
    this.camera.snap();
  }

  private setQuality(level: Stage['quality']): void {
    if (this.stage.quality !== level) this.stage.setQuality(level);
    this.view.applyQuality();
  }
}
