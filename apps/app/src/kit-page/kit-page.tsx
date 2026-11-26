import { useId, useState } from "react"

import { KIT, type Part } from "../../../../packages/kit/src/index"
import { Description } from "../kit/description"

const lines = (...said: readonly string[]): string => said.join("\n")

const BOARD = lines(
  'root = Board("The way of working", [look, ask, build])',
  'look = Column("Look", [Card([Text("Read the ticket.")])])',
  'ask = Column("Ask", [Card([Text("Which ledger does it move to?"), Badge("Waiting on you", "warn")])])',
  'build = Column("Build", [])',
)

const SAMPLES: Readonly<Record<string, string>> = {
  Stack: 'root = Stack("cards", [Card([Text("First")]), Card([Text("Second")]), Card([Text("Third")])])',
  Section: lines('root = Section("Projects", "cards", [billing, kit])', 'billing = Card([Title("Billing rewrite"), Text("Moving invoices to the new ledger.")])', 'kit = Card([Title("The kit"), Text("Drawing parts from descriptions.")])'),
  Card: 'root = Card([Label("Now"), Title("The kit page"), Text("Every part, drawn from a description."), Badge("Going", "good")])',
  Title: 'root = Title("Gardens")',
  Label: 'root = Label("Resting")',
  Text: 'root = Text("A Tendy works in its garden and says what it needs.")',
  Press: 'root = Stack("row", [Press("Open", "plus", @Do("open")), Press("Settings", "settings", @Do("settings"))])',
  Badge: 'root = Stack("row", [Badge("Plain", "plain"), Badge("Going", "good"), Badge("Waiting on you", "warn")])',
  Board: BOARD,
  Column: 'root = Column("Doing", [Card([Text("Draw the kit page.")])])',
}

function Sample({ part, text, onDo }: { readonly part: Part; readonly text: string; readonly onDo: (what: string) => void }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="@container/sample flex min-w-0 flex-col gap-2 border-t border-line pt-4">
      <h2 id={id} className="text-pane-title font-semibold text-ink">
        {part.name}
      </h2>
      <p className="text-ui text-muted">{part.description}</p>
      <div className="grid min-w-0 items-start gap-3 @min-[760px]/sample:grid-cols-2">
        <pre className="m-0 min-w-0 overflow-x-auto rounded-card bg-paper-deep p-3 font-mono text-meta text-ink">{text}</pre>
        <div className="flex min-w-0 flex-col gap-4">
          <Description text={text} onDo={onDo} />
          {part.name === "Board" ? (
            <div className="flex w-full max-w-[360px] flex-col gap-1.5">
              <p className="text-meta text-muted">The same Board in 360px</p>
              <Description text={text} onDo={onDo} />
            </div>
          ) : null}
        </div>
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
          <h1 className="text-page-heading font-semibold text-ink">The kit</h1>
          <p role="status" className="text-meta text-muted">
            {pressed === null ? "Nothing pressed yet." : `The last press did "${pressed}".`}
          </p>
        </header>
        {KIT.map((part) => (
          <Sample key={part.name} part={part} text={SAMPLES[part.name] ?? ""} onDo={setPressed} />
        ))}
      </div>
    </div>
  )
}
