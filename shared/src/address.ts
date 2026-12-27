/**
 * Adds a missing https:// to a web address. Dashboards often show an address without
 * it, and that is how it gets copied.
 */
export function withScheme(address: string): string {
  const text = address.trim();
  return /^[\w-]+(\.[\w-]+)+(\/|$)/.test(text) ? `https://${text}` : text;
}
