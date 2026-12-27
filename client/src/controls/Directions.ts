import { Dir } from '@bomberwaks/shared';

/**
 * Turns pressed and released directions into the pair the game needs: the one
 * pressed last, and another that is still held. A quick tap is never lost, even
 * if it is over before the next sample.
 */
export class Directions {
  private held: Dir[] = [];
  private tapped: Dir = Dir.None;

  press(dir: Dir): void {
    this.held = [...this.held.filter((other) => other !== dir), dir];
    this.tapped = dir;
  }

  isHeld(dir: Dir): boolean {
    return this.held.includes(dir);
  }

  release(dir: Dir): void {
    this.held = this.held.filter((other) => other !== dir);
  }

  clear(): void {
    this.held = [];
    this.tapped = Dir.None;
  }

  sample(): { dir: Dir; alt: Dir } {
    const dir = this.held.at(-1) ?? this.tapped;
    this.tapped = Dir.None;
    return { dir, alt: this.held.at(-2) ?? Dir.None };
  }
}
