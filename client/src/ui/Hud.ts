import { slotsOf, type MatchPlayerInfo, type PerPlayer, type PlayerSlot, type PlayerStats } from '@bomberwaks/shared';
import type { Covered } from '../camera/FollowCamera';
import type { PaintPortrait } from '../game/Portraits';
import type { AbilityState } from '../multiplayer/MatchClient';
import type { SignalState } from '../multiplayer/Signal';
import { AbilityButton } from './AbilityButton';
import { Minimap } from './Minimap';
import { CAST } from './cast';
import { fireKind } from '../game/might';
import { h, replay, setText, show } from './dom';
import { icon, type IconName } from './icons';
import { portraitCanvas } from './portrait';

/** One number with its icon. Jumps when it changes. */
class Stat {
  readonly element: HTMLElement;
  private readonly value = h('b');

  constructor(name: IconName, private readonly title: string, word = '') {
    this.element = h('li', { class: `stat stat--${name}` }, icon(name), this.value, h('span', { class: 'stat__word', attrs: { 'aria-hidden': 'true' } }, word));
  }

  set(text: string): void {
    if (this.value.textContent === text) return;
    const first = this.value.textContent === '';
    this.value.textContent = text;
    this.element.title = `${this.title}: ${text}`;
    if (!first) replay(this.element, 'stat--changed');
  }
}

/** Tells everyone whether someone's ability is ready, or how long it still takes. */
class AbilityStat {
  readonly element = h('li', { class: 'stat stat--ability' });
  private readonly picture = h('span', { class: 'stat__ability' });
  private readonly seconds = h('b');
  private name = '';

  constructor() {
    this.element.append(this.picture, this.seconds);
  }

  begin(id: MatchPlayerInfo['character']): void {
    const { ability } = CAST[id];
    this.name = ability.name;
    this.picture.replaceChildren(icon(ability.icon));
  }

  update({ wait }: AbilityState): void {
    const seconds = Math.ceil(wait / 1000);
    setText(this.seconds, wait > 0 ? String(seconds) : '');
    if (this.element.classList.toggle('stat--ready', wait <= 0) && this.element.dataset.ready !== 'yes') replay(this.element, 'stat--changed');
    this.element.dataset.ready = wait > 0 ? 'no' : 'yes';
    const title = `${this.name}: ${wait > 0 ? `${seconds}s` : 'ready'}`;
    if (this.element.title !== title) this.element.title = title;
  }
}

/** Everything about one player, in a corner at the top. */
class StatusPanel {
  readonly element: HTMLElement;
  private readonly face = portraitCanvas();
  private readonly name = h('b', { class: 'panel__name' });
  private readonly you = h('span', { class: 'panel__you' }, 'You');
  private readonly score = h('span', { class: 'panel__score' });
  private readonly lives = h('div', { class: 'panel__lives' });
  private readonly ability = new AbilityStat();
  private readonly bombs = new Stat('bomb', 'Bombs you can place', 'bombs');
  private readonly range = new Stat('flame', 'Blast range', 'fire');
  private readonly speed = new Stat('speed', 'Speed', 'speed');
  private readonly special = new Stat('star', 'Starburst bombs');
  private readonly shield = new Stat('shield', 'Shield');
  private readonly out = h('span', { class: 'stamp', hidden: true });
  /** Tells why this player stands still. */
  private readonly silence = warning('No signal', 'panel__silence');
  private shownLives = -1;

  constructor(
    readonly slot: PlayerSlot,
    { name, character }: MatchPlayerInfo,
    { isLocal, look, lives, paint }: { isLocal: boolean; look: 'left' | 'right' | 'small'; lives: number; paint: PaintPortrait },
  ) {
    this.element = h(
      'section',
      { class: `panel panel--${slot} panel--${look} ${isLocal ? 'panel--own' : ''}`, attrs: { 'aria-label': `Player ${slot + 1}`, 'data-slot': String(slot) } },
      h('span', { class: 'panel__face' }, this.face),
      h('div', { class: 'panel__who' }, h('div', { class: 'panel__line' }, this.name, this.you), h('div', { class: 'panel__line' }, this.lives, this.score)),
      h('ul', { class: 'panel__stats' }, this.ability.element, this.bombs.element, this.range.element, this.speed.element, this.special.element, this.shield.element),
      this.out,
      this.silence,
    );
    setText(this.name, name);
    paint(this.face, character, slot);
    this.ability.begin(character);
    show(this.you, isLocal);
    this.lives.append(...Array.from({ length: lives }, () => icon('heart')));
  }

