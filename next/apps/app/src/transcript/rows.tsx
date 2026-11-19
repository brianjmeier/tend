import { useState, type ReactNode } from "react"

import { GIVE_CALL, isImage, isRecord, receiptIn, TendyId, type GiveReceipt, type Cut, type FileFacts, type Ended, type Hand, type Json, type OpenItem, type RunsOn, type Summary, type ToolInput, type ToolOutcome, type TranscriptRow, type WholePart } from "../../../../packages/protocol/src/index"
import { routeWords } from "../composer/composer"
import { cx, Icon, type IconName } from "../kit/icons"
import { FileChip } from "../kit/file-chip"
import { GivenFileCard } from "../files/downloads"
import { FOCUS_RING } from "../kit/primitives"
import { useDetail } from "./detail-context"
import { Markdown, ProseLinks } from "./markdown"
import { ToolOutput } from "./tool-output-view"
import { FoldedHeading, FoldedTurn, ToolHeading, Trace, type TraceWord } from "./trace"
import { UserTurn, type Caption } from "./turns"
import { DETAIL_BYTES, useWholes, wholeOf } from "./wholes"

export const MAIL_CALL = "messages.mail"

export type NameOf = (hand: Extract<Hand, { kind: "tendy" }>) => string

const gistOf = (body: string): string => body.split("\n").find((line) => line.trim() !== "")?.trim() ?? ""

function Party({ from, nameOf }: { readonly from: Hand; readonly nameOf: NameOf }) {
  if (from.kind === "tendy") return <span className="font-mono text-fact text-ink">{nameOf(from)}</span>
  return <span className="text-ink">{from.kind === "person" ? "you" : "Tend"}</span>
}

const NO_CAPTION: Caption = { kind: "none" }

export type SlotShown = { readonly key: string; readonly name: string; readonly label: string; readonly state: "attached" | "attaching" | "failed" }

export type Carried = { readonly kind: "sent"; readonly files: readonly FileFacts[] } | { readonly kind: "slots"; readonly slots: readonly SlotShown[] }

export const NOTHING_CARRIED: Carried = { kind: "sent", files: [] }

const imagesWord = (count: number): string => `${count} image${count > 1 ? "s" : ""}`

function SentFiles({ files }: { readonly files: readonly FileFacts[] }) {
  const images = files.filter(isImage).length
  const others = files.filter((file) => !isImage(file))
  return (
    <>
      {images > 0 ? (
        <span className="ml-2 whitespace-nowrap font-mono text-fact text-faint" data-image-count="">
          {imagesWord(images)}
        </span>
      ) : null}
      {others.length === 0 ? null : (
        <span className="mt-1 flex flex-wrap justify-end gap-1">
          {others.map((file, index) => (
            <FileChip key={`${index}-${file.name}`} icon="paperclip" tone="plain" label={file.name}>
              {file.name}
            </FileChip>
          ))}
        </span>
      )}
    </>
  )
}

const SLOT_SHOWN: Readonly<Record<SlotShown["state"], { readonly icon: "paperclip" | "clock" | "x"; readonly tone: "plain" | "failed"; readonly said: (slot: SlotShown) => string }>> = {
  attached: { icon: "paperclip", tone: "plain", said: (slot) => slot.label },
  attaching: { icon: "clock", tone: "plain", said: (slot) => `Attaching ${slot.name}` },
  failed: { icon: "x", tone: "failed", said: (slot) => `${slot.name} did not attach` },
}

function Slots({ slots }: { readonly slots: readonly SlotShown[] }) {
  return (
    <span className="mt-1 flex flex-wrap justify-end gap-1" data-slots="">
      {slots.map((slot) => {
        const shown = SLOT_SHOWN[slot.state]
        return (
          <FileChip key={slot.key} icon={shown.icon} tone={shown.tone} label={shown.said(slot)}>
            {slot.state === "attached" ? slot.label : slot.name}
          </FileChip>
        )
      })}
    </span>
  )
}

