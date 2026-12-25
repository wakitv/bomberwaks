import { h } from './dom';

/** The bomb that stands in for the letter O. Also the shape of the favicon. */
const BOMB = `
  <svg viewBox="0 0 100 116" aria-hidden="true" class="logo__bomb">
    <path d="M66 22c4-15 14-20 26-15" fill="none" stroke="#17142b" stroke-width="13" stroke-linecap="round"/>
    <path d="M66 22c4-15 14-20 26-15" fill="none" stroke="#f9ecd0" stroke-width="5" stroke-linecap="round"/>
    <circle cx="48" cy="67" r="46" fill="#17142b"/>
    <path d="m54 14 22 13-8 14-22-13z" fill="#f6b024" stroke="#17142b" stroke-width="6" stroke-linejoin="round"/>
    <circle cx="48" cy="67" r="38" fill="#2349c9"/>
    <path d="M22 60a28 28 0 0 1 22-22" fill="none" stroke="#a9c4ff" stroke-width="8" stroke-linecap="round"/>
    <g class="logo__spark"><path d="m92-8 4 9 9-4-4 9 9 4-9 4 4 9-9-4-4 9-4-9-9 4 4-9-9-4 9-4-4-9 9 4z" fill="#f6b024" stroke="#d8321f" stroke-width="3"/></g>
  </svg>`;

export function logo(): HTMLElement {
  const top = h('span', { class: 'logo__top', attrs: { 'aria-hidden': 'true' } });
  top.innerHTML = `<span>B</span>${BOMB}<span>MBER</span>`;
  return h('h1', { class: 'logo', attrs: { 'aria-label': 'Bomberwaks' } }, top, h('span', { class: 'logo__bottom', attrs: { 'aria-hidden': 'true' } }, 'WAKS'));
}
