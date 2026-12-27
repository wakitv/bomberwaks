import { tabStorage } from '../multiplayer/storage';
import { Dialog } from './Dialog';
import { h } from './dom';
import { icon } from './icons';

/** Wider than this on its short side, it is a tablet, and there is enough room either way. In pixels. */
const PHONE = 620;

/** `lock` is missing in the types, because not every browser has it. */
type LockableOrientation = ScreenOrientation & { lock?(orientation: 'landscape'): Promise<void> };

/** Recommends holding a phone sideways. Playing upright still works, so it only asks once. */
export class TurnHint extends Dialog {
  private readonly upright = matchMedia('(orientation: portrait)');

  constructor() {
    super('Play in landscape', 'dialog--small dialog--turn');
    const button = (text: string, tone: string, run: () => void) => h('button', { class: `btn ${tone} btn--wide`, type: 'button', onclick: run }, text);
    this.body.append(
      h('div', { class: 'turn', attrs: { 'aria-hidden': 'true' } }, icon('turn')),
      h('p', { class: 'lead' }, 'The game is better with your phone held sideways. You see more of the arena, and your thumbs do not cover it.'),
      ...(this.canTurn ? [button('Turn to landscape', 'btn--red', () => void this.turn())] : []),
      button(this.canTurn ? 'Not now' : 'Got it', this.canTurn ? 'btn--paper' : 'btn--gold', () => this.close()),
    );
    // Already done.
    this.upright.addEventListener('change', () => {
      if (!this.upright.matches) this.close();
    });
  }

  /** Shows it to whoever holds a phone upright, once per visit. */
  offer(): void {
    const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) <= PHONE;
    if (!isPhone || !this.upright.matches || tabStorage.get('turned')) return;
    tabStorage.set('turned', 'yes');
    this.open();
    // Nobody has pressed anything yet, so nothing should look as if it was chosen.
    (document.activeElement as HTMLElement | null)?.blur();
  }

  /** A page may only turn the screen while it fills all of it. iPhones let it do neither. */
  private get canTurn(): boolean {
    return document.fullscreenEnabled && typeof (screen.orientation as LockableOrientation | undefined)?.lock === 'function';
  }

  private async turn(): Promise<void> {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (screen.orientation as LockableOrientation).lock?.('landscape');
    } catch {
      // Some browsers only find out now that they cannot do it. Then a hand has to.
    }
    this.close();
  }
}
