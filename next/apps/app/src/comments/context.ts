import { createContext, useContext } from "react"

import type { Call } from "../../../../packages/client/src/index"
import type { Hand, Thread, WaitingCall } from "../../../../packages/protocol/src/index"
import type { ViewerClock } from "../transcript/turn-time"
import type { Drafting } from "./book"

export type Commenting = {
  readonly drafting: Drafting
  readonly threads: readonly Thread[]
  readonly waiting: readonly WaitingCall[]
  readonly whoOf: (hand: Hand) => string
  readonly call: Call
  readonly now: number
  readonly viewer: ViewerClock
}

export const CommentsContext = createContext<Commenting | null>(null)

export const useCommenting = (): Commenting => {
  const commenting = useContext(CommentsContext)
  if (commenting === null) throw new Error("Comments are handed in at the app's root.")
  return commenting
}

export const focusKept = (element: HTMLElement | null | undefined): void => element?.focus({ preventScroll: true })
