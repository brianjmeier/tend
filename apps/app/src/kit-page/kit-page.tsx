import { useId, useMemo, useState } from "react"

import { KIT, KIT_DESCRIBER, KIT_VERSION, type Part } from "../../../../packages/kit/src/index"
import { pressFoundIn } from "../../../../packages/tend/src/describe"
import { FIXTURE_NOW, linkDownFixture } from "../../../../packages/view/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import { actsOf, isAsked, type Act, type Acts, type Answering, type Asked } from "../descriptions/acts"
import { NOTHING_COVERED } from "../descriptions/covered"
import { Surface, type Ports, type Pressed } from "../descriptions/description"
import { GARDEN_IN_VIEW, type Live } from "../descriptions/live"
import type { Seats } from "../descriptions/seats"
import { useReach } from "../kit/offered"
import { useTimers } from "../kit/timers"
import { PressButton } from "../descriptions/parts/press/press"
import { LadderName, ProgramName, TendyId, ToolkitId } from "../../../../packages/protocol/src/index"
import { IN_THE_BOX } from "./box"
import type { FoldersOn } from "../kit/folder-picker"
import type { RoutesOffered } from "../descriptions/parts/routefield/routefield"

function Sample({ part, ports }: { readonly part: Part; readonly ports: Ports }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
      <h2 id={id} className="m-0 text-pane-title font-semibold text-ink">
        {part.name}
      </h2>
      <p className="m-0 text-ui text-muted">{part.description}</p>
      <div className="flex min-w-0 flex-col gap-3">
        <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded-card bg-turn p-3 font-mono text-meta text-ink">{part.sample.text}</pre>
        <div className="flex min-w-0 flex-col gap-4">
          <Surface text={part.sample.text} ports={ports} />
          {part.sample.narrow ? (
            <div className="flex w-full max-w-[360px] flex-col gap-1.5">
              <p className="m-0 text-meta text-muted">The same {part.name} in 360px</p>
              <Surface text={part.sample.text} ports={ports} />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}

const askedWords = (asked: Asked): string | null => {
  if (asked.kind === "setRepository") return asked.value === null ? `use the default repository for ${asked.garden}` : `set the repository for ${asked.garden} to ${asked.value}`
  if (asked.kind === "pressBoard") return `press "${asked.press.label}"`
  if (asked.kind === "tellBoard") return `tell its Tendy: ${asked.words}`
  return null
}

const actWords = (act: Act): string | null => {
  if (isAsked(act)) return askedWords(act)
  if (act.kind === "open" && act.subject.kind === "tendy") return `open ${act.subject.tendy}`
  if (act.kind === "answer") return `answer ${act.ask}: ${act.replies.map((reply) => (reply.kind === "picked" ? reply.labels.join(", ") : reply.words)).join("; ")}`
  return act.kind
}

const toldWords = (part: Part, pressed: Pressed): string => {
  const found = pressFoundIn(KIT_DESCRIBER, part.name, { kind: "described", text: part.sample.text, kit: KIT_VERSION }, pressed)
  if (found.kind === "told") return `Its Tendy is told: ${found.words}`
  return found.answer.kind === "refused" ? `Its Tendy is told nothing: ${found.answer.refusal.why}` : "Its Tendy is told nothing."
}

export const KIT_HERE = TendyId.spelled("t-juniper")

export const KIT_SEATS: Seats = {
  talk: (tendy) => (
    <p className="m-0 text-meta text-muted">
      In the app, what was said with <code className="font-mono">{tendy}</code> and the field to say more sit here.
    </p>
  ),
  outlet: () => <p className="m-0 text-meta text-muted">In the app, the gardens in their tabs and panes, and Tend's own pages, sit here.</p>,
  stop: () => <PressButton look="plain" glyph="square" word="Stop" disabled={true} onPress={() => {}} />,
  toast: () => null,
  theme: () => <PressButton look="plain" glyph="moon" word="Dark" disabled={true} onPress={() => {}} />,
}

const KIT_FOLDERS: FoldersOn = {
  kind: "on",
  where: "the kit page",
  browse: async (at) => ({ at: at ?? "/Users/reed", folders: ["notes", "shop", "work"], known: ["/Users/reed/work/shop"] }),
}

const KIT_ROUTES: RoutesOffered = {
  picks: { kind: "read", pickable: { entries: [{ name: ProgramName.spelled("pi"), kind: "pi", on: true, models: null, accounts: [] }], ladders: [LadderName.spelled("cheap"), LadderName.spelled("strong")] } },
  ladders: "each",
  host: { now: FIXTURE_NOW, viewer: { timeZone: "UTC", locale: "en-US" }, recents: { read: async () => [], note: () => {} } },
  onSettings: () => {},
}

const HOLDING = TendyId.spelled("t-fern")

const holdingMore = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) => (tendy.id === HOLDING ? { ...tendy, holds: { toolkits: [{ toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: KIT_HERE }] }], listeners: [], looking: { kind: "looks" } } } : tendy)),
})

const kitData = (): Data => holdingMore(linkDownFixture())

const KIT_ANSWERS: Answering = {
  pressBoard: async () => ({ kind: "ran" }),
  readFields: async () => ({ kind: "fields", fields: [] }),
  tellBoard: async ({ words }) => ({ kind: "sent", words }),
  setRepository: async () => null,
  browseFolders: ({ at }) => KIT_FOLDERS.browse(at),
}

const KIT_ANSWERED = actsOf(() => undefined, KIT_ANSWERS)

const kitActs =
  (said: (act: Act) => void): Acts =>
  (act) => {
    said(act)
    return KIT_ANSWERED(act)
  }

export function KitPage() {
  const [pressed, setPressed] = useState<string | null>(null)
  const data = useMemo(kitData, [])
  const acts = kitActs((act) => {
    const words = actWords(act)
    if (words !== null) setPressed(`The last press did ${JSON.stringify(words)}.`)
  })
  const reach = useReach()
  const timers = useTimers()
  const live: Live = { data, now: FIXTURE_NOW, here: KIT_HERE, inView: GARDEN_IN_VIEW, act: acts }
  const portsOf = (part: Part): Ports => ({
    live,
    told: (one) => setPressed(toldWords(part, one)),
    seats: KIT_SEATS,
    place: IN_THE_BOX,
    covered: NOTHING_COVERED,
    frame: { kind: "own" },
    offers: { folders: KIT_FOLDERS, routes: KIT_ROUTES },
    surfaces: { conversation: () => null },
    arranged: "grid",
    footRoom: 0,
    reach,
    timers,
    renaming: null,
  })
  return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6">
          <header className="flex flex-col gap-1">
            <h1 className="m-0 text-page-heading font-semibold text-ink">The kit</h1>
            <p role="status" className="m-0 text-meta text-muted">
              {pressed ?? "Nothing pressed yet."}
            </p>
          </header>
          {KIT.map((part) => (
            <Sample key={part.name} part={part} ports={portsOf(part)} />
          ))}
        </div>
      </div>
  )
}
