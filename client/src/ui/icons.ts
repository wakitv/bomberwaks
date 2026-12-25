const PATHS = {
  heart: '<path d="M12 21C5 15.4 2.5 12 2.5 8.300a4.800 4.800 0 0 1 9.500-1.500 4.800 4.800 0 0 1 9.500 1.500C21.500 12 19 15.400 12 21Z"/>',
  bomb: '<circle cx="10" cy="14.500" r="7.500"/><path d="m14.200 6.200 3.600 3.600-1.700 1.700-3.600-3.600z"/><path d="M17 7c.3-2.600 2-3.700 4.300-3.200" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round"/>',
  flame: '<path d="M12.500 1.500c.8 4-1 5.600-2.700 7.600C7.900 11.200 5.500 13 5.500 16.200a6.500 6.500 0 0 0 13 .2c0-3-1.500-4.700-2.500-6.400-.5 1.300-1.200 2-2.200 2.400.9-4.200.6-8-1.300-10.900Z"/>',
  speed: '<path d="M2.500 4.500h5L13 12l-5.500 7.500h-5L8 12zM11.500 4.500h5L22 12l-5.500 7.500h-5L17 12z"/>',
  shield: '<path d="M12 1.800c2.600 2 5.300 3 8.700 3.200.4 8-2.200 13.800-8.700 17.200C5.500 18.800 2.900 13 3.300 5 6.700 4.800 9.400 3.800 12 1.800Z"/>',
  star: '<path d="m12 1 2.100 6.900 5.700-4.300L17 10l7 2-7 2 2.800 6.400-5.700-4.300L12 23l-2.100-6.900-5.700 4.300L7 14l-7-2 7-2-2.800-6.400 5.700 4.300z"/>',
  gear: '<path fill-rule="evenodd" d="m10 1.500-.6 2.900-1.900.8L5 3.600 2.200 6.400l1.600 2.500-.8 1.900-2.900.600v4l2.900.6.8 1.900-1.600 2.500L5 23.200l2.500-1.600 1.900.8.6 2.900h4l.6-2.900 1.900-.8 2.500 1.600 2.800-2.800-1.600-2.500.8-1.900 2.900-.6v-4l-2.900-.6-.8-1.900 1.600-2.500L19 3.600l-2.500 1.600-1.900-.8-.6-2.900zm2 7.900a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z" transform="translate(0 -1.400)"/>',
  crown: '<path d="m2 7 5 4 5-7.500L17 11l5-4-2 12H4z"/>',
  arrow: '<path d="M12 2.500 21.500 13H15.500v8.500h-7V13H2.500z"/>',
  copy: '<path d="M8 2h12v14h-3V5H8zM3 7h12v15H3z"/>',
  link: '<path d="M10.500 6.500 13 4a5 5 0 0 1 7 7l-3 3a5 5 0 0 1-7 0l1.700-1.700a2.600 2.600 0 0 0 3.600 0l3-3a2.600 2.600 0 0 0-3.600-3.600L13 7.400zM13.500 17.500 11 20a5 5 0 0 1-7-7l3-3a5 5 0 0 1 7 0l-1.700 1.700a2.600 2.600 0 0 0-3.600 0l-3 3a2.600 2.600 0 0 0 3.600 3.600l1.700-1.700z"/>',
  close: '<path d="m4.500 2 7.500 7.500L19.500 2 22 4.500 14.500 12l7.500 7.500-2.500 2.500-7.500-7.500L4.500 22 2 19.500 9.500 12 2 4.500z"/>',
  sound: '<path d="M2 8.500h4.500L13 3v18l-6.500-5.500H2z"/><path d="M16 8a5.500 5.500 0 0 1 0 8M18.800 5a9.800 9.800 0 0 1 0 14" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
  muted: '<path d="M2 8.500h4.500L13 3v18l-6.500-5.500H2z"/><path d="m16 9 6 6m0-6-6 6" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/>',
  door: '<path d="M4 2h11v4h-3V5H7v14h5v-1h3v4H4zM15 8l6 4-6 4v-2.700h-5v-2.600h5z"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** A decorative icon. Whatever contains it needs its own text or label. */
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  svg.innerHTML = PATHS[name];
  return svg;
}
