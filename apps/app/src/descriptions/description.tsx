import { Renderer, type OpenUIError } from "@openuidev/react-lang"
import { useId, useMemo, useState } from "react"

import { Do, problemsIn, type Problem } from "../../../../packages/kit/src/index"
import { KIT_DRAWN } from "./drawn"

const drawingProblems = (errors: readonly OpenUIError[]): readonly Problem[] =>
  errors.filter((error) => error.source !== "parser").map((error) => ({ part: error.component ?? "The page", message: error.message }))

function Problems({ problems }: { readonly problems: readonly Problem[] }) {
  const id = useId()
  return (
    <section data-problems="" aria-labelledby={id} className="flex flex-col gap-1.5 rounded-card border border-line bg-red-wash p-3">
      <h3 id={id} className="m-0 text-row-title font-semibold text-red">
        {problems.length === 1 ? "One thing in this description is not drawn as written" : `${problems.length} things in this description are not drawn as written`}
      </h3>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-4">
        {problems.map((problem, index) => (
          <li key={index} className="text-meta text-ink">
            <b className="font-semibold">{problem.part}</b> {problem.message}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function Description({ text, onDo }: { readonly text: string; readonly onDo: (what: string) => void }) {
  const read = useMemo(() => problemsIn(text), [text])
  const [drawing, setDrawing] = useState<readonly Problem[]>([])
  const problems = [...read, ...drawing]
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <Renderer
        response={text}
        library={KIT_DRAWN}
        isStreaming={false}
        publishObservability={false}
        onAction={(event) => {
          if (event.type === Do.name) onDo(event.params.what)
        }}
        onError={(errors) => setDrawing(drawingProblems(errors))}
      />
      {problems.length > 0 ? <Problems problems={problems} /> : null}
    </div>
  )
}
