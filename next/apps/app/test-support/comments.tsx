import type { ReactNode } from "react"

import type { Call } from "../../../packages/client/src/index"
import type { Hand, Thread, WaitingCall } from "../../../packages/protocol/src/index"
import type { DrawnPage } from "../../../packages/view/src/index"
import type { Ids } from "../../../packages/world/src/index"
import { useDrafting } from "../src/comments/book"
import { CommentsContext } from "../src/comments/context"
import { WordsContext } from "../src/transcript/markdown"
import { NO_TENDY_REFS } from "../src/transcript/tendy-refs"
import { PagesGiven } from "./pages"

export const VIEWER = { timeZone: "UTC", locale: "en-US" } as const

export type Commented = { readonly call: Call; readonly ids: Ids; readonly threads: readonly Thread[]; readonly waiting: readonly WaitingCall[]; readonly named: readonly DrawnPage[]; readonly now: number; readonly children: ReactNode }

const whoOf = (hand: Hand): string => {
  if (hand.kind === "person") return "you"
  return hand.kind === "tendy" ? hand.tendy.slice("t-".length).replaceAll("-", " ") : hand.kind
}

export function CommentsGiven({ call, ids, threads, waiting, named, now, children }: Commented) {
  const drafting = useDrafting(call, ids, waiting)
  return (
    <WordsContext.Provider value={{ open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" }), notice: () => {}, tendies: NO_TENDY_REFS, machine: null }}>
      <CommentsContext.Provider value={{ drafting, threads, waiting, whoOf, call, now, viewer: VIEWER }}>
        <PagesGiven call={call} named={named}>
          {children}
        </PagesGiven>
      </CommentsContext.Provider>
    </WordsContext.Provider>
  )
}
