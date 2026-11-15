import { Ban, Check, Clock, Info, Mail, SendHorizontal, Wrench } from "lucide-react"
import { useState, type KeyboardEvent, type SyntheticEvent } from "react"

import { isRefused, type Client } from "../../../packages/client/src/index"
import type { Hand, TranscriptRow } from "../../../packages/protocol/src/index"
import type { Data, Tendy } from "../../../packages/view/src/index"
import { FaceOf, RoleChip, wearingOf } from "./tendies"
import { useTranscript, type Every, type Transcript } from "./transcript"

const nameOf = (data: Data, hand: Hand): string => {
  if (hand.kind === "person") return "you"
  if (hand.kind === "tend") return "Tend"
  if (hand.kind === "machine") return hand.machine
  return data.tendies.find((tendy) => tendy.id === hand.tendy)?.name ?? hand.tendy
}

function Row({ row, data, tendy }: { readonly row: TranscriptRow; readonly data: Data; readonly tendy: Tendy }) {
  if (row.kind === "person")
    return (
      <li className="flex flex-col items-end gap-1">
        <span className="text-meta font-medium text-muted">You</span>
        <p className="m-0 max-w-[80%] whitespace-pre-wrap rounded-card bg-turn px-3 py-2 text-prose text-ink">{row.words}</p>
      </li>
    )
  if (row.kind === "agent")
    return (
      <li className="flex flex-col items-start gap-1">
        <span className="text-meta font-medium text-muted">{tendy.name}</span>
        <p className="m-0 max-w-[80%] whitespace-pre-wrap text-prose text-ink">{row.words}</p>
      </li>
    )
  if (row.kind === "note")
    return (
      <li className="flex items-center gap-2 text-meta text-muted">
        <Info aria-hidden="true" size={13} />
        {row.words}
      </li>
    )
  if (row.kind === "tool")
    return (
      <li className="flex h-6 items-center gap-2 font-mono text-fact text-muted">
        <Wrench aria-hidden="true" size={13} />
        <span className="text-ink">{row.tool}</span>
        {row.outcome === "done" ? (
          <span className="flex items-center gap-1 text-green">
            <Check aria-hidden="true" size={13} />
            done
          </span>
        ) : (
          <span className="flex items-center gap-1 text-red">
            <Ban aria-hidden="true" size={13} />
            blocked
          </span>
        )}
      </li>
    )
  return (
    <li className="flex flex-col gap-1 rounded-card bg-accent-wash px-3 py-2">
      <span className="flex items-center gap-[6px] text-meta font-medium text-accent-text">
        <Mail aria-hidden="true" size={13} />
        Mail from {nameOf(data, row.from)}
      </span>
      <p className="m-0 whitespace-pre-wrap text-prose text-ink">{row.words}</p>
    </li>
  )
}

function Rows({ transcript, data, tendy }: { readonly transcript: Transcript; readonly data: Data; readonly tendy: Tendy }) {
  if (transcript.kind === "reading")
    return (
      <p role="status" className="m-0 text-meta text-muted">
        Reading the transcript…
      </p>
    )
  if (transcript.kind === "refused")
    return (
      <p role="alert" className="m-0 rounded-row bg-red-wash px-2 py-[6px] text-meta text-red">
        The transcript could not be read: {transcript.why}
      </p>
    )
  if (transcript.rows.length === 0) return <p className="m-0 text-meta text-muted">Nothing said yet.</p>
  return (
    <ol aria-label={`Transcript with ${tendy.name}`} className="m-0 flex list-none flex-col gap-3 p-0">
      {transcript.rows.map((one) => (
        <Row key={one.n} row={one.row} data={data} tendy={tendy} />
      ))}
    </ol>
  )
}

export type Said = { readonly kind: "sent" } | { readonly kind: "waiting"; readonly waitsFor: string } | { readonly kind: "refused"; readonly why: string }

type Sending = { readonly kind: "ready" } | { readonly kind: "sending" } | Said

