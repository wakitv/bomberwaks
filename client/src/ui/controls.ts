import type { SettingsStore } from '../settings';
import { h } from './dom';
import { icon, type IconName } from './icons';
import { MODE_NAMES } from './messages';

/** A big button that says what it leads to. */
export function choice(title: string, text: string, tone: 'red' | 'blue' | 'gold', symbol: IconName, run: () => void): HTMLButtonElement {
  return h(
    'button',
    { class: `choice choice--${tone}`, type: 'button', onclick: run },
    h('span', { class: 'choice__icon' }, icon(symbol)),
    h('span', { class: 'choice__text' }, h('b', {}, title), h('span', {}, text)),
  );
}

/** A slider for one volume. Every slider for the same volume moves along. */
function slider(store: SettingsStore, label: string, key: 'music' | 'effects', onRelease: (() => void) | null = null): HTMLElement {
  const input = h('input', { type: 'range', min: '0', max: '100', step: '5' });
  input.oninput = () => {
    store.set(key, Number(input.value) / 100);
    // Whoever changes the volume wants to hear it.
    store.set('muted', false);
  };
  input.onchange = onRelease;
  store.watch((settings) => {
    input.value = String(Math.round(settings[key] * 100));
    input.style.setProperty('--value', `${input.value}%`);
  });
  return h('label', { class: 'setting setting--slider' }, h('span', {}, label), input);
}

/** One against one, or against three. Every switch shows the same. */
export function modeSwitch(store: SettingsStore, name: string): HTMLElement {
  const labels = (['duel', 'squad'] as const).map((mode) => {
    const input = h('input', { type: 'radio', name, value: mode, onchange: () => store.set('mode', mode) });
    store.watch((settings) => (input.checked = settings.mode === mode));
    return h('label', {}, input, h('span', {}, MODE_NAMES[mode]));
  });
  return h('div', { class: 'segments segments--mode', attrs: { role: 'radiogroup', 'aria-label': 'Mode' } }, ...labels);
}

export function toggle(store: SettingsStore, label: string, key: 'muted' | 'shake'): HTMLElement {
  const input = h('input', { type: 'checkbox', attrs: { role: 'switch' } });
  input.onchange = () => store.set(key, input.checked);
  store.watch((settings) => (input.checked = settings[key]));
  return h('label', { class: 'setting setting--toggle' }, h('span', {}, label), input);
}

/** Everything about sound. `tryOut` plays an example at the new volume. */
export function soundControls(store: SettingsStore, tryOut: () => void): HTMLElement[] {
  return [slider(store, 'Music', 'music'), slider(store, 'Sound effects', 'effects', tryOut), toggle(store, 'Mute everything', 'muted')];
}