  update({ stats, ability, isSilent, hasLeft }: HudPlayer, clock: number): void {
    this.ability.update(ability);
    show(this.silence, isSilent);
    if (stats.lives !== this.shownLives) {
      const lost = this.shownLives > stats.lives;
      this.shownLives = stats.lives;
      [...this.lives.children].forEach((heart, i) => heart.classList.toggle('icon--spent', i >= stats.lives));
      this.lives.setAttribute('aria-label', `${stats.lives} ${stats.lives === 1 ? 'life' : 'lives'} left`);
      if (lost) replay(this.element, 'panel--hit');
    }
    setText(this.score, String(stats.score));
    this.bombs.set(`${Math.max(0, stats.maxBombs - stats.activeBombs)}/${stats.maxBombs}`);
    this.range.set(String(stats.range));
    // In the colour of their fire.
    this.range.element.dataset.fire = fireKind({ range: stats.range, special: false });
    this.speed.set(String(stats.speedLevel));
    show(this.special.element, stats.specialCharges > 0);
    this.special.set(String(stats.specialCharges));
    const shield = Math.ceil((stats.shieldUntil - clock) / 1000);
    show(this.shield.element, shield > 0);
    if (shield > 0) this.shield.set(`${shield}s`);
    this.element.classList.toggle('panel--out', !stats.alive);
    show(this.out, !stats.alive);
    setText(this.out, hasLeft ? 'Left' : 'Out');
  }
}

/** A bad line, in words. */
function warning(text: string, place: string): HTMLElement {
  return h('p', { class: `warning ${place}`, hidden: true, attrs: { role: 'status' } }, icon('nosignal'), text);
}

export interface HudPlayer {
  stats: PlayerStats;
  ability: AbilityState;
  /** The server hears nothing from them. */
  isSilent: boolean;
  hasLeft: boolean;
}

export interface HudFrame {
  players: PerPlayer<HudPlayer>;
  clock: number;
  matchMs: number;
  /** Round-trip time, or null while there is no connection. */
  ping: number | null;
  signal: SignalState;
  /** Whom the camera follows after we are out. */
  watched: string | null;
}

