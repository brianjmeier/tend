import { createContext, useContext } from "react"

import type { Hand, PageId, TendyId, Thread, ThreadId, WaitingCall } from "../../../../packages/protocol/src/index"
import type { ViewerClock } from "../transcript/turn-time"
import type { Drafting } from "./book"
import type { CardFacts } from "./naming"

export type Aim = { readonly tendy: TendyId; readonly page: PageId; readonly thread: ThreadId }

export type Commenting = {
  readonly drafting: Drafting
  readonly threads: readonly Thread[]
  readonly waiting: readonly WaitingCall[]
  readonly whoOf: (hand: Hand) => string
  readonly naming: (tendy: TendyId) => CardFacts
  readonly now: number
  readonly viewer: ViewerClock
  readonly aim: Aim | null
  readonly aimAt: (aim: Aim) => void
  readonly spend: (aim: Aim) => void
}

export const CommentsContext = createContext<Commenting | null>(null)

export const useCommenting = (): Commenting => {
  const commenting = useContext(CommentsContext)
  if (commenting === null) throw new Error("Comments are handed in at the app's root.")
  return commenting
}

export const BoxedContext = createContext(false)

export const TitledContext = createContext<ThreadId | null>(null)

export const useFramed = (frame: string): string => (useContext(BoxedContext) ? "py-1" : frame)

export const focusKept = (element: HTMLElement | null | undefined): void => element?.focus({ preventScroll: true })

export type Commented = { readonly key: string; readonly name: string; readonly threads: readonly Thread[]; readonly open: (thread: ThreadId) => void }

export type BoardKept = {
  readonly pins: boolean
  readonly showPins: (show: boolean) => void
  readonly enter: (entry: Commented) => () => void
  readonly unread: (thread: Thread) => boolean
  readonly fresh: (thread: Thread) => number
  readonly saw: (threads: readonly Thread[]) => void
  readonly inPanel: string | null
  readonly hold: (key: string | null) => void
  readonly onBoard: ReadonlySet<string>
  readonly edits: (draft: string) => () => void
}

export type BoardComments = BoardKept & { readonly listed: boolean }

export const BoardCommentsContext = createContext<BoardComments | null>(null)
