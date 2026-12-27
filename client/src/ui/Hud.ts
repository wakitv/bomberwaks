import type { MatchPlayerInfo, Pair, PlayerSlot, PlayerStats } from '@bomberwaks/shared';
import type { Covered } from '../camera/FollowCamera';
import type { PaintPortrait } from '../game/Portraits';
import type { AbilityState } from '../multiplayer/MatchClient';
import type { SignalState } from '../multiplayer/Signal';
import { AbilityButton } from './AbilityButton';
import { CAST } from './cast';
import { h, replay, setText, show } from './dom';
import { icon, type IconName } from './icons';
import { portraitCanvas } from './portrait';

/** One number with its icon. Jumps when it changes. */
class Stat {
  readonly element: HTMLElement;
  private readonly value = h('b');

  constructor(name: IconName, private readonly title: string) {
    this.element = h('li', { class: `stat stat--${name}` }, icon(name), this.value);
  }

  set(text: string): void {
    if (this.value.textContent === text) return;
    const first = this.value.textContent === '';
    this.value.textContent = text;
    this.element.title = `${this.title}: ${text}`;
    if (!first) replay(this.element, 'stat--changed');
  }
}

/** Tells both players whether someone's ability is ready, or how long it still takes. */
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
  private readonly bombs = new Stat('bomb', 'Bombs you can place');
  private readonly range = new Stat('flame', 'Blast range');
  private readonly speed = new Stat('speed', 'Speed');
  private readonly special = new Stat('star', 'Starburst bombs');
  private readonly shield = new Stat('shield', 'Shield');
  private readonly out = h('span', { class: 'stamp', hidden: true }, 'Out');
  /** Tells why this player stands still. */
  private readonly silence = warning('No signal', 'panel__silence');
  private shownLives = -1;

  constructor(
    readonly slot: PlayerSlot,
    private readonly paint: PaintPortrait,
  ) {
    this.element = h(
      'section',
      { class: `panel panel--${slot}`, attrs: { 'aria-label': `Player ${slot + 1}` } },
      h('span', { class: 'panel__face' }, this.face),
      h('div', { class: 'panel__who' }, h('div', { class: 'panel__line' }, this.name, this.you), h('div', { class: 'panel__line' }, this.lives, this.score)),
      h('ul', { class: 'panel__stats' }, this.ability.element, this.bombs.element, this.range.element, this.speed.element, this.special.element, this.shield.element),
      this.out,
      this.silence,
    );
  }

  begin({ name, character }: MatchPlayerInfo, isLocal: boolean, lives: number): void {
    setText(this.name, name);
    this.paint(this.face, character, this.slot);
    this.ability.begin(character);
    show(this.you, isLocal);
    this.lives.replaceChildren(...Array.from({ length: lives }, () => icon('heart')));
    this.shownLives = -1;
  }

  update(stats: PlayerStats, ability: AbilityState, clock: number, isSilent: boolean): void {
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
    this.speed.set(String(stats.speedLevel));
    show(this.special.element, stats.specialCharges > 0);
    this.special.set(String(stats.specialCharges));
    const shield = Math.ceil((stats.shieldUntil - clock) / 1000);
    show(this.shield.element, shield > 0);
    if (shield > 0) this.shield.set(`${shield}s`);
    this.element.classList.toggle('panel--out', !stats.alive);
    show(this.out, !stats.alive);
  }
}

/** A bad line, in words. */
function warning(text: string, place: string): HTMLElement {
  return h('p', { class: `warning ${place}`, hidden: true, attrs: { role: 'status' } }, icon('nosignal'), text);
}

export interface HudFrame {
  stats: Pair<PlayerStats>;
  abilities: Pair<AbilityState>;
  clock: number;
  matchMs: number;
  /** Round-trip time, or null while there is no connection. */
  ping: number | null;
  signal: SignalState;
  /** The server hears nothing from the opponent. */
  isOpponentSilent: boolean;
}

