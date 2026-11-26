import { useId, useState } from "react"

import { KIT } from "../../../../packages/kit/src/kit"
import type { Part } from "../../../../packages/kit/src/part"
import { Description } from "../descriptions/description"
import { InBox } from "../descriptions/parts/overlay/covering"

function Sample({ part, onDo }: { readonly part: Part; readonly onDo: (what: string) => void }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
      <h2 id={id} className="m-0 text-pane-title font-semibold text-ink">
        {part.name}
      </h2>
      <p className="m-0 text-ui text-muted">{part.description}</p>
      <div className="flex min-w-0 flex-col gap-3">
        <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded-card bg-turn p-3 font-mono text-meta text-ink">{part.sample.text}</pre>
        <InBox value={true}>
          <div className="flex min-w-0 flex-col gap-4">
            <Description text={part.sample.text} onDo={onDo} />
            {part.sample.narrow ? (
              <div className="flex w-full max-w-[360px] flex-col gap-1.5">
                <p className="m-0 text-meta text-muted">The same {part.name} in 360px</p>
                <Description text={part.sample.text} onDo={onDo} />
              </div>
            ) : null}
          </div>
        </InBox>
      </div>
    </section>
  )
}

export function KitPage() {
  const [pressed, setPressed] = useState<string | null>(null)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6">
        <header className="flex flex-col gap-1">
          <h1 className="m-0 text-page-heading font-semibold text-ink">The kit</h1>
          <p role="status" className="m-0 text-meta text-muted">
            {pressed === null ? "Nothing pressed yet." : `The last press did "${pressed}".`}
          </p>
        </header>
        {KIT.map((part) => (
          <Sample key={part.name} part={part} onDo={setPressed} />
        ))}
      </div>
    </div>
  )
}
