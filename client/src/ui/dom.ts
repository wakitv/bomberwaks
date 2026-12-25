type Child = Node | string | null | false | undefined;
type Props<K extends keyof HTMLElementTagNameMap> = Partial<Omit<HTMLElementTagNameMap[K], 'style' | 'children'>> & {
  class?: string;
  attrs?: Record<string, string>;
};

/** Creates an element. Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  const { class: className, attrs, ...rest } = props;
  if (className) element.className = className;
  for (const [name, value] of Object.entries(attrs ?? {})) element.setAttribute(name, value);
  Object.assign(element, rest);
  element.append(...children.filter((child): child is Node | string => child != null && child !== false));
  return element;
}

/** Changes text only when it is different, so nothing is laid out again without need. */
export function setText(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

export function show(element: HTMLElement, visible: boolean): void {
  if (element.hidden === visible) element.hidden = !visible;
}

/**
 * The largest part of the page that a panel leaves free: above it, or on one of
 * its sides. The 3D scene behind the panel is framed to fit in there.
 */
export function freeAreaAround(panel: Element, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const { left, right, top } = panel.getBoundingClientRect();
  const areas = [
    { x: 0, y: 0, width, height: Math.max(80, top) },
    { x: 0, y: 0, width: Math.max(80, left), height },
    { x: right, y: 0, width: Math.max(80, width - right), height },
  ];
  // The scenes are about as wide as they are high, so the shorter side decides.
  const room = (area: { width: number; height: number }): number => Math.min(area.width, area.height);
  return areas.reduce((best, area) => (room(area) > room(best) ? area : best));
}

/** Restarts a CSS animation by adding its class again. */
export function replay(element: Element, className: string): void {
  element.classList.remove(className);
  void (element as HTMLElement).offsetWidth;
  element.classList.add(className);
}

/** Copies text, also on pages where the clipboard API is not available. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = h('textarea', { value: text, class: 'offscreen' });
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  }
}
