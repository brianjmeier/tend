import type { ReactNode, SyntheticEvent } from "react"

import { isRecord, type Called, type InnerCall, type ToolInput, type ToolKind, type Took } from "../../../../packages/protocol/src/index"
import { cx, Icon, type IconName } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"

export type TraceWord = { readonly words: string; readonly tone: "faint" | "error" }

export type Fold = { readonly open: boolean; readonly onToggle: () => void; readonly body: ReactNode }

export function Trace({ kind, heading, word, fold }: { readonly kind: "tool" | "message" | "thinking"; readonly heading: ReactNode; readonly word: TraceWord | null; readonly fold: Fold | null }) {
  const toggle = fold?.onToggle
  return (
    <div data-trace={kind}>
      <div
        role={fold === null ? undefined : "button"}
        aria-expanded={fold === null ? undefined : fold.open}
        tabIndex={fold === null ? undefined : 0}
        className={cx("flex min-h-6 min-w-0 flex-wrap items-center gap-x-2 rounded-chip text-meta text-muted", fold !== null && "cursor-pointer touch:min-h-11", FOCUS_RING)}
        onClick={toggle}
        onKeyDown={(event) => {
          if (toggle === undefined || (event.key !== "Enter" && event.key !== " ")) return
          event.preventDefault()
          toggle()
        }}
      >
        {fold === null ? null : (
          <span className="shrink-0 text-faint">
            <Icon name={fold.open ? "chevron_d" : "chevron_r"} size={11} />
          </span>
        )}
        {heading}
        {word === null ? null : <span className={cx("flex-none font-mono text-fact", word.tone === "error" ? "text-red" : "text-faint")}>{word.words}</span>}
      </div>
      {fold !== null && fold.open ? <div className="ml-[5px] border-l-2 border-line-strong pl-3">{fold.body}</div> : null}
    </div>
  )
}

export type Given = { readonly label: string; readonly text: string; readonly look: "line" | "content" | "code" }

export type ToolBody = { readonly kind: "own"; readonly given: Given | null; readonly result: string } | { readonly kind: "raw" }

type Own = Extract<ToolBody, { kind: "own" }>

type Heading = { readonly icon: IconName; readonly verb: (tool: string) => string; readonly body: (gist: string, input: ToolInput) => Own | null }

const named = (tool: string): string => tool

const SERVED = /^mcp__(.+?)__(.+)$/

const served = (tool: string): string => {
  const [, server, name] = SERVED.exec(tool) ?? []
  if (server === undefined || name === undefined || server === "codemode" || server.startsWith("tend_")) return tool
  return `${server} · ${name}`
}

const raw = (): null => null

const textIn = (input: ToolInput, field: "content" | "code"): string | null => {
  if (input.kind !== "said" || !isRecord(input.input)) return null
  const text = input.input[field]
  return typeof text === "string" ? text : null
}

const WEB_ADDRESS = /^https?:\/\//

const HEADINGS: Readonly<Record<ToolKind, Heading>> = {
  shell: { icon: "terminal", verb: () => "Run", body: (gist) => ({ kind: "own", given: { label: "Command", text: gist, look: "line" }, result: "Output" }) },
  read: { icon: "file", verb: () => "Read", body: (gist) => ({ kind: "own", given: null, result: gist }) },
  write: {
    icon: "pencil",
    verb: () => "Write",
    body: (gist, input) => {
      const content = textIn(input, "content")
      return content === null ? null : { kind: "own", given: { label: gist, text: content, look: "content" }, result: "Result" }
    },
  },
  edit: { icon: "pencil", verb: () => "Edit", body: raw },
  search: { icon: "search", verb: () => "Search", body: (gist) => ({ kind: "own", given: { label: "Pattern", text: gist, look: "line" }, result: "Matches" }) },
  web: { icon: "external", verb: () => "Fetch", body: (gist) => ({ kind: "own", given: { label: WEB_ADDRESS.test(gist) ? "Address" : "Query", text: gist, look: "line" }, result: "Result" }) },
  skill: { icon: "package", verb: () => "Reading skill", body: raw },
  mcp: { icon: "wrench", verb: served, body: raw },
  codemode: { icon: "program", verb: () => "Ran a program", body: raw },
  other: { icon: "wrench", verb: named, body: raw },
}

