import type { Keep } from "../../../../packages/client/src/pairing"

export const PAIRING_KEY = "tend.phone.pairing"

export const storageKeep = (storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, key: string): Keep => ({
  read: () => {
    try {
      return storage.getItem(key)
    } catch {
      return null
    }
  },
  write: (text) => storage.setItem(key, text),
  clear: () => storage.removeItem(key),
})
