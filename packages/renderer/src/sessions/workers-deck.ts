/**
 * The workers deck's fold, in local storage. One key for every
 * conversation: folding the deck is a standing preference — 'I don't want
 * six cards between me and the composer' — not a fact about one session,
 * so it holds across sessions and reloads. Open is the default; only a
 * deliberate fold is written. Pure over a storage, as the stash is.
 */

const KEY = "tend.chat.workers.folded"

const webStorage = (): Storage | undefined =>
  typeof window === "undefined" ? undefined : window.localStorage

export const loadWorkersFolded = (storage: Storage | undefined = webStorage()): boolean => {
  try {
    return storage?.getItem(KEY) === "1"
  } catch {
    return false
  }
}

export const saveWorkersFolded = (folded: boolean, storage: Storage | undefined = webStorage()): void => {
  try {
    if (folded) storage?.setItem(KEY, "1")
    else storage?.removeItem(KEY)
  } catch {
    /* a full or absent storage only costs the memory, never the fold */
  }
}
