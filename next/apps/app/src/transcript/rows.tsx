import { useState } from "react"

import type { Hand, TranscriptRow } from "../../../../packages/protocol/src/index"
import { Markdown, ProseLinks } from "./markdown"
import { FoldedTurn, ToolHeading, Trace } from "./trace"
import { UserTurn } from "./turns"

export type NameOf = (hand: Extract<Hand, { kind: "tendy" }>) => string

const gistOf = (body: string): string => body.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

function Party({ from, nameOf }: { readonly from: Hand; readonly nameOf: NameOf }) {
  if (from.kind === "tendy") return <span className="font-mono text-fact text-ink">{nameOf(from)}</span>
  if (from.kind === "machine") return <span className="font-mono text-fact text-ink">{from.machine}</span>
  return <span className="text-ink">{from.kind === "person" ? "you" : "Tend"}</span>
}

export function PersonWords({ words, queued }: { readonly words: string; readonly queued: boolean }) {
  return (
    <UserTurn queued={queued}>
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

export function Entry({ row, nameOf }: { readonly row: TranscriptRow; readonly nameOf: NameOf }) {
  switch (row.kind) {
    case "person":
      return <PersonWords words={row.words} queued={false} />
    case "agent":
      return row.words.trim() === "" ? null : <Markdown text={row.words} drawnIn="row" />
    case "tool":
      return (
        <Trace
          kind="tool"
          heading={<ToolHeading name={row.tool} />}
          word={row.outcome === "done" ? { words: "done", tone: "faint" } : { words: row.outcome, tone: "error" }}
          fold={null}
        />
      )
    case "mail":
      return row.from.kind === "person" ? <PersonWords words={row.words} queued={false} /> : <Mail from={row.from} words={row.words} nameOf={nameOf} />
    case "note":
      return (
        <p className="my-2 whitespace-pre-wrap text-meta text-muted [overflow-wrap:anywhere]" data-note="system">
          {row.words}
        </p>
      )
  }
}
