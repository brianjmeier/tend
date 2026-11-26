import { Renderer } from "@openuidev/react-lang"
import { useId, useMemo, useState, type ReactNode } from "react"

import { drawnProblems, pressedIn, readDescription, type Done, type Problem } from "../../../../packages/kit/src/index"
import { KIT_DRAWN } from "./drawn"

export type { Done, Value } from "../../../../packages/kit/src/index"

const keyOf = (problem: Problem): string => (problem.about === "text" ? `text ${problem.message}` : `${problem.statement} ${problem.message}`)

function Said({ problem }: { readonly problem: Problem }): ReactNode {
  if (problem.about === "text") return <>The description {problem.message}</>
  if (problem.about === "statement")
    return (
      <>
        <code className="font-mono">{problem.statement}</code> {problem.message}
      </>
    )
  return (
    <>
      In <code className="font-mono">{problem.statement}</code>, <b className="font-semibold">{problem.part}</b> {problem.message}
    </>
  )
}

function Problems({ problems }: { readonly problems: readonly Problem[] }) {
  const id = useId()
  const shown = [...new Map(problems.map((problem) => [keyOf(problem), problem])).entries()]
  return (
    <section data-problems="" aria-labelledby={id} className="flex flex-col gap-1.5 rounded-card border border-line bg-red-wash p-3">
      <h3 id={id} className="m-0 text-row-title font-semibold text-red">
        {shown.length === 1 ? "One thing in this description is not drawn as written" : `${shown.length} things in this description are not drawn as written`}
      </h3>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
        {shown.map(([key, problem]) => (
          <li key={key} className="text-meta text-ink">
            <Said problem={problem} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Drawing({ text, onDo, read }: { readonly text: string; readonly onDo: (what: string, done: Done) => void; readonly read: readonly Problem[] }) {
  const [met, setMet] = useState<{ readonly text: string; readonly problems: readonly Problem[] }>({ text, problems: [] })
  const problems = [...read, ...(met.text === text ? met.problems : [])]
  return (
    <>
      <Renderer
        response={text}
        library={KIT_DRAWN}
        isStreaming={false}
        publishObservability={false}
        onAction={(event) => {
          const pressed = pressedIn(event)
          if (pressed !== null) onDo(pressed.what, pressed.done)
        }}
        onError={(errors) => setMet({ text, problems: drawnProblems(errors) })}
      />
      {problems.length > 0 ? <Problems problems={problems} /> : null}
    </>
  )
}

export function Description({ text, onDo }: { readonly text: string; readonly onDo: (what: string, done: Done) => void }) {
  const reading = useMemo(() => readDescription(text), [text])
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {reading.drawn ? <Drawing text={text} onDo={onDo} read={reading.problems} /> : <Problems problems={reading.problems} />}
    </div>
  )
}
