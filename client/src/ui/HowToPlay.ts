import { CHARACTERS, DEFAULT_RULES, PLACES, rulesFor } from '@bomberwaks/shared';
import { ARMOR_FROM, SHIELD_FROM } from '../game/might';
import { LOOKS } from '../game/places';
import { CAST, cooldownText } from './cast';
import { Dialog } from './Dialog';
import { h } from './dom';
import { icon, type IconName } from './icons';

const keys = (...names: string[]): HTMLElement => h('span', { class: 'keys' }, ...names.map((name) => h('kbd', {}, name)));
const arrowKeys = (): HTMLElement =>
  h('span', { class: 'keys', attrs: { role: 'img', 'aria-label': 'Arrow keys' } }, ...(['up', 'left', 'down', 'right'] as const).map((way) => h('kbd', { class: `arrow arrow--${way}` }, icon('arrow'))));

const POWER_UPS: [IconName, string, string][] = [
  ['bomb', 'Bomb up', 'One more bomb at a time.'],
  ['flame', 'Fire up', 'Your blasts reach one tile further. Strong bombs and their fire turn green, and then blue.'],
  ['speed', 'Speed up', 'You move faster.'],
  ['shield', 'Shield', `Absorbs one hit, or wears off after ${DEFAULT_RULES.shieldMs / 1000} seconds.`],
  ['star', 'Starburst', 'Your next bomb burns through crates and also hits the diagonals.'],
];

export class HowToPlay extends Dialog {
  constructor() {
    super('How to play', 'dialog--wide');
    const minutes = (['duel', 'squad'] as const).map((mode) => rulesFor(mode, DEFAULT_RULES).matchMs / 60_000);
    this.body.append(
      h('p', { class: 'lead' }, 'Trap the others in a blast before they trap you. The last player with a life left wins.'),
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
            h('dt', {}, 'First person'),
            h('dd', {}, 'Forward is where you look. Hold it, and tap left or right before a corner. You turn as soon as there is a way. Back walks backwards. Drag over the arena to look around.'),
            h('dt', {}, 'View'),
            h('dd', {}, keys('V'), ' or the eye button: the arena from above, or first person'),
            h('dt', {}, 'Bomb'),
            h('dd', {}, keys('Space'), ' or ', keys('Enter')),
            h('dt', {}, 'Ability'),
            h('dd', {}, keys('E'), ' or ', keys('/')),
            h('dt', {}, 'Touch'),
            h('dd', {}, 'Drag on the left to move. The bomb and your ability are on the right.'),
            h('dt', {}, 'Sound'),
            h('dd', {}, keys('M'), ' to mute, or use the loudspeaker button'),
            h('dt', {}, 'Menu'),
            h('dd', {}, keys('Esc')),
          ),
        ),
        h(
          'section',
          {},
          h('h3', {}, 'Rules'),
          h(
            'ul',
            { class: 'rules' },
            h('li', {}, 'Play 1 vs 1, or 1 vs 3 on a larger map. There are no teams.'),
            h('li', {}, `Everyone starts with ${DEFAULT_RULES.startingLives} lives.`),
            h('li', {}, `A bomb goes off after ${DEFAULT_RULES.fuseMs / 1000} seconds and burns in four directions.`),
            h('li', {}, 'The floor shows where the fire of every bomb will reach. It turns red shortly before.'),
            h('li', {}, 'Stone stops a blast. Crates break, and some hide a power-up.'),
            h('li', {}, 'A blast sets off every other bomb it reaches.'),
            h('li', {}, 'Your own bombs hurt you too.'),
            h('li', {}, `After ${ARMOR_FROM} power-ups that last, your character puts on armor, and after ${SHIELD_FROM} golden armor with a shield. That shows how strong someone is. It does not stop a blast.`),
            h('li', {}, 'Every character has an ability of its own. Use it, then wait until it is ready again.'),
            h('li', {}, 'The name and the character of an account are for good. This browser can have up to three accounts.'),
            h('li', {}, 'If there is nobody to play with, bots take the open places in a quick match.'),
            h('li', {}, `After ${minutes[0]} minutes, or ${minutes[1]} with four players, whoever has the most lives wins. Out at the same moment means a draw.`),
          ),
        ),
        h('section', { class: 'guide__wide' }, h('h3', {}, 'Power-ups'), h('ul', { class: 'tokens' }, ...POWER_UPS.map(([name, title, text]) => h('li', {}, h('span', { class: `token token--${name}` }, icon(name)), h('span', {}, h('b', {}, title), text))))),
        h(
          'section',
          { class: 'guide__wide' },
          h('h3', {}, 'Places'),
          h(
            'ul',
            { class: 'tokens' },
            ...PLACES.map((place) => {
              const { name, special } = LOOKS[place];
              return h('li', {}, h('span', { class: `token token--${special.icon}` }, icon(special.icon)), h('span', {}, h('b', {}, name), special.text));
            }),
          ),
        ),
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
