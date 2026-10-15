import { createContext, useCallback, useSyncExternalStore } from "react"

const aims = new Map<string, number>()
const listeners = new Set<() => void>()

const told = (): void => listeners.forEach((listener) => listener())

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Aims a session's transcript at the letter its mailbox holds at
 *  `revision`: the transcript brings it into view, open, when it next draws. */
export const aimAtMail = (sessionId: string, revision: number): void => {
  aims.set(sessionId, revision)
  told()
}

/** The mail revision a session's transcript is aimed at; null for none. */
export const mailAimOf = (sessionId: string): number | null => aims.get(sessionId) ?? null

/** Spends the aim once its letter is in view, or once the transcript has
 *  no earlier letters to look through. */
export const settleMailAim = (sessionId: string, revision: number): void => {
  if (aims.get(sessionId) !== revision) return
  aims.delete(sessionId)
  told()
}

export const useMailAim = (sessionId: string): number | null =>
  useSyncExternalStore(subscribe, useCallback(() => mailAimOf(sessionId), [sessionId]))

/** The mail revision the transcript drawing this letter is aimed at. */
export const AimedMailContext = createContext<number | null>(null)
