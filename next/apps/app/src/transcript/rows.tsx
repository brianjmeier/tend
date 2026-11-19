import { useState } from "react"

import type { Cut, Ended, Hand, OpenItem, ToolInput, ToolOutcome, TranscriptRow } from "../../../../packages/protocol/src/index"
import { Markdown, ProseLinks } from "./markdown"
import { ToolOutput } from "./tool-output-view"
import { FoldedTurn, ToolHeading, Trace, type TraceWord } from "./trace"
import { UserTurn, type Caption } from "./turns"

export type NameOf = (hand: Extract<Hand, { kind: "tendy" }>) => string

const gistOf = (body: string): string => body.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

function Party({ from, nameOf }: { readonly from: Hand; readonly nameOf: NameOf }) {
  if (from.kind === "tendy") return <span className="font-mono text-fact text-ink">{nameOf(from)}</span>
  return <span className="text-ink">{from.kind === "person" ? "you" : "Tend"}</span>
}

const NO_CAPTION: Caption = { kind: "none" }

export function PersonWords({ words, caption }: { readonly words: string; readonly caption: Caption }) {
  return (
    <UserTurn caption={caption}>
      <span className="whitespace-pre-wrap">
        <ProseLinks text={words} />
      </span>
    </UserTurn>
  )
}

function Mail({ from, words, nameOf }: { readonly from: Hand; readonly words: string; readonly nameOf: NameOf }) {
  const [open, setOpen] = useState(false)
  return (
    <FoldedTurn icon="inbox" verb="Message from" party={<Party from={from} nameOf={nameOf} />} gist={gistOf(words)} open={open} onToggle={() => setOpen((held) => !held)}>
      <Markdown text={words} drawnIn="row" />
    </FoldedTurn>
  )
}

const countOf = (cut: Extract<Cut, { readonly kind: "cut" }>): string =>
  cut.lines > 0 ? `+${cut.lines.toLocaleString()} line${cut.lines === 1 ? "" : "s"}` : `+${Math.max(1, Math.round(cut.bytes / 1024)).toLocaleString()} KB`

function LeftOut({ cut }: { readonly cut: Cut }) {
  if (cut.kind === "whole") return null
  return (
    <p className="my-1 font-mono text-fact text-faint" data-cut="">
      {`${countOf(cut)} not shown`}
    </p>
  )
}

export function Thinking({ words, cut }: { readonly words: string; readonly cut: Cut }) {
  const [open, setOpen] = useState(false)
  if (words.trim() === "") return null
  const body = (
    <>
      <div className="my-1 whitespace-pre-wrap text-meta leading-[1.5] text-muted">{words.trim()}</div>
      <LeftOut cut={cut} />
    </>
  )
  return <Trace kind="thinking" heading={<span className="shrink-0 whitespace-nowrap font-medium">Thinking</span>} word={null} fold={{ open, onToggle: () => setOpen((held) => !held), body }} />
}

export type ToolState = { readonly kind: "running" } | { readonly kind: "ended"; readonly outcome: ToolOutcome }

const whyOf = (state: ToolState): string | null => {
  if (state.kind === "running") return null
  return state.outcome.kind === "failed" || state.outcome.kind === "blocked" ? state.outcome.why : null
}

const wordOf = (state: ToolState): TraceWord => {
  if (state.kind === "running") return { words: "running", tone: "faint" }
  if (state.outcome.kind === "done" || state.outcome.kind === "stopped") return { words: state.outcome.kind, tone: "faint" }
  return { words: state.outcome.kind, tone: "error" }
}

function Label({ children }: { readonly children: string }) {
  return <p className="m-0 mt-1 text-meta text-faint">{children}</p>
}

export function ToolTrace({ tool, input, output, state, cut }: { readonly tool: string; readonly input: ToolInput; readonly output: string; readonly state: ToolState; readonly cut: Cut }) {
  const why = whyOf(state)
  const [choice, setChoice] = useState<boolean | null>(null)
  const open = choice ?? (state.kind === "running" || why !== null)
  const said = output.trim() !== ""
  const owned = why !== null && why.trim() !== output.trim()
  const body = (
    <div data-tool-body="">
      {input.kind === "said" ? (
        <>
          <Label>Arguments</Label>
          <ToolOutput text={JSON.stringify(input.input, null, 2)} tone="plain" />
        </>
      ) : null}
      {said ? (
        <>
          <Label>{state.kind === "running" ? "Progress · preview" : "Result"}</Label>
          <ToolOutput text={output} tone={why === null ? "plain" : "error"} />
        </>
      ) : null}
      <LeftOut cut={cut} />
      {owned ? (
        <p className="my-1 whitespace-pre-wrap text-meta text-red [overflow-wrap:anywhere]" data-why="">
          {why}
        </p>
      ) : null}
    </div>
  )
  const folds = input.kind === "said" || said || owned || cut.kind === "cut"
  return <Trace kind="tool" heading={<ToolHeading name={tool} />} word={wordOf(state)} fold={folds ? { open, onToggle: () => setChoice(!open), body } : null} />
}

function EndedLine({ ended }: { readonly ended: Ended }) {
  if (ended.kind !== "failed") return null
  return <p className="my-1 whitespace-pre-wrap text-meta text-red [overflow-wrap:anywhere]">{ended.why}</p>
}

function Said({ words, ended }: { readonly words: string; readonly ended: Ended }) {
  return (
    <>
      {words.trim() === "" ? null : <Markdown text={words} drawnIn="row" />}
      <EndedLine ended={ended} />
    </>
  )
}

export function Writing({ open }: { readonly open: OpenItem }) {
  if (open.kind === "message") return open.words.trim() === "" ? null : <Markdown text={open.words} drawnIn="row" />
  if (open.kind === "thinking") return <Thinking words={open.words} cut={{ kind: "whole" }} />
  return <ToolTrace tool={open.tool} input={open.input} output={open.output} state={{ kind: "running" }} cut={{ kind: "whole" }} />
}

export function Entry({ row, nameOf }: { readonly row: TranscriptRow; readonly nameOf: NameOf }) {
  switch (row.kind) {
    case "person":
      return <PersonWords words={row.words} caption={NO_CAPTION} />
    case "agent":
      return <Said words={row.words} ended={row.ended} />
    case "thinking":
      return <Thinking words={row.words} cut={row.cut} />
    case "tool":
      return <ToolTrace tool={row.tool} input={row.input} output={row.output} state={{ kind: "ended", outcome: row.outcome }} cut={row.cut} />
    case "mail":
      return row.from.kind === "person" ? <PersonWords words={row.words} caption={NO_CAPTION} /> : <Mail from={row.from} words={row.words} nameOf={nameOf} />
    case "note":
      return (
        <p className="my-2 whitespace-pre-wrap text-meta text-muted [overflow-wrap:anywhere]" data-note="system">
          {row.words}
        </p>
      )
  }
}
