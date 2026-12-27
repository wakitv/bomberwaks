import {
  CHARACTERS,
  DEFAULT_RULES,
  GameSimulation,
  generateArena,
  type InputWire,
  type MatchResult,
  type MatchState,
  type Profile,
  type RandomSource,
  type SeriesScore,
  type Snapshot,
} from '@bomberwaks/shared';
import { Bot } from './Bot';
import { SKILLS, type Level } from './skills';

/** Time to get the fingers back on the keys after a pause. */
const RESUME_MS = 2000;

const BOT_NAMES: Readonly<Record<Level, string>> = { easy: 'Easy bot', normal: 'Normal bot', hard: 'Hard bot' };

/**
 * Matches against a bot, one after the other. They run right here in the browser,
 * with the same simulation the server uses for online matches. So they need no
 * connection, nothing arrives late, and a match can be paused.
 *
 * The player is always Player 1.
 */
export class SoloGame {
  readonly series: SeriesScore = { wins: [0, 0], draws: 0 };
  /** When play begins or goes on, on the clock of performance.now(). */
  goesOnAt: number | null = null;
  isPlaying = false;
  private simulation: GameSimulation | null = null;
  private bot: Bot | null = null;
  private inputs: InputWire[] = [];
  private arena: string | undefined;
  private readonly opponent: Profile;

  constructor(
    private readonly level: Level,
    private readonly player: Profile,
    private readonly random: RandomSource = Math.random,
  ) {
    // Never the player's own character, so that nobody has to look twice.
    const others = CHARACTERS.filter((id) => id !== player.character);
    this.opponent = { name: BOT_NAMES[level], character: others[Math.floor(random() * others.length)]! };
  }

  /** Sets up a new match, in another arena than the last one. */
  begin(now: number): MatchState {
    const { random } = this;
    const arena = generateArena(random, this.arena);
    this.arena = arena.map.id;
    this.simulation = new GameSimulation({
      matchId: `solo-${Date.now()}`,
      players: [
        { playerId: 'you', name: this.player.name, character: this.player.character },
        { playerId: 'bot', ...this.opponent },
      ],
      rules: DEFAULT_RULES,
      arena,
      random,
    });
    this.bot = new Bot(1, SKILLS[this.level], random);
    this.inputs = [];
    this.isPlaying = false;
    this.goesOnAt = now + DEFAULT_RULES.countdownMs;
    return this.simulation.state();
  }

  /** Call once per frame. Returns true at the moment play begins or goes on. */
  update(now: number, isPaused: boolean): boolean {
    if (this.simulation?.result) return false;
    if (isPaused) {
      this.isPlaying = false;
      this.goesOnAt = null;
      return false;
    }
    if (this.isPlaying) return false;
    this.goesOnAt ??= now + RESUME_MS;
    if (now < this.goesOnAt) return false;
    this.goesOnAt = null;
    this.isPlaying = true;
    return true;
  }

  /** Takes what the player pressed. There is one input per tick, so inputs also set the pace. */
  send(input: InputWire): void {
    if (this.isPlaying) this.inputs.push(input);
  }

  /** Plays one tick for every input since the last call. */
  play(): Snapshot[] {
    const snapshots: Snapshot[] = [];
    const { simulation, bot, inputs } = this;
    this.inputs = [];
    for (const [seq, dir, alt, bomb, ability] of inputs) {
      if (!simulation || !bot || simulation.result) break;
      const view = simulation.state();
      simulation.enqueueInput(0, { seq, dir, alt, bomb: bomb === 1, ability: ability === 1 });
      simulation.enqueueInput(1, { seq: view.tick + 1, ...bot.act(view) });
      snapshots.push(simulation.step());
    }
    return snapshots;
  }

  /** The result, once, as soon as the match is over. */
  takeResult(): MatchResult | null {
    const result = this.simulation?.result ?? null;
    if (!result || !this.bot) return null;
    this.bot = null;
    this.isPlaying = false;
    if (result.winner === null) this.series.draws++;
    else this.series.wins[result.winner]++;
    return result;
  }
}