const RAW: ToolBody = { kind: "raw" }

export const toolBody = (called: Called, input: ToolInput): ToolBody => {
  if (called.kind === "code") {
    const code = textIn(input, "code")
    return code === null ? RAW : { kind: "own", given: { label: "Code", text: code, look: "code" }, result: "Output" }
  }
  if (called.kind !== "program" || called.gist === "") return RAW
  return HEADINGS[called.does].body(called.gist, input) ?? RAW
}

export type ToolHead = { readonly icon: IconName; readonly verb: string; readonly gist: string }

const callWords = (call: InnerCall): string => (call.times === 1 ? call.tool : `${call.tool} ×${call.times}`)

export const innerWords = (calls: readonly InnerCall[]): string => calls.map(callWords).join(", ")

const SECOND = 1000

export const tookWords = (took: Took): string | null => {
  if (took.kind === "running") return null
  return took.ms < SECOND ? `${took.ms} ms` : `${(took.ms / SECOND).toFixed(1).replace(/\.0$/, "")} s`
}

export const toolHead = (tool: string, called: Called): ToolHead => {
  if (called.kind === "code") return { icon: HEADINGS.codemode.icon, verb: called.took.kind === "running" ? "Running a program" : "Ran a program", gist: innerWords(called.calls) }
  if (called.kind !== "program") return { icon: "wrench", verb: tool, gist: "" }
  const heading = HEADINGS[called.does]
  return { icon: heading.icon, verb: heading.verb(tool), gist: called.gist }
}

export function ToolHeading({ tool, called }: { readonly tool: string; readonly called: Called }) {
  const head = toolHead(tool, called)
  return (
    <>
      <span className="shrink-0">
        <Icon name={head.icon} size={12} />
      </span>
      <span className="shrink-0 whitespace-nowrap font-medium">{head.verb}</span>
      {head.gist === "" ? null : (
        <span className="min-w-0 flex-1 basis-0 truncate font-mono text-fact text-faint" title={head.gist} data-tool-gist="">
          {head.gist}
        </span>
      )}
    </>
  )
}

const keepToParty = (event: SyntheticEvent): void => {
  if (event.target instanceof Element && event.target.closest("a, button") !== null) event.stopPropagation()
}

export function FoldedHeading({ icon, verb, party, gist }: { readonly icon: IconName; readonly verb: string; readonly party: ReactNode; readonly gist: string }) {
  return (
    <>
      <span className="shrink-0">
        <Icon name={icon} size={12} />
      </span>
      <span className="shrink-0 whitespace-nowrap font-medium">{verb}</span>
      <span className="flex min-w-0 items-center [overflow-wrap:anywhere] [&>*]:max-w-full" onClick={keepToParty} onKeyDown={keepToParty}>
        {party}
      </span>
      <span className="min-w-0 text-faint [overflow-wrap:anywhere]" data-folded-gist="">
        {gist}
      </span>
    </>
  )
}

export function FoldedTurn({
  icon,
  verb,
  party,
  gist,
  action,
  open,
  onToggle,
  children,
}: {
  readonly icon: IconName
  readonly verb: string
  readonly party: ReactNode
  readonly gist: string
  readonly action: ReactNode
  readonly open: boolean
  readonly onToggle: () => void
  readonly children: ReactNode
}) {
  const body = (
    <div className="min-w-0 py-1 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch" data-folded-body="">
      {children}
    </div>
  )
  return (
    <div className="my-1 flex min-w-0 items-start gap-1" data-turn="said">
      <div className="min-w-0 flex-1">
        <Trace kind="message" heading={<FoldedHeading icon={icon} verb={verb} party={party} gist={gist} />} word={null} fold={{ open, onToggle, body }} />
        {action === null ? null : (
          <div className="flex items-center pl-[22px] text-meta" data-folded-action="">
            {action}
          </div>
        )}
      </div>
    </div>
  )
}
