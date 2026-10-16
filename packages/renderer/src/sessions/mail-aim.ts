import { createContext, useCallback, useContext, useSyncExternalStore } from "react"

export type MailAims = {
  /** Aims a session's transcript at the letter its mailbox holds at
   *  `revision`: the transcript brings it into view, open, when it next draws. */
  readonly aimAt: (sessionId: string, revision: number) => void
  /** The mail revision a session's transcript is aimed at; null for none. */
  readonly aimOf: (sessionId: string) => number | null
  /** Spends the aim once its letter is in view, or once the transcript has
   *  no earlier letters to look through. */
  readonly settle: (sessionId: string, revision: number) => void
  readonly subscribe: (listener: () => void) => () => void
}

export const mailAims = (): MailAims => {
  const aims = new Map<string, number>()
  const listeners = new Set<() => void>()
  const told = (): void => listeners.forEach((listener) => listener())
  return {
    aimAt: (sessionId, revision) => {
      aims.set(sessionId, revision)
      told()
    },
    aimOf: (sessionId) => aims.get(sessionId) ?? null,
    settle: (sessionId, revision) => {
      if (aims.get(sessionId) !== revision) return
      aims.delete(sessionId)
      told()
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

const UNAIMED: MailAims = {
  aimAt: () => {},
  aimOf: () => null,
  settle: () => {},
  subscribe: () => () => {},
}

/** The aims of the Shell a transcript draws in; a transcript outside one is never aimed. */
export const MailAimsContext = createContext<MailAims>(UNAIMED)

export const useMailAims = (): MailAims => useContext(MailAimsContext)

export const useMailAim = (sessionId: string): number | null => {
  const aims = useMailAims()
  return useSyncExternalStore(aims.subscribe, useCallback(() => aims.aimOf(sessionId), [aims, sessionId]))
}

/** The mail revision the transcript drawing this letter is aimed at. */
export const AimedMailContext = createContext<number | null>(null)