export function PersonWords({ words, caption, carried, edit }: { readonly words: string; readonly caption: Caption; readonly carried: Carried; readonly edit: (() => void) | null }) {
  return (
    <UserTurn caption={caption} edit={edit}>
      {words === "" ? null : (
        <span className="whitespace-pre-wrap">
          <ProseLinks text={words} />
        </span>
      )}
      {carried.kind === "sent" ? <SentFiles files={carried.files} /> : <Slots slots={carried.slots} />}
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

export type Kept = { readonly kind: "open" } | { readonly kind: "row"; readonly n: number; readonly part: WholePart }

type RestState = { readonly kind: "idle" } | { readonly kind: "reading" } | { readonly kind: "whole"; readonly text: string } | { readonly kind: "oversized" } | { readonly kind: "failed"; readonly why: string }

type Rest = { readonly text: string; readonly line: ReactNode }

const MIB = 1024 * 1024

const LINK = "cursor-pointer border-0 bg-transparent p-0 font-mono text-fact text-faint underline-offset-2 hover:text-ink hover:underline disabled:cursor-default"

function RestPress({ icon, disabled, onPress, children }: { readonly icon: IconName; readonly disabled: boolean; readonly onPress: () => void; readonly children: string }) {
  return (
    <button type="button" className={cx("inline-flex items-center gap-1 rounded-chip", LINK, FOCUS_RING)} disabled={disabled} onClick={onPress}>
      <Icon name={icon} size={11} />
      {children}
    </button>
  )
}

const useRest = (text: string, cut: Cut, kept: Kept): Rest => {
  const wholes = useWholes()
  const detail = useDetail()
  const [state, setState] = useState<RestState>({ kind: "idle" })
  if (cut.kind === "whole") return { text, line: null }
  if (cut.rest.kind === "lost" || kept.kind === "open") {
    const why = cut.rest.kind === "lost" ? `: ${cut.rest.why}` : ""
    return { text, line: <p className="my-1 font-mono text-fact text-faint" data-cut="">{`${countOf(cut)} not shown${why}`}</p> }
  }
  if (state.kind === "whole") return { text: state.text, line: null }
  const bytes = cut.rest.bytes
  const read = (): void => {
    if (bytes > DETAIL_BYTES) return setState({ kind: "oversized" })
    setState({ kind: "reading" })
    void wholeOf(wholes, kept.n, kept.part).then((whole) => setState(whole.kind === "whole" ? { kind: "whole", text: whole.text } : { kind: "failed", why: whole.why }))
  }
  if (state.kind === "oversized")
    return {
      text,
      line: (
        <p className="my-1 font-mono text-fact text-faint" data-cut="">
          {`${Math.round(bytes / MIB)} MB is too much for this row — `}
          <RestPress icon="window" disabled={false} onPress={() => detail({ row: kept.n, part: kept.part, bytes })}>
            open the full content
          </RestPress>
        </p>
      ),
    }
  return {
    text,
    line: (
      <p className="my-1 font-mono text-fact text-faint" data-cut="">
        <RestPress icon="chevron_d" disabled={state.kind === "reading"} onPress={read}>
          {state.kind === "reading" ? "Reading…" : `${countOf(cut)} — show the rest`}
        </RestPress>
        {state.kind === "failed" ? <span className="ml-2 text-red">{state.why}</span> : null}
      </p>
    ),
  }
}

export function Thinking({ words, cut, kept }: { readonly words: string; readonly cut: Cut; readonly kept: Kept }) {
  const [open, setOpen] = useState(false)
  const rest = useRest(words, cut, kept)
  if (words.trim() === "") return null
  const body = (
    <>
      <div className="my-1 whitespace-pre-wrap text-meta leading-[1.5] text-muted">{rest.text.trim()}</div>
      {rest.line}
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

export function ToolTrace({ tool, input, output, state, cut, kept }: { readonly tool: string; readonly input: ToolInput; readonly output: string; readonly state: ToolState; readonly cut: Cut; readonly kept: Kept }) {
  const why = whyOf(state)
  const [choice, setChoice] = useState<boolean | null>(null)
  const rest = useRest(output, cut, kept)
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
          <ToolOutput text={rest.text} tone={why === null ? "plain" : "error"} />
        </>
      ) : null}
      {rest.line}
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

const OPEN: Kept = { kind: "open" }

export function Writing({ open }: { readonly open: OpenItem }) {
  if (open.kind === "message") return open.words.trim() === "" ? null : <Markdown text={open.words} drawnIn="row" />
  if (open.kind === "thinking") return <Thinking words={open.words} cut={{ kind: "whole" }} kept={OPEN} />
  return <ToolTrace tool={open.tool} input={open.input} output={open.output} state={{ kind: "running" }} cut={{ kind: "whole" }} kept={OPEN} />
}

const DIVIDER = "my-1 flex h-6 w-full items-center gap-2 font-mono text-fact text-faint before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line"

export function Divider({ children, kind }: { readonly children: string; readonly kind: string }) {
  return (
    <p className={DIVIDER} data-divider={kind}>
      {children}
    </p>
  )
}

export function DividerPress({ icon, expanded, onPress, children }: { readonly icon: IconName; readonly expanded: boolean | null; readonly onPress: () => void; readonly children: string }) {
  return (
    <button type="button" aria-expanded={expanded ?? undefined} className={cx(DIVIDER, "cursor-pointer rounded-chip border-0 bg-transparent px-0 hover:text-ink", FOCUS_RING)} onClick={onPress} data-divider-press="">
      <Icon name={icon} size={11} />
      {children}
    </button>
  )
}

function Compaction({ n, summary }: { readonly n: number; readonly summary: Summary }) {
  if (summary.kind === "unsaid") return <Divider kind="compacted">compacted context</Divider>
  return <SaidCompaction n={n} words={summary.words} cut={summary.cut} />
}

function SaidCompaction({ n, words, cut }: { readonly n: number; readonly words: string; readonly cut: Cut }) {
  const [open, setOpen] = useState(false)
  const rest = useRest(words, cut, { kind: "row", n, part: "summary" })
  return (
    <div data-compaction="">
      <DividerPress icon={open ? "chevron_d" : "chevron_r"} expanded={open} onPress={() => setOpen((held) => !held)}>
        compacted context
      </DividerPress>
      {open ? (
        <div className="px-4 pb-1 text-meta text-muted" data-summary="">
          <Markdown text={rest.text} drawnIn="row" />
          {rest.line}
        </div>
      ) : null}
    </div>
  )
}

function Switched({ from, to, caveats }: { readonly from: RunsOn; readonly to: RunsOn; readonly caveats: readonly string[] }) {
  return (
    <div className="my-2 text-meta text-muted" data-note="switch">
      <p className="m-0 inline-flex min-w-0 flex-wrap items-center gap-1 [overflow-wrap:anywhere]" data-switch-routes="">
        <span className="shrink-0 text-faint">
          <Icon name="program" size={12} />
        </span>
        <span>{routeWords(from)}</span>
        <span className="px-[2px]" aria-label="to">
          →
        </span>
        <span>{routeWords(to)}</span>
      </p>
      {caveats.map((caveat) => (
        <p key={caveat} className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {caveat}
        </p>
      ))}
    </div>
  )
}

const fieldOf = (input: Json, field: string): string | null => {
  if (!isRecord(input)) return null
  const value = input[field]
  return typeof value === "string" ? value : null
}

export type SentMail = { readonly to: string; readonly body: string }

export const givenOf = (tool: string, outcome: ToolOutcome, output: string): GiveReceipt | null => (tool === GIVE_CALL && outcome.kind === "done" ? receiptIn(output) : null)

export const sentMailOf = (tool: string, input: ToolInput): SentMail | null => {
  if (tool !== MAIL_CALL || input.kind !== "said") return null
  const to = fieldOf(input.input, "to")
  const body = fieldOf(input.input, "body")
  return to === null || body === null ? null : { to, body }
}

function MessageTo({ mail, outcome, nameOf }: { readonly mail: SentMail; readonly outcome: ToolOutcome; readonly nameOf: NameOf }) {
  const [open, setOpen] = useState(false)
  const state: ToolState = { kind: "ended", outcome }
  const why = whyOf(state)
  const word = why === null ? null : wordOf(state)
  const party = <Party from={{ kind: "tendy", tendy: TendyId.spelled(mail.to) }} nameOf={nameOf} />
  const body = (
    <div className="min-w-0 py-1 text-prose leading-[1.5] text-ink [overflow-wrap:anywhere] phone:text-touch" data-folded-body="">
      <Markdown text={mail.body} drawnIn="row" />
      {why === null ? null : <p className="my-1 whitespace-pre-wrap text-meta text-red [overflow-wrap:anywhere]">{why}</p>}
    </div>
  )
  return (
    <div className="my-1 flex min-w-0 items-start gap-1" data-turn="sent">
      <div className="min-w-0 flex-1">
        <Trace kind="message" heading={<FoldedHeading icon="send" verb="Message to" party={party} gist={gistOf(mail.body)} />} word={word} fold={{ open, onToggle: () => setOpen((held) => !held), body }} />
      </div>
    </div>
  )
}

export const WENT_BACK = "Went back to an earlier message"

export function Entry({ n, row, nameOf, edit }: { readonly n: number; readonly row: TranscriptRow; readonly nameOf: NameOf; readonly edit: (() => void) | null }) {
  switch (row.kind) {
    case "person":
      return <PersonWords words={row.words} caption={NO_CAPTION} carried={{ kind: "sent", files: row.files }} edit={edit} />
    case "agent":
      return <Said words={row.words} ended={row.ended} />
    case "thinking":
      return <Thinking words={row.words} cut={row.cut} kept={{ kind: "row", n, part: "words" }} />
    case "tool": {
      const mail = sentMailOf(row.tool, row.input)
      if (mail !== null) return <MessageTo mail={mail} outcome={row.outcome} nameOf={nameOf} />
      const receipt = givenOf(row.tool, row.outcome, row.output)
      if (receipt !== null) return <GivenFileCard receipt={receipt} />
      return <ToolTrace tool={row.tool} input={row.input} output={row.output} state={{ kind: "ended", outcome: row.outcome }} cut={row.cut} kept={{ kind: "row", n, part: "output" }} />
    }
    case "mail":
      return row.from.kind === "person" ? <PersonWords words={row.words} caption={NO_CAPTION} carried={NOTHING_CARRIED} edit={null} /> : <Mail from={row.from} words={row.words} nameOf={nameOf} />
    case "note":
      return (
        <p className="my-2 whitespace-pre-wrap text-meta text-muted [overflow-wrap:anywhere]" data-note="system">
          {row.words}
        </p>
      )
    case "startedOver":
      return <Divider kind="startedOver">started over</Divider>
    case "wentBack":
      return <Divider kind="wentBack">{WENT_BACK}</Divider>
    case "switched":
      return <Switched from={row.from} to={row.to} caveats={row.caveats} />
    case "compacted":
      return <Compaction n={n} summary={row.summary} />
  }
}
