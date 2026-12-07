import { useId, useMemo, useState } from "react"

import { KIT, KIT_DESCRIBER, KIT_VERSION, type Part } from "../../../../packages/kit/src/index"
import { pressFoundIn } from "../../../../packages/tend/src/describe"
import { replyWords } from "../../../../packages/view/src/asks"
import { archivedFixture, FIXTURE_NOW, fixtureBodies, linkDownFixture, standInName } from "../../../../packages/view/src/fake"
import { seqIds } from "../../../../packages/world/src/fake"
import type { Data } from "../../../../packages/view/src/index"
import type { Act } from "../../../../packages/view/src/index"
import { pressesOf, type Answering, type Presses } from "../descriptions/acts"
import { NOTHING_COVERED } from "../descriptions/covered"
import { NO_SETTINGS, Surface, type Ports, type Pressed } from "../descriptions/description"
import { useFolds } from "../descriptions/listing"
import { useWindowPorts, type WindowPorts } from "../descriptions/window"
import { GARDEN_IN_VIEW } from "../descriptions/live"
import { NOTHING_BESIDE, type Seat, type Seats } from "../descriptions/seats"
import { PressButton } from "../descriptions/parts/press/press"
import { AskId, BuildId, LadderName, type Ask, PageId, ProgramName, TendyId, ToolkitId, type DaemonReport, type MoveWaiting, type Subject } from "../../../../packages/protocol/src/index"
import type { PageBook, PageShown } from "../pages/book"
import { PaneSteps, UNKEYED_STEPS } from "../shell/shell"
import { IN_THE_BOX } from "./box"
import type { FoldersOn } from "../kit/folder-picker"
import type { RoutesOffered } from "../descriptions/parts/routefield/routefield"

const SAMPLE_BOX = "relative isolate flex min-h-[120px] max-h-[min(calc(var(--screen-height,100dvh)-160px),880px)] min-w-0 flex-col overflow-auto [&>div]:flex-1 [&>div>div]:flex-1"

const keptApart = (window: WindowPorts, sample: string): WindowPorts => ({ ...window, stashes: (key) => window.stashes(`kit.${sample}.${key}`) })

