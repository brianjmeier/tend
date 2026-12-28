import type { Keep } from "../../../../packages/client/src/pairing";
import { thrownWords } from "../../../../packages/world/src/index";

export const PAIRING_KEY = "tend.phone.pairing";

export const storageKeep = (
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  key: string,
): Keep => ({
  read: () => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  },
  write: (text) => {
    try {
      storage.setItem(key, text);
      return { kind: "written" };
    } catch (error) {
      return { kind: "refused", why: thrownWords(error) };
    }
  },
  clear: () => {
    try {
      storage.removeItem(key);
    } catch {
      return;
    }
  },
});

/** The pairing's own keep. A read that fails is thrown on, never taken for a phone with no pairing. */
export const pairingRecord = (
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
): Keep => ({
  ...storageKeep(storage, PAIRING_KEY),
  read: () => storage.getItem(PAIRING_KEY),
});
