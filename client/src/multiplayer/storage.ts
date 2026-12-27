export interface SafeStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** Browser storage that never throws, for example in private windows where it is blocked. */
function safe(storage: () => Storage): SafeStorage {
  return {
    get(key: string): string | null {
      try {
        return storage().getItem(`bomberwaks.${key}`);
      } catch {
        return null;
      }
    },
    set(key: string, value: string): void {
      try {
        storage().setItem(`bomberwaks.${key}`, value);
      } catch {
        // Without storage the game still works, it just forgets.
      }
    },
  };
}

/** Kept in this browser: accounts, leaderboard and settings. */
export const deviceStorage = safe(() => localStorage);
/** Kept in this tab, through reloads: who is playing. Two tabs are two different players. */
export const tabStorage = safe(() => sessionStorage);
