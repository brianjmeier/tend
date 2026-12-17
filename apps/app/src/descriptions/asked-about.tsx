import { createContext, useContext, type ReactNode } from "react"

import { askIn, settledIn, useLive, type Live } from "./live"
import { chipLook } from "./parts/badge/chip"

export type Asked = { readonly about: ReadonlyMap<string, readonly string[]>; readonly drawn: ReadonlySet<string> }

export const AskedAbout = createContext<Asked>({ about: new Map(), drawn: new Set() })

export const useDrawnHere = (ask: string): boolean => useContext(AskedAbout).drawn.has(ask)

export const DRAWN_ASK = "data-drawn-ask"

type Standing = { readonly words: string; readonly tone: "waits" | "good" | "plain" }

export const askStandingIn = (live: Live, ask: string): Standing => {
  if (askIn(live, ask) !== null) return { words: "Waits on your answer", tone: "waits" }
  const settled = settledIn(live, ask)
  if (settled === null) return { words: "Question withdrawn", tone: "plain" }
  return settled.closed === "answered" ? { words: "Answered", tone: "good" } : { words: "Question closed", tone: "plain" }
}

export const showAsk = (ask: string): void => {
  const question = document.querySelector(`[${DRAWN_ASK}="${CSS.escape(ask)}"]`)
  question?.scrollIntoView({ block: "center", behavior: "smooth" })
  if (question instanceof HTMLElement) question.focus({ preventScroll: true })
}

function AskMark({ ask }: { readonly ask: string }) {
  const standing = askStandingIn(useLive(), ask)
  return (
    <button type="button" data-asked-about={ask} className={`${chipLook(standing.tone)} cursor-pointer border-0`} onClick={() => showAsk(ask)}>
      {standing.words}
    </button>
  )
}

export function MarkedIfAsked({ statement, children }: { readonly statement: string | null; readonly children: ReactNode }) {
  const asks = useContext(AskedAbout).about.get(statement ?? "") ?? []
  if (asks.length === 0) return children
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap gap-1">
        {asks.map((ask) => (
          <AskMark key={ask} ask={ask} />
        ))}
      </div>
      {children}
    </div>
  )
}
