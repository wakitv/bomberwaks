import { CHARACTERS, type CharacterId, type PlayerSlot } from '@bomberwaks/shared';
import type { PaintPortrait } from '../game/Portraits';
import type { Viewport } from '../game/Stage';
import { CAST, cooldownText } from './cast';
import { freeAreaAround, h, setText, show } from './dom';
import { icon } from './icons';
import { portraitCanvas } from './portrait';

export interface CharacterSelectActions {
  /** Someone looks at a character. */
  look(id: CharacterId): void;
  /** They want the one they are looking at. */
  take(): void;
  back(): void;
}

/** Everyone there is to play as. The one who is picked stands next to the panel, in 3D. */
export class CharacterSelect {
  readonly element: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly tiles: { id: CharacterId; input: HTMLInputElement; face: HTMLCanvasElement }[];
  private readonly done: HTMLButtonElement;
  private readonly name = h('h3', { class: 'choose__name' });
  private readonly title = h('p', { class: 'choose__title' });
  private readonly symbol = h('span', { class: 'token token--ability' });
  private readonly ability = h('b');
  private readonly text = h('span');
  private readonly cooldown = h('span', { class: 'skill__wait' });

  constructor(
    actions: CharacterSelectActions,
    private readonly paint: PaintPortrait,
  ) {
    // Radio buttons bring everything along that a choice needs, such as the arrow keys.
    this.tiles = CHARACTERS.map((id) => ({
      id,
      input: h('input', { type: 'radio', name: 'character', value: id, onchange: () => actions.look(id) }),
      face: portraitCanvas(),
    }));
    this.done = h('button', { class: 'btn btn--gold choose__done', type: 'button', onclick: () => actions.take() });
    this.panel = h(
      'section',
      { class: 'choose__panel label' },
      h('h2', { class: 'choose__heading' }, 'Choose your character'),
      h(
        'div',
        { class: 'tiles', attrs: { role: 'radiogroup', 'aria-label': 'Character' } },
        ...this.tiles.map(({ id, input, face }) => h('label', { class: 'tile', title: CAST[id].name }, input, h('span', { class: 'tile__face' }, face), h('span', { class: 'tile__name' }, CAST[id].name))),
      ),
      h(
        'div',
        { class: 'choose__who', attrs: { 'aria-live': 'polite' } },
        h('div', { class: 'choose__line' }, this.name, this.title),
        h('div', { class: 'skill' }, this.symbol, h('p', { class: 'skill__text' }, this.ability, this.text, this.cooldown)),
      ),
      h('div', { class: 'choose__buttons' }, h('button', { class: 'btn btn--blue', type: 'button', onclick: () => actions.back() }, 'Back'), this.done),
    );
    this.element = h('main', { class: 'choose screen' }, this.panel);
  }

  /** `slot` is the place in the room, because everyone wears the colour of their place. */
  update(picked: CharacterId, slot: PlayerSlot): void {
    this.panel.dataset.slot = String(slot);
    for (const { id, input, face } of this.tiles) {
      input.checked = id === picked;
      this.paint(face, id, slot);
    }
    const { name, title, ability } = CAST[picked];
    if (this.name.textContent === name) return;
    setText(this.name, name);
    setText(this.done, `Choose ${name}`);
    setText(this.title, title);
    this.symbol.replaceChildren(icon(ability.icon));
    setText(this.ability, ability.name);
    setText(this.text, ` ${ability.text} `);
    setText(this.cooldown, cooldownText(picked));
  }

  /** So that the arrow keys work right away. */
  focus(): void {
    this.tiles.find(({ input }) => input.checked)?.input.focus({ preventScroll: true });
  }

  freeArea(width: number, height: number): Viewport {
    return freeAreaAround(this.panel, width, height);
  }

  setVisible(visible: boolean): void {
    show(this.element, visible);
  }
}