function Sample({ part, ports }: { readonly part: Part; readonly ports: Ports }) {
  const id = useId()
  const narrowId = useId()
  const wide = useMemo(() => keptApart(ports.window, part.name), [ports.window, part.name])
  const narrow = useMemo(() => keptApart(ports.window, `${part.name} in 360px`), [ports.window, part.name])
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-2 border-t border-line pt-4">
      <h2 id={id} className="m-0 text-pane-title font-semibold text-ink">
        {part.name}
      </h2>
      <p className="m-0 text-ui text-muted">{part.description}</p>
      <div className="flex min-w-0 flex-col gap-3">
        <pre className="m-0 min-w-0 whitespace-pre-wrap break-words rounded-card bg-turn p-3 font-mono text-meta text-ink">{part.sample.text}</pre>
        <div className="flex min-w-0 flex-col gap-4">
          <div role="group" aria-label={`${part.name}, drawn`} className={SAMPLE_BOX}>
            <Surface text={part.sample.text} ports={{ ...ports, window: wide }} />
          </div>
          {part.sample.narrow ? (
            <div className="flex w-full max-w-[360px] flex-col gap-1.5">
              <p id={narrowId} className="m-0 text-meta text-muted">
                The same {part.name} in 360px
              </p>
              <div role="group" aria-labelledby={narrowId} className={SAMPLE_BOX}>
                <Surface text={part.sample.text} ports={{ ...ports, window: narrow }} />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  )
}

const actWords = (act: Act): string => {
  if (act.kind === "open" && act.subject.kind === "tendy") return `open ${act.subject.tendy}`
  if (act.kind === "readEnded") return `read ${act.name}`
  if (act.kind === "answer") return `answer ${act.ask}: ${act.replies.map(replyWords).join("; ")}`
  return act.kind
}

const toldWords = (part: Part, pressed: Pressed): string => {
  const found = pressFoundIn(KIT_DESCRIBER, part.name, { kind: "described", text: part.sample.text, kit: KIT_VERSION }, pressed)
  if (found.kind === "told") return `Its Tendy is told: ${found.words}`
  return found.answer.kind === "refused" ? `Its Tendy is told nothing: ${found.answer.refusal.why}` : "Its Tendy is told nothing."
}

export const KIT_HERE = TendyId.spelled("t-juniper")

const KIT_MOSS = TendyId.spelled("t-moss")
const KIT_LINDEN = TendyId.spelled("t-tidal-wren")
const KIT_WILLOW = TendyId.spelled("t-dusk-otter")
const KIT_STEP = (delta: -1 | 1): Subject | null => (delta < 0 ? { kind: "home" } : null)

const KIT_TALK: Seat = (tendy) => (
  <p className="m-0 text-meta text-muted">
    In the app, what was said with {standInName(tendy)} and the field to say more sit here.
  </p>
)

const pageKey = (tendy: TendyId, page: PageId): string => JSON.stringify([tendy, page])

const KIT_PAGE_BODIES: ReadonlyMap<string, PageShown> = new Map(fixtureBodies().map(({ tendy, page, body }) => [pageKey(tendy, page), { kind: "shown", body, refused: null }]))

const NOT_IN_THE_KIT: PageShown = { kind: "refused", why: "That page is not in the kit page's stand-in gardens." }

const kitPageShown = (tendy: TendyId, page: PageId): PageShown => KIT_PAGE_BODIES.get(pageKey(tendy, page)) ?? NOT_IN_THE_KIT

const KIT_PAGES: PageBook = { shown: kitPageShown, want: () => {}, retry: () => {}, keep: () => {}, subscribe: () => () => {} }

export const KIT_SEATS: Seats = {
  beside: { ...NOTHING_BESIDE, talk: KIT_TALK },
  outlet: () => (
    <div className="rounded-card border border-line bg-card px-4 py-3">
      <p className="m-0 text-meta text-muted">In the app, the gardens in their tabs and panes, and Tend's own pages, sit here.</p>
    </div>
  ),
  toast: () => null,
  theme: () => <PressButton look="plain" glyph="moon" word="Dark" disabled={true} onPress={() => {}} />,
  steps: () => <PaneSteps stepTo={KIT_STEP} labelOf={(tab) => (tab.kind === "home" ? "Home" : "The kit")} onStep={() => {}} printed={UNKEYED_STEPS} />,
}

const KIT_FOLDERS: FoldersOn = {
  kind: "on",
  where: "the kit page",
  browse: async (at) => ({ kind: "read", listing: { at: at ?? "/Users/reed", folders: ["notes", "shop", "work"], known: ["/Users/reed/work/shop"] } }),
}

const KIT_ROUTES: RoutesOffered = {
  picks: { kind: "read", pickable: { entries: [{ name: ProgramName.spelled("pi"), kind: "pi", shown: "Pi", on: true, models: null, accounts: [] }], ladders: [LadderName.spelled("cheap"), LadderName.spelled("strong")], maps: [] } },
  ladders: "each",
  host: { recents: { read: async () => [], note: () => {} } },
  onSettings: () => {},
}

const HOLDING = TendyId.spelled("t-fern")

const yesOrNo = (question: string, yes: string, consequence: string, no: string, stays: string): Ask["questions"][number] => ({
  question,
  options: [
    { label: yes, consequence, lean: false, whole: null },
    { label: no, consequence: stays, lean: false, whole: null },
  ],
  several: false,
  ownWords: "each option",
})

const KIT_PROPOSES: Ask = {
  id: AskId.spelled("ask-kit-proposals"),
  from: KIT_HERE,
  askedBy: "proposal",
  key: "proposals",
  holdsUp: null,
  version: 1,
  changes: [],
  overdue: false,
  argument: { kind: "none" },
  context: "",
  questions: [
    yesOrNo("Delete Clover shelf for good?\nNothing in it is needed again.", "Delete", "Nothing of it stays.", "Keep", "Clover shelf stays in the archive."),
    yesOrNo("Delete Sorrel shelf for good?\nIts branch was merged.", "Delete", "Nothing of it stays.", "Keep", "Sorrel shelf stays in the archive."),
    yesOrNo("Delete Yarrow shelf for good?\nIt was started twice by mistake.", "Delete", "Nothing of it stays.", "Keep", "Yarrow shelf stays in the archive."),
    yesOrNo("Change 1 setting in Shed reviews?\nAutomations: Off → On", "Change 1 setting", "Each is written as the question says.", "Drop", "Nothing is written."),
    yesOrNo("Add “Weekly” to Shed reviews's board?\nUnder “Notes”.", "Add", "“Weekly” stays on the board.", "Drop", "“Weekly” goes from the board."),
  ],
  wait: { kind: "nothing" },
  raisedAt: "2026-11-11T11:30:00Z",
  answerBy: "2026-11-12T11:30:00Z",
  field: { kind: "choice" },
}

const KIT_MOVE: MoveWaiting = {
  id: "move-kit-willow",
  by: { kind: "person" },
  asker: "the person",
  tendy: KIT_WILLOW,
  name: "Willow",
  from: KIT_MOSS,
  to: HOLDING,
  about: "from Moss's garden into Fern's garden",
  why: "the billing work lives in Fern now",
  at: "2026-11-11T11:30:00Z",
  changes: [],
  above: { from: [], to: [] },
  due: "2026-11-12T11:30:00Z",
  waiting: [KIT_MOSS, HOLDING],
}

const holdingMore = (data: Data): Data => ({
  ...data,
  moves: [KIT_MOVE],
  asks: [...data.asks, KIT_PROPOSES],
  tendies: data.tendies.map((tendy) => (tendy.id === HOLDING ? { ...tendy, holds: { toolkits: [{ toolkit: ToolkitId.spelled("follow-ups"), name: "Follow-ups", from: [{ kind: "garden", at: KIT_HERE }] }], listeners: [], looking: { kind: "looks" } } } : tendy)),
})

export const kitData = (): Data => holdingMore(linkDownFixture())

const KIT_REPORT: DaemonReport = {
  build: BuildId.spelled("tend-2026.11.11-b4"),
  startedAt: "2026-11-11T09:15:00.000Z",
  phases: [
    { name: "the folder", ms: 3 },
    { name: "the socket", ms: 9 },
  ],
  groups: [
    { kind: "error", reason: "failed", subject: "carrying mail", words: "carrying mail: the link to devbox is down", count: 2, firstSeen: "2026-11-11T10:40:00.000Z", lastSeen: "2026-11-11T11:20:00.000Z", giveUp: null },
    { kind: "worktree", reason: "unknown", subject: "/work/tendies/t-moss", words: "No Tendy here owns this worktree.", count: 1, firstSeen: "2026-11-11T10:50:00.000Z", lastSeen: "2026-11-11T10:50:00.000Z", giveUp: { owner: KIT_MOSS } },
  ],
}

const kitAnswers = (did: (words: string) => void): Answering => ({
  pressBoard: async ({ press }) => (did(`press "${press.label}"`), { kind: "ran" }),
  readFields: async () => ({ kind: "fields", fields: [] }),
  readAgain: async () => (did("read a source again"), { kind: "read" }),
  tellBoard: async ({ words }) => (did(`tell its Tendy: ${words}`), { kind: "sent", words }),
  setRepository: async ({ garden, value }) => (did(value === null ? `use the default repository for ${garden}` : `set the repository for ${garden} to ${value}`), { kind: "set" }),
  browseFolders: ({ at }) => KIT_FOLDERS.browse(at),
  replyComment: async () => (did("reply to a comment"), { kind: "done" }),
  resolveComment: async ({ resolved }) => (did(resolved ? "resolve a comment" : "reopen a comment"), { kind: "done" }),
  deleteComment: async () => (did("delete a comment"), { kind: "done" }),
  clearComments: async () => (did("clear the resolved comments"), { kind: "done" }),
  sayTo: async ({ words }) => (did(`say to a Tendy: ${words}`), { kind: "sent" }),
  readLinks: async () => ({ kind: "read", links: [] }),
  readReport: async () => ({ kind: "read", report: KIT_REPORT }),
  giveUpWorktree: async ({ owner }) => (did(`give up the worktree of ${owner}`), { kind: "done" }),
  viewBoard: async () => ({ kind: "done" }),
  readArchive: async () => ({ kind: "read", lines: archivedFixture() }),
  restoreTendy: async ({ tendy }) => (did(`restore ${tendy}`), { kind: "done" }),
  forgetTendy: async ({ tendy }) => (did(`delete ${tendy} forever`), { kind: "done" }),
})

const kitPresses = (did: (words: string) => void): Presses => pressesOf((act) => did(actWords(act)), kitAnswers(did), seqIds())

const KIT_GARDENS: ReadonlyMap<string, TendyId> = new Map([
  ["Out", KIT_LINDEN],
  ["Path", KIT_LINDEN],
  ["Bar", KIT_LINDEN],
  ["Decision", KIT_LINDEN],
  ["Need", KIT_LINDEN],
  ["Page", KIT_WILLOW],
  ["Conversation", KIT_WILLOW],
  ["Proposals", TendyId.spelled("t-reed")],
])

export const kitHere = (part: string): TendyId => KIT_GARDENS.get(part) ?? KIT_HERE

export function KitPage() {
  const [pressed, setPressed] = useState<string | null>(null)
  const data = useMemo(kitData, [])
  const presses = kitPresses((words) => setPressed(`The last press did ${JSON.stringify(words)}.`))
  const given = useWindowPorts()
  const window = useMemo(() => ({ ...given, pages: KIT_PAGES }), [given])
  const listing = useFolds(null)
  const kitPortsOf = (part: Part): Ports => ({
    writer: "tend",
    window,
    live: { data, now: FIXTURE_NOW, here: kitHere(part.name), inView: GARDEN_IN_VIEW },
    presses,
    toTendy: (one) => setPressed(toldWords(part, one)),
    seats: KIT_SEATS,
    place: IN_THE_BOX,
    covered: NOTHING_COVERED,
    frame: { kind: "own", screen: "touch" },
    offers: { folders: KIT_FOLDERS, routes: KIT_ROUTES },
    listing,
    renaming: null,
    settings: NO_SETTINGS,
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
            <Sample key={part.name} part={part} ports={kitPortsOf(part)} />
          ))}
        </div>
      </div>
  )
}
