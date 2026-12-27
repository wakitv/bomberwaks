import { CHARACTERS, DEFAULT_RULES } from '@bomberwaks/shared';
import { CAST, cooldownText } from './cast';
import { Dialog } from './Dialog';
import { h } from './dom';
import { icon, type IconName } from './icons';

const keys = (...names: string[]): HTMLElement => h('span', { class: 'keys' }, ...names.map((name) => h('kbd', {}, name)));
const arrowKeys = (): HTMLElement =>
  h('span', { class: 'keys', attrs: { role: 'img', 'aria-label': 'Arrow keys' } }, ...(['up', 'left', 'down', 'right'] as const).map((way) => h('kbd', { class: `arrow arrow--${way}` }, icon('arrow'))));

const POWER_UPS: [IconName, string, string][] = [
  ['bomb', 'Bomb up', 'One more bomb at a time.'],
  ['flame', 'Fire up', 'Your blasts reach one tile further.'],
  ['speed', 'Speed up', 'You move faster.'],
  ['shield', 'Shield', `Absorbs one hit, or wears off after ${DEFAULT_RULES.shieldMs / 1000} seconds.`],
  ['star', 'Starburst', 'Your next bomb burns through crates and also hits the diagonals.'],
];

export class HowToPlay extends Dialog {
  constructor() {
    super('How to play', 'dialog--wide');
    const minutes = DEFAULT_RULES.matchMs / 60_000;
    this.body.append(
      h('p', { class: 'lead' }, 'Trap your opponent in a blast before they trap you. The last player with a life left wins.'),
      h(
        'div',
        { class: 'guide' },
        h(
          'section',
          {},
          h('h3', {}, 'Controls'),
          h(
            'dl',
            { class: 'controls' },
            h('dt', {}, 'Move'),
            h('dd', {}, keys('W', 'A', 'S', 'D'), ' or ', arrowKeys()),
            h('dt', {}, 'Bomb'),
            h('dd', {}, keys('Space'), ' or ', keys('Enter')),
            h('dt', {}, 'Ability'),
            h('dd', {}, keys('E'), ' or ', keys('/')),
            h('dt', {}, 'Touch'),
            h('dd', {}, 'Drag on the left to move. The bomb and your ability are on the right.'),
            h('dt', {}, 'Sound'),
            h('dd', {}, keys('M'), ' to mute, or use the loudspeaker button'),
            h('dt', {}, 'Menu'),
            h('dd', {}, keys('Esc'), ' also pauses a match against a bot'),
          ),
        ),
        h(
          'section',
          {},
          h('h3', {}, 'Rules'),
          h(
            'ul',
            { class: 'rules' },
            h('li', {}, `Everyone starts with ${DEFAULT_RULES.startingLives} lives.`),
            h('li', {}, `A bomb goes off after ${DEFAULT_RULES.fuseMs / 1000} seconds and burns in four directions.`),
            h('li', {}, 'Stone stops a blast. Crates break, and some hide a power-up.'),
            h('li', {}, 'A blast sets off every other bomb it reaches.'),
            h('li', {}, 'Your own bombs hurt you too.'),
            h('li', {}, 'Every character has an ability of its own. Use it, then wait until it is ready again.'),
            h('li', {}, `After ${minutes} minutes, whoever has more lives wins. Out at the same moment means a draw.`),
          ),
        ),
        h('section', { class: 'guide__wide' }, h('h3', {}, 'Power-ups'), h('ul', { class: 'tokens' }, ...POWER_UPS.map(([name, title, text]) => h('li', {}, h('span', { class: `token token--${name}` }, icon(name)), h('span', {}, h('b', {}, title), text))))),
        h(
          'section',
          { class: 'guide__wide' },
          h('h3', {}, 'Characters and abilities'),
          h(
            'ul',
            { class: 'tokens' },
            ...CHARACTERS.map((id) => {
              const { name, ability } = CAST[id];
              return h('li', {}, h('span', { class: 'token token--ability' }, icon(ability.icon)), h('span', {}, h('b', {}, `${name}: ${ability.name}`), `${ability.text} ${cooldownText(id)}`));
            }),
          ),
        ),
      ),
    );
  }
}
