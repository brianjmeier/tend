/**
 * The requests a station holds, printed as they are (SDK-08): who asked,
 * the kind in the sender's own word, how long ago, where it stands, and the
 * input and the answer as the raw JSON they are. Presentational only — the
 * renderer resolves names and ages and reads the list; nothing here decodes
 * a kind or offers a verb on one.
 */

import { cx } from "./cx"

export type RequestListRow = {
  readonly id: string
  /** Who is on the other end, as the renderer names them: "from Backlog",
   *  "to Workers", "from you". */
  readonly party: string
  /** The sender's label, verbatim. */
  readonly kind: string
  /** '14m' · '2h' · '3d', from `ageOf`. */
  readonly age: string
  readonly state: "pending" | "settled" | "refused"
  /** Who answered, as the renderer names them: "you", a session, a
   *  context. Absent while pending, and on Tend's own refusal. */
  readonly answeredBy?: string
  readonly input: unknown
  /** Present once the request is answered. */
  readonly answer?: { readonly result: unknown } | { readonly refusal: string }
}

const STATE_WORD: Readonly<Record<RequestListRow["state"], string>> = {
  pending: "waiting",
  settled: "settled",
  refused: "refused",
}

/** JSON as it came, two-space indented; anything JSON cannot say reads as
 *  its own name rather than vanishing. */
export const prettyJson = (value: unknown): string => {
  const text = JSON.stringify(value, null, 2)
  return text === undefined ? String(value) : text
}

function Json({ label, value }: { readonly label: string; readonly value: unknown }) {
  return (
    <div className="mt-1">
      <div className="text-eyebrow uppercase text-faint">{label}</div>
      <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-row bg-hover px-2 py-1 type-mono-body text-ink">
        {prettyJson(value)}
      </pre>
    </div>
  )
}

export function RequestList({
  rows,
  emptyReason = "No request stands here.",
  className,
}: {
  readonly rows: readonly RequestListRow[]
  /** What the list says when it holds nothing — the caller's reading state
   *  included ("Reading the requests…"). */
  readonly emptyReason?: string
  readonly className?: string
}) {
  return (
    <div data-request-list className={cx("flex min-w-0 flex-col gap-1", className)}>
      {rows.length === 0 ? <p className="m-0 px-[10px] py-2 text-ui text-muted">{emptyReason}</p> : null}
      {rows.map((row) => (
        <section key={row.id} data-request={row.id} data-request-state={row.state} className="min-w-0 rounded-row px-[10px] py-2">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate text-ui text-ink">{row.party}</span>
            <span data-request-kind className="flex-none type-mono-fact text-muted">{row.kind}</span>
            <span className="ml-auto flex-none type-mono-fact text-faint">{row.age}</span>
            <span className="flex-none text-meta text-muted">
              {row.answeredBy === undefined ? STATE_WORD[row.state] : `${STATE_WORD[row.state]} by ${row.answeredBy}`}
            </span>
          </div>
          <Json label="Input" value={row.input} />
          {row.answer === undefined ? null : "refusal" in row.answer ? (
            <p className="m-0 mt-1 text-meta text-muted">
              <span className="text-eyebrow uppercase text-faint">Refusal</span> {row.answer.refusal}
            </p>
          ) : (
            <Json label="Result" value={row.answer.result} />
          )}
        </section>
      ))}
    </div>
  )
}