export type ComposerProps = {
  readonly tendy: Tendy | null
  readonly say: (words: string) => Promise<Said>
}

export function Composer({ tendy, say }: ComposerProps) {
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState<Sending>({ kind: "ready" })
  const words = draft.trim()
  const blocked = tendy === null || sending.kind === "sending"
  const send = async () => {
    if (blocked || words.length === 0) return
    setSending({ kind: "sending" })
    const said = await say(words)
    if (said.kind !== "refused") setDraft("")
    setSending(said)
  }
  const submitted = (event: SyntheticEvent) => {
    event.preventDefault()
    void send()
  }
  const keyed = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return
    event.preventDefault()
    void send()
  }
  const label = tendy === null ? "Say to a Tendy" : `Say to ${tendy.name}`
  return (
    <form onSubmit={submitted} className="flex flex-none flex-col gap-2 border-t border-line p-3">
      {sending.kind === "refused" ? (
        <p role="alert" className="m-0 rounded-row bg-red-wash px-2 py-[6px] text-meta text-red">
          Not sent: {sending.why}
        </p>
      ) : null}
      {sending.kind === "waiting" ? (
        <p role="status" className="m-0 flex items-center gap-[6px] text-meta text-muted">
          <Clock aria-hidden="true" size={13} />
          Sent. It waits for {sending.waitsFor}.
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-meta font-medium text-muted">{label}</span>
          <textarea
            rows={2}
            value={draft}
            disabled={tendy === null}
            aria-describedby={tendy === null ? "composer-why" : undefined}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={keyed}
            className="resize-none rounded-row border border-input-line bg-card px-2 py-[6px] text-ui text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid disabled:opacity-50"
          />
        </label>
        <button
          type="submit"
          disabled={blocked || words.length === 0}
          className="flex h-8 items-center gap-[6px] rounded-press bg-accent px-3 text-ui font-medium text-accent-foreground hover:opacity-90 disabled:opacity-50"
        >
          <SendHorizontal aria-hidden="true" size={15} strokeWidth={2} />
          Send
        </button>
      </div>
      {tendy === null ? (
        <p id="composer-why" className="m-0 text-meta text-muted">
          Pick a Tendy to talk to it.
        </p>
      ) : null}
    </form>
  )
}

export type TalkProps = {
  readonly client: Client
  readonly data: Data
  readonly tendy: Tendy | null
  readonly every: Every
}

export function Talk({ client, data, tendy, every }: TalkProps) {
  const { transcript, again } = useTranscript(client, tendy === null ? null : tendy.id, data, every)
  const say = async (words: string): Promise<Said> => {
    if (tendy === null) return { kind: "refused", why: "nothing is picked" }
    const answer = await client.call("tendies.say", { tendy: tendy.id, words })
    again()
    if (isRefused(answer)) return { kind: "refused", why: answer.why }
    if (answer.kind === "refused") return { kind: "refused", why: answer.refusal.why }
    if (answer.kind === "queued") return { kind: "waiting", waitsFor: answer.condition.waitsFor }
    return { kind: "sent" }
  }
  return (
    <main className="flex min-w-0 flex-1 flex-col bg-paper">
      {tendy === null ? (
        <div className="flex flex-1 items-center justify-center p-6 text-ui text-muted">No Tendy picked.</div>
      ) : (
        <section aria-labelledby="talk-title" className="flex min-h-0 flex-1 flex-col">
          <header className="flex flex-none items-center gap-3 border-b border-line px-4 py-3">
            <h2 id="talk-title" className="m-0 text-pane-title font-semibold text-ink">
              {tendy.name}
            </h2>
            <RoleChip wearing={wearingOf(data, tendy.role)} />
            <FaceOf tendy={tendy} />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <Rows transcript={transcript} data={data} tendy={tendy} />
          </div>
        </section>
      )}
      <Composer key={tendy === null ? "" : tendy.id} tendy={tendy} say={say} />
    </main>
  )
}
