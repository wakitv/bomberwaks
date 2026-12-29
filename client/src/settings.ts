import type { GameMode } from '@bomberwaks/shared';
import type { Quality } from './game/Stage';
import { deviceStorage } from './multiplayer/storage';

export type KeySet = 'both' | 'wasd' | 'arrows';
/** Through the eyes of the own character, or the whole arena from above. */
export type View = 'eyes' | 'above';

export interface Settings {
  /** 0 to 1. */
  music: number;
  effects: number;
  muted: boolean;
  quality: 'auto' | Quality;
  shake: boolean;
  keys: KeySet;
  view: View;
  /** What to play next: one against one, or a squad. */
  mode: GameMode;
}

const DEFAULTS: Settings = {
  music: 0.6,
  effects: 0.8,
  muted: false,
  quality: 'auto',
  shake: true,
  keys: 'both',
  view: 'above',
  mode: 'duel',
};

const CHOICES = {
  quality: ['auto', 'low', 'medium', 'high'],
  keys: ['both', 'wasd', 'arrows'],
  view: ['above', 'eyes'],
  mode: ['duel', 'squad'],
} as const;

function load(): Settings {
  const settings = { ...DEFAULTS };
  try {
    const saved = JSON.parse(deviceStorage.get('settings') ?? '{}') as Partial<Record<keyof Settings, unknown>>;
    for (const key of ['music', 'effects'] as const) {
      const value = saved[key];
      if (typeof value === 'number' && value >= 0 && value <= 1) settings[key] = value;
    }
    for (const key of ['muted', 'shake'] as const) {
      const value = saved[key];
      if (typeof value === 'boolean') settings[key] = value;
    }
    for (const key of ['quality', 'keys', 'view', 'mode'] as const) {
      if ((CHOICES[key] as readonly unknown[]).includes(saved[key])) Object.assign(settings, { [key]: saved[key] });
    }
  } catch {
    // Unreadable settings are the same as none.
  }
  return settings;
}

/** The player's preferences. Changes are saved and announced right away. */
export class SettingsStore {
  readonly values: Settings = load();
  private readonly listeners: ((settings: Settings) => void)[] = [];

  set<K extends keyof Settings>(key: K, value: Settings[K]): void {
    if (this.values[key] === value) return;
    this.values[key] = value;
    deviceStorage.set('settings', JSON.stringify(this.values));
    for (const listener of this.listeners) listener(this.values);
  }

  /** Calls the listener now and after every change. */
  watch(listener: (settings: Settings) => void): void {
    this.listeners.push(listener);
    listener(this.values);
  }
}
