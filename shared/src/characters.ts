/** The characters players can choose from. Each has an ability of its own, see abilities.ts. */
export const CHARACTERS = ['tiger', 'lion', 'alien', 'dragon', 'dog', 'robot', 'rhino', 'cat', 'panda', 'gorilla'] as const;
export type CharacterId = (typeof CHARACTERS)[number];

/** Returns null for anything that is not one of the characters. */
export function parseCharacter(value: unknown): CharacterId | null {
  return CHARACTERS.find((id) => id === value) ?? null;
}