/** Everything on top of the arena during a match. */
export class Hud {
  readonly element: HTMLElement;
  /** The strip along the top. The arena is shown below it. */
  readonly bar: HTMLElement;
  /** For the mouse, and to see how far the ability is. Touch screens have a larger one next to the bomb. */
  readonly ability = new AbilityButton('hud__ability');
  /** About our own line. */
  readonly warning = warning('Your signal is weak', 'hud__warning');
  private readonly panels: Pair<StatusPanel>;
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
  private localSlot: PlayerSlot = 0;
  /** Points at the opponent while they are outside the picture. */
  private readonly finder = h('div', { class: 'finder', hidden: true, attrs: { 'aria-hidden': 'true' } }, icon('arrow'));
  /** The page, and the part of it that nothing covers. */
  private page = { width: 0, height: 0 };
  private free = { left: 0, right: 0, top: 0, bottom: 0 };

  constructor(openMenu: () => void, soundButton: HTMLElement, paint: PaintPortrait) {
    this.panels = [new StatusPanel(0, paint), new StatusPanel(1, paint)];
    this.bar = h(
      'header',
      { class: 'hud__bar' },
      this.panels[0].element,
      h(
        'div',
        { class: 'cluster' },
        h(
          'div',
          { class: 'cluster__row' },
          h('button', { class: 'cluster__button cluster__menu', type: 'button', title: 'Menu (Esc)', attrs: { 'aria-label': 'Menu' }, onclick: openMenu }, icon('gear')),
          soundButton,
          this.timer,
          this.link,
        ),
        this.fuse,
      ),
      this.panels[1].element,
    );
    this.banner.append(this.bannerTitle, this.bannerText);
    this.element = h('div', { class: 'hud screen' }, this.finder, this.bar, this.ability.element, this.warning, this.count, this.banner);
  }

  begin(players: Pair<MatchPlayerInfo>, localSlot: PlayerSlot, lives: number, isOnline: boolean): void {
    this.localSlot = localSlot;
    for (const panel of this.panels) panel.begin(players[panel.slot], panel.slot === localSlot, lives);
    show(this.link, isOnline);
    show(this.warning, false);
    this.finder.classList.toggle('finder--1', localSlot === 0);
    show(this.banner, false);
    show(this.count, false);
  }

  /** Keeps messages and the pointer to the opponent within the visible part of the arena. */
  setView(width: number, height: number, { top, bottom, side }: Covered): void {
    this.page = { width, height };
    this.free = { left: side, right: width - side, top, bottom: height - bottom };
    this.element.style.setProperty('--top', `${top}px`);
    this.element.style.setProperty('--middle', `${(this.free.top + this.free.bottom) / 2}px`);
  }

  /** Where the opponent is on the page, in pixels. */
  pointAt({ x, y }: { x: number; y: number }): void {
    const { left, right, top, bottom } = this.free;
    // The touch controls are see-through, the strip at the top is not.
    const outside = x < 0 || x > this.page.width || y < top || y > this.page.height;
    show(this.finder, outside);
    if (!outside) return;
    const [atX, atY] = [Math.max(left + 24, Math.min(right - 24, x)), Math.max(top + 24, Math.min(bottom - 24, y))];
    this.finder.style.transform = `translate(${atX}px, ${atY}px) rotate(${Math.atan2(y - atY, x - atX)}rad)`;
  }

  update({ stats, abilities, clock, matchMs, ping, signal, isOpponentSilent }: HudFrame, now: number): void {
    for (const panel of this.panels) panel.update(stats[panel.slot], abilities[panel.slot], clock, isOpponentSilent && panel.slot !== this.localSlot);
    const left = Math.max(0, matchMs - clock);
    const seconds = Math.ceil(left / 1000);
    setText(this.timer, `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
    this.element.classList.toggle('hud--late', seconds <= 30);
    this.fuse.style.setProperty('--burned', (1 - left / matchMs).toFixed(4));

    const quality = ping === null || signal === 'lost' ? 0 : signal === 'weak' || ping >= 180 ? 1 : ping < 90 ? 3 : 2;
    if (this.signal.dataset.quality !== String(quality)) this.signal.dataset.quality = String(quality);
    setText(this.ping, quality === 0 ? 'no signal' : `${Math.round(ping!)} ms`);
    show(this.warning, signal === 'weak');
    if (!this.count.hidden && now > this.countHidesAt) show(this.count, false);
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
