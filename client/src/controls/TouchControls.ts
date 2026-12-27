import { Dir } from '@bomberwaks/shared';
import { AbilityButton } from '../ui/AbilityButton';
import { h } from '../ui/dom';
import { icon } from '../ui/icons';

/** Movement smaller than this is a resting thumb, in pixels. */
const DEAD_ZONE = 12;
const RADIUS = 46;
/** From this slant on, the thumb means the other axis as well: the next turn is taken as soon as it is possible. */
const SLANT = 0.3;

/** A thumb stick, a bomb button and a button for the ability, for phones and tablets. */
export class TouchControls {
  readonly element: HTMLElement;
  enabled = false;
  /** True on touch devices, and after the first touch on any other. */
  active = matchMedia('(pointer: coarse)').matches;
  private readonly zone: HTMLElement;
  private readonly stick: HTMLElement;
  private readonly knob = h('i', { class: 'stick__knob' });
  private readonly button: HTMLElement;
  readonly ability = new AbilityButton('touch__ability');
  private pointer: number | null = null;
  private origin = { x: 0, y: 0 };
  private dir: Dir = Dir.None;
  private alt: Dir = Dir.None;
  private tapped: Dir = Dir.None;
  private bomb = false;

  constructor() {
    this.stick = h('div', { class: 'stick' }, this.knob);
    this.zone = h('div', { class: 'touch__zone', attrs: { 'aria-hidden': 'true' } }, this.stick);
    this.button = h('button', { class: 'touch__bomb', type: 'button', attrs: { 'aria-label': 'Place a bomb' } }, icon('bomb'));
    this.element = h('div', { class: 'touch', hidden: true }, this.zone, this.button, this.ability.element);

    window.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch') this.active = true;
    });
    this.zone.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      // The latest thumb steers. Some browsers forget to say that the one before it is gone.
      this.dir = this.alt = Dir.None;
      this.knob.style.transform = '';
      this.pointer = event.pointerId;
      this.zone.setPointerCapture(event.pointerId);
      this.origin = { x: event.clientX, y: event.clientY };
      this.placeStick();
      this.stick.classList.add('stick--held');
    });
    this.zone.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.pointer) this.move(event.clientX, event.clientY);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.zone.addEventListener(type, (event) => {
        if (event.pointerId === this.pointer) this.release();
      });
    }
    this.button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      this.bomb = true;
      this.button.classList.add('touch__bomb--held');
      navigator.vibrate?.(12);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
      this.button.addEventListener(type, () => this.button.classList.remove('touch__bomb--held'));
    }
    this.element.addEventListener('contextmenu', (event) => event.preventDefault());
    // Two thumbs on the glass are not a pinch, and holding a button does not select anything. iPhones only listen to this.
    this.element.addEventListener('touchstart', (event) => event.preventDefault(), { passive: false });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }

  clear(): void {
    this.release();
    this.tapped = Dir.None;
    this.bomb = false;
    this.ability.take();
  }

  sample(): { dir: Dir; alt: Dir; bomb: boolean; ability: boolean } {
    const { bomb } = this;
    const ability = this.ability.take();
    const dir = this.dir !== Dir.None ? this.dir : this.tapped;
    this.bomb = false;
    this.tapped = Dir.None;
    return this.enabled ? { dir, alt: this.alt, bomb, ability } : { dir: Dir.None, alt: Dir.None, bomb: false, ability: false };
  }

  private move(clientX: number, clientY: number): void {
    let x = clientX - this.origin.x;
    let y = clientY - this.origin.y;
    const reach = Math.hypot(x, y);
    if (reach > RADIUS) {
      // The stick follows a thumb that wanders off, so turning back is instant.
      this.origin.x += x * (1 - RADIUS / reach);
      this.origin.y += y * (1 - RADIUS / reach);
      x *= RADIUS / reach;
      y *= RADIUS / reach;
      this.placeStick();
    }
    this.knob.style.transform = `translate(${x}px, ${y}px)`;
    if (reach < DEAD_ZONE) {
      this.dir = this.alt = Dir.None;
      return;
    }
    const horizontal = x < 0 ? Dir.Left : Dir.Right;
    const vertical = y < 0 ? Dir.Up : Dir.Down;
    // Changing between axes needs a clear movement, or diagonals would flicker.
    const wasHorizontal = this.dir === Dir.Left || this.dir === Dir.Right;
    const bias = this.dir === Dir.None ? 1 : wasHorizontal ? 1.3 : 1 / 1.3;
    const isHorizontal = Math.abs(x) * bias > Math.abs(y);
    const [main, side, share] = isHorizontal ? [horizontal, vertical, Math.abs(y / (x || 1))] : [vertical, horizontal, Math.abs(x / (y || 1))];
    this.dir = this.tapped = main;
    this.alt = share > SLANT ? side : Dir.None;
  }

  private placeStick(): void {
    const box = this.zone.getBoundingClientRect();
    this.stick.style.left = `${this.origin.x - box.left}px`;
    this.stick.style.top = `${this.origin.y - box.top}px`;
  }

  private release(): void {
    this.pointer = null;
    this.dir = this.alt = Dir.None;
    this.stick.classList.remove('stick--held');
    this.stick.style.left = this.stick.style.top = '';
    this.knob.style.transform = '';
  }
}
