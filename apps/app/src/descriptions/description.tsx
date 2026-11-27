import { HeadCorner } from "./corner"
import { Renderer } from "@openuidev/react-lang"
import { useId, useMemo, useState, type ReactNode } from "react"

import { drawnProblems, pressedIn, problemPieces, problemWords, readDescription, type Piece, type Pressed, type Problem } from "../../../../packages/kit/src/index"
import { Icon } from "../kit/icons"
import { KIT_DRAWN } from "./drawn"
import { DrawnFrom } from "./parts/drawing"

export type { Done, Pressed } from "../../../../packages/kit/src/index"

function Laid({ piece }: { readonly piece: Piece }): ReactNode {
  if (piece.kind === "statement") return <code className="font-mono">{piece.text}</code>
  if (piece.kind === "part") return <b className="font-semibold">{piece.text}</b>
  return piece.text
}

function Problems({ problems }: { readonly problems: readonly Problem[] }) {
  const id = useId()
  const shown = [...new Map(problems.map((problem) => [problemWords(problem), problem])).entries()]
  return (
    <section data-problems="" aria-labelledby={id} className="flex flex-col gap-1.5 rounded-card border border-line bg-card p-3">
      <h3 id={id} className="m-0 flex items-center gap-1.5 text-row-title font-semibold text-red">
        <Icon name="x" size={14} />
        {shown.length === 1 ? "One thing in this description is not drawn as written" : `${shown.length} things in this description are not drawn as written`}
      </h3>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
        {shown.map(([key, problem]) => (
          <li key={key} className="text-meta text-ink">
            {problemPieces(problem).map((piece, at) => (
              <Laid key={at} piece={piece} />
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Drawing({ text, onDo, read }: { readonly text: string; readonly onDo: (pressed: Pressed) => void; readonly read: readonly Problem[] }) {
  const [met, setMet] = useState<{ readonly text: string; readonly problems: readonly Problem[] }>({ text, problems: [] })
  const [drawnFrom, setDrawnFrom] = useState({ text, count: 0 })
  if (drawnFrom.text !== text) setDrawnFrom({ text, count: drawnFrom.count + 1 })
  const problems = [...read, ...(met.text === text ? met.problems : [])]
  return (
    <>
      <DrawnFrom.Provider value={drawnFrom.count}>
        <Renderer
          response={text}
          library={KIT_DRAWN}
          isStreaming={false}
          publishObservability={false}
          onAction={(event) => {
            const pressed = pressedIn(event)
            if (pressed !== null) onDo(pressed)
          }}
          onError={(errors) => setMet({ text, problems: drawnProblems(errors) })}
        />
      </DrawnFrom.Provider>
      {problems.length > 0 ? <Problems problems={problems} /> : null}
    </>
  )
}

export function Description({ text, onDo }: { readonly text: string; readonly onDo: (pressed: Pressed) => void }) {
  const reading = useMemo(() => readDescription(text), [text])
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <HeadCorner>{reading.drawn ? <Drawing text={text} onDo={onDo} read={reading.problems} /> : <Problems problems={reading.problems} />}</HeadCorner>
    </div>
  )
}
