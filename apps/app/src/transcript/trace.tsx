import type { ReactNode, SyntheticEvent } from "react"

import type { Called, ToolKind } from "../../../../packages/protocol/src/index"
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

type Heading = { readonly icon: IconName; readonly verb: (tool: string) => string }

const named = (tool: string): string => tool

const SERVED = /^mcp__(.+?)__(.+)$/

const served = (tool: string): string => {
  const [, server, name] = SERVED.exec(tool) ?? []
  if (server === undefined || name === undefined || server === "codemode" || server.startsWith("tend_")) return tool
  return `${server} · ${name}`
}

const HEADINGS: Readonly<Record<ToolKind, Heading>> = {
  shell: { icon: "terminal", verb: () => "Run" },
  read: { icon: "file", verb: () => "Read" },
  write: { icon: "pencil", verb: () => "Write" },
  edit: { icon: "pencil", verb: () => "Edit" },
  search: { icon: "search", verb: () => "Search" },
  web: { icon: "external", verb: () => "Fetch" },
  skill: { icon: "package", verb: () => "Reading skill" },
  mcp: { icon: "wrench", verb: served },
  codemode: { icon: "program", verb: () => "Run code" },
  other: { icon: "wrench", verb: named },
}

export type ToolHead = { readonly icon: IconName; readonly verb: string; readonly gist: string }

export const toolHead = (tool: string, called: Called): ToolHead => {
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
