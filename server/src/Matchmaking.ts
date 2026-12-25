/**
 * The quick-match queue. First come, first served. A player can only be in it
 * once, so nobody is ever matched with themselves.
 */
export class Matchmaking {
  private readonly queue = new Set<string>();

  constructor(private readonly onPair: (first: string, second: string) => void) {}

  get size(): number {
    return this.queue.size;
  }

  has(playerId: string): boolean {
    return this.queue.has(playerId);
  }

  join(playerId: string): void {
    this.queue.add(playerId);
    this.pairUp();
  }

  leave(playerId: string): void {
    this.queue.delete(playerId);
  }

  private pairUp(): void {
    while (this.queue.size >= 2) {
      const [first, second] = this.queue as Iterable<string> as [string, string];
      this.queue.delete(first);
      this.queue.delete(second);
      this.onPair(first, second);
    }
  }
}