/** Everything on top of the arena during a match. */
export class Hud {
  readonly element: HTMLElement;
  /** The strip along the top. The arena is shown below it. */
  readonly bar: HTMLElement;
  /** For the mouse, and to see how far the ability is. Touch screens have a larger one next to the bomb. */
  readonly ability = new AbilityButton('hud__ability');
  /** Only for those who see through the eyes of their character. */
  readonly map = new Minimap();
  /** What we have just picked up, in large letters. */
  private readonly cry = h('div', { class: 'cry', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private cryHidesAt = 0;
  /** The edge of the picture: red after a hit, golden behind a shield. */
  private readonly edge = h('div', { class: 'edge', attrs: { 'aria-hidden': 'true' } });
  /** About our own line. */
  readonly warning = warning('Your signal is weak', 'hud__warning');
  /** Whoever is out can watch the others. */
  private readonly watch = h('p', { class: 'hud__watch', hidden: true, attrs: { role: 'status' } });
  /** What is special about the place, while the match begins. */
  private readonly note = h('p', { class: 'hud__note', hidden: true, attrs: { role: 'status' } });
  private panels: StatusPanel[] = [];
  /** A duel has one player on each side of the timer. In a squad, everyone else is on the right. */
  private readonly left = h('div', { class: 'hud__side hud__side--left' });
  private readonly right = h('div', { class: 'hud__side hud__side--right' });
  /** Burns down as the match time runs out. */
  private readonly fuse = h('div', { class: 'fuse', attrs: { 'aria-hidden': 'true' } }, h('i', { class: 'fuse__cord' }), h('i', { class: 'fuse__spark' }));
  private readonly timer = h('output', { class: 'timer', attrs: { role: 'timer', 'aria-label': 'Time left' } });
  private readonly signal = h('span', { class: 'signal' }, h('i'), h('i'), h('i'));
  private readonly ping = h('span', { class: 'signal__ping' });
  private readonly link = h('div', { class: 'cluster__link' }, this.signal, this.ping);
  private readonly banner = h('div', { class: 'banner', hidden: true, attrs: { role: 'status' } });
  private readonly bannerTitle = h('strong', { class: 'banner__title' });
  private readonly bannerText = h('span', { class: 'banner__text' });
  private readonly count = h('div', { class: 'count', hidden: true, attrs: { 'aria-live': 'assertive' } });
  private countHidesAt = 0;
  /** Everyone's face, before it begins. */
  private readonly lineup = h('div', { class: 'lineup', hidden: true });
  /** They point at everyone who is outside the picture. */
  private readonly finders = ([0, 1, 2, 3] as const).map((slot) => h('div', { class: `finder finder--${slot}`, hidden: true, attrs: { 'aria-hidden': 'true', 'data-slot': String(slot) } }, icon('arrow')));
  /** The page, and the part of it that nothing covers. */
  private page = { width: 0, height: 0 };
  private free = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(
    openMenu: () => void,
    changeView: () => void,
    soundButton: HTMLElement,
    private readonly paint: PaintPortrait,
  ) {
    this.bar = h(
      'header',
      { class: 'hud__bar' },
      this.left,
      h(
        'div',
        { class: 'cluster' },
        h(
          'div',
          { class: 'cluster__row' },
          h('button', { class: 'cluster__button cluster__menu', type: 'button', title: 'Menu (Esc)', attrs: { 'aria-label': 'Menu' }, onclick: openMenu }, icon('gear')),
          soundButton,
          h('button', { class: 'cluster__button cluster__view', type: 'button', title: 'Change the view (V)', attrs: { 'aria-label': 'Change the view' }, onclick: changeView }, icon('eye')),
          this.timer,
          this.link,
        ),
        this.fuse,
      ),
      this.right,
    );
    this.banner.append(this.bannerTitle, this.bannerText);
    this.element = h('div', { class: 'hud screen' }, this.edge, ...this.finders, this.map.element, this.cry, this.bar, this.ability.element, this.warning, this.watch, this.note, this.lineup, this.count, this.banner);
  }

  begin(players: PerPlayer<MatchPlayerInfo>, localSlot: PlayerSlot, lives: number): void {
    const isSquad = players.length > 2;
    this.panels = slotsOf(players).map((slot) => {
      const isLocal = slot === localSlot;
      const look = isSquad ? (isLocal ? 'left' : 'small') : slot === 0 ? 'left' : 'right';
      return new StatusPanel(slot, players[slot], { isLocal, look, lives, paint: this.paint });
    });
    const isLeft = ({ slot }: StatusPanel): boolean => (isSquad ? slot === localSlot : slot === 0);
    this.left.replaceChildren(...this.panels.filter(isLeft).map(({ element }) => element));
    this.right.replaceChildren(...this.panels.filter((panel) => !isLeft(panel)).map(({ element }) => element));
    this.bar.classList.toggle('hud__bar--squad', isSquad);
    show(this.warning, false);
    show(this.watch, false);
    show(this.note, false);
    for (const finder of this.finders) show(finder, false);
    show(this.banner, false);
    show(this.count, false);
    show(this.lineup, false);
    show(this.cry, false);
    this.edge.classList.remove('edge--hurt');
  }

  /** Keeps messages and pointers within the visible part of the arena. */
  setView(width: number, height: number, { top, bottom, side }: Covered): void {
    this.page = { width, height };
    this.free = { left: side, right: width - side, top, bottom: height - bottom };
    this.element.style.setProperty('--top', `${top}px`);
    this.element.style.setProperty('--middle', `${(this.free.top + this.free.bottom) / 2}px`);
  }

  /** Where the others are on the page, in pixels. Those who are out are not on the list. */
  pointAt(others: readonly { slot: PlayerSlot; x: number; y: number }[]): void {
    const { left, right, top, bottom } = this.free;
    this.finders.forEach((finder, slot) => {
      const other = others.find((each) => each.slot === slot);
      // The touch controls are see-through, the strip at the top is not.
      const isOutside = !!other && (other.x < 0 || other.x > this.page.width || other.y < top || other.y > this.page.height);
      show(finder, isOutside);
      if (!isOutside) return;
      const { x, y } = other;
      const [atX, atY] = [Math.max(left + 24, Math.min(right - 24, x)), Math.max(top + 24, Math.min(bottom - 24, y))];
      finder.style.transform = `translate(${atX}px, ${atY}px) rotate(${Math.atan2(y - atY, x - atX)}rad)`;
    });
  }

  update({ players, clock, matchMs, ping, signal, watched }: HudFrame, now: number): void {
    for (const panel of this.panels) panel.update(players[panel.slot], clock);
    const left = Math.max(0, matchMs - clock);
    const seconds = Math.ceil(left / 1000);
    setText(this.timer, `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    this.element.classList.toggle('hud--late', seconds <= 30);
    this.fuse.style.setProperty('--burned', (1 - left / matchMs).toFixed(4));

    const quality = ping === null || signal === 'lost' ? 0 : signal === 'weak' || ping >= 180 ? 1 : ping < 90 ? 3 : 2;
    if (this.signal.dataset.quality !== String(quality)) this.signal.dataset.quality = String(quality);
    setText(this.ping, quality === 0 ? 'no signal' : `${Math.round(ping!)} ms`);
    show(this.warning, signal === 'weak' && !watched);
    show(this.watch, !!watched);
    if (watched) setText(this.watch, `You are out. Watching ${watched}.`);
    if (!this.count.hidden && now > this.countHidesAt) show(this.count, false);
    if (!this.cry.hidden && now > this.cryHidesAt) show(this.cry, false);
  }

  /** Who plays against whom. */
  setLineup(players: PerPlayer<MatchPlayerInfo>, faces: PerPlayer<HTMLCanvasElement>): void {
    this.lineup.replaceChildren(
      ...players.flatMap(({ name }, slot) => {
        const card = h('div', { class: 'lineup__player', attrs: { 'data-slot': String(slot) } }, faces[slot]!, h('span', {}, name));
        return slot === 0 ? [card] : [h('b', {}, 'VS'), card];
      }),
    );
    this.lineup.classList.toggle('lineup--squad', players.length > 2);
  }

  showLineup(isShown: boolean): void {
    if (this.lineup.hidden === isShown) show(this.lineup, isShown);
  }

  /** Shows a big number or word in the middle for a moment. */
  showCount(text: string, ms: number, now: number): void {
    this.countHidesAt = now + ms;
    show(this.count, true);
    if (this.count.textContent === text) return;
    this.count.textContent = text;
    this.count.classList.toggle('count--word', text.length > 1);
    replay(this.count, 'count--hit');
  }

  /** Tells whoever sees through the eyes of their character what they cannot see: themselves. */
  setInside(isInside: boolean, isShielded: boolean): void {
    this.element.classList.toggle('hud--inside', isInside);
    this.edge.classList.toggle('edge--shield', isInside && isShielded);
  }

  showHurt(): void {
    replay(this.edge, 'edge--hurt');
  }

  /** Calls out what we have picked up. */
  shout(text: string, color: string, now: number, at: { x: number; y: number } | null): void {
    this.cryHidesAt = now + 1100;
    show(this.cry, true);
    // From above it rises out of our character, so it covers nothing else.
    this.cry.classList.toggle('cry--there', at !== null);
    if (at) for (const [name, value] of Object.entries(at)) this.cry.style.setProperty(`--${name}`, `${Math.round(value)}px`);
    this.cry.textContent = text;
    this.cry.style.setProperty('--color', color);
    replay(this.cry, 'cry--new');
  }

  setNote(text: string | null): void {
    show(this.note, text !== null);
    if (text !== null) setText(this.note, text);
  }

  setBanner(title: string | null, text = ''): void {
    show(this.banner, title !== null);
    if (title === null) return;
    setText(this.bannerTitle, title);
    setText(this.bannerText, text);
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }
}
