/**
 * Annotating a diff: a line, a note, one mail.
 *
 * A reviewer's correction is worth most where it lands — on the line — not
 * paraphrased into the composer ("in setup-ledger.ts around 42, the
 * fence…"). Any diff the transcript shows can take a note per line; sending
 * composes ONE ordinary mail body — `file:line`, the quoted line, the note —
 * and speaks it through the mail verb. No new verb, no new wire shape: the
 * daemon stamps the author from the credential as it does for every mail,
 * and the agent reads it with the same `sessions.messages` it already reads.
 *
 * The diff's own numbering is recovered from its `@@ -a,b +c,d @@` headers:
 * added and context lines are anchored on the new side, removed lines on
 * the old side (written `-N`), so the agent can find the line either way. A
 * diff with no hunk headers (pi's old/new pairs) anchors on the file alone
 * and lets the quote do the pointing.
 */

import { createContext, useContext, useRef, useState, type ReactNode } from "react"

import { cx, Press } from "../../../kit/src/index"

/** What the surface needs from wherever the diff is shown: the mail verb,
 *  already bound to the session the diff came from. */
export type AnnotationPort = {
  readonly send: (body: string) => Promise<void>
}

export const AnnotationContext = createContext<AnnotationPort | null>(null)

export type DiffLineTone = "added" | "removed" | "hunk" | "context"

export type NumberedDiffLine = {
  readonly text: string
  readonly tone: DiffLineTone
  /** The anchor the mail will carry: `42` (new side), `-42` (old side), or
   *  null when the line is a hunk header or the diff carries no numbering. */
  readonly anchor: string | null
}

const toneOf = (line: string): DiffLineTone =>
  line.startsWith("+") && !line.startsWith("+++")
    ? "added"
    : line.startsWith("-") && !line.startsWith("---")
      ? "removed"
      : line.startsWith("@@")
        ? "hunk"
        : "context"

/** Walk a unified diff and give every line the number its side would show. */
export const numberDiffLines = (diff: string): NumberedDiffLine[] => {
  let oldLine: number | null = null
  let newLine: number | null = null
  return diff.split("\n").map((text) => {
    const tone = toneOf(text)
    if (tone === "hunk") {
      const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
      oldLine = header === null ? null : Number(header[1])
      newLine = header === null ? null : Number(header[2])
      return { text, tone, anchor: null }
    }
    if (text.startsWith("+++") || text.startsWith("---")) {
      return { text, tone, anchor: null }
    }
    let anchor: string | null = null
    if (tone === "added") {
      anchor = newLine === null ? null : String(newLine)
      if (newLine !== null) newLine += 1
    } else if (tone === "removed") {
      anchor = oldLine === null ? null : `-${oldLine}`
      if (oldLine !== null) oldLine += 1
    } else {
      anchor = newLine === null ? null : String(newLine)
      if (newLine !== null) newLine += 1
      if (oldLine !== null) oldLine += 1
    }
    return { text, tone, anchor }
  })
}

/** The one mail body an annotation becomes. */
export const annotationMail = ({
  file,
  anchor,
  quote,
  note,
}: {
  readonly file: string
  readonly anchor: string | null
  readonly quote: string
  readonly note: string
}): string =>
  [
    anchor === null ? file : `${file}:${anchor}`,
    "",
    `> ${quote}`,
    "",
    note.trim(),
  ].join("\n")

const LINE_TONE: Readonly<Record<DiffLineTone, string>> = {
  added: "bg-accent-wash text-green",
  removed: "bg-red-wash text-red",
  hunk: "text-muted",
  context: "text-muted",
}

/**
 * A diff whose lines take notes. Without a port in scope it is the plain
 * diff — the same markup, nothing clickable — so a transcript shown where
 * mail cannot be sent draws exactly as before.
 */
export function AnnotatableDiff({
  file,
  lines,
}: {
  readonly file: string
  readonly lines: readonly NumberedDiffLine[]
}) {
  const port = useContext(AnnotationContext)
  const [open, setOpen] = useState<number | null>(null)
  return (
    <div className="overflow-x-auto font-mono text-fact leading-[1.5]" data-diff="">
      {lines.map((line, index) => {
        const annotatable = port !== null && line.tone !== "hunk"
        const row = (
          <div
            key={index}
            data-diff-line={line.tone}
            className={cx(
              "whitespace-pre px-[6px]",
              LINE_TONE[line.tone],
              annotatable && "cursor-pointer hover:shadow-[inset_2px_0_0_var(--color-accent)]",
              open === index && "shadow-[inset_2px_0_0_var(--color-accent)]",
            )}
            {...(annotatable
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": `Annotate line ${line.anchor ?? index + 1}`,
                  onClick: () => setOpen(open === index ? null : index),
                  onKeyDown: (event: React.KeyboardEvent) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      setOpen(open === index ? null : index)
                    }
                  },
                }
              : {})}
          >
            {line.text === "" ? " " : line.text}
          </div>
        )
        if (open !== index || port === null) return row
        return (
          <div key={index}>
            {row}
            <AnnotationNote
              onCancel={() => setOpen(null)}
              onSend={async (note) => {
                await port.send(
                  annotationMail({ file, anchor: line.anchor, quote: line.text, note }),
                )
                setOpen(null)
              }}
            />
          </div>
        )
      })}
    </div>
  )
}

function AnnotationNote({
  onSend,
  onCancel,
}: {
  readonly onSend: (note: string) => Promise<void>
  readonly onCancel: () => void
}) {
  /* Uncontrolled on purpose: the words are read at send (React's delegated
     onChange is not what this DOM speaks — see tend-ui's mail field); only
     the readiness of the button is state. */
  const noteRef = useRef<HTMLTextAreaElement | null>(null)
  const [hasText, setHasText] = useState(false)
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle")
  const ready = hasText && state !== "sending"
  const send = async () => {
    const note = noteRef.current?.value ?? ""
    if (!ready || note.trim().length === 0) return
    setState("sending")
    try {
      await onSend(note)
    } catch {
      setState("failed")
    }
  }
  return (
    <form
      className="mx-[6px] mb-2 mt-1 grid gap-[6px] whitespace-normal rounded-tab border border-line bg-surface p-2 font-sans"
      onSubmit={(event) => {
        event.preventDefault()
        void send()
      }}
    >
      <textarea
        className="w-full resize-y border-0 bg-transparent p-0 font-sans text-fact text-ink outline-none placeholder:text-faint"
        aria-label="Annotation"
        autoFocus
        rows={2}
        ref={noteRef}
        defaultValue=""
        placeholder="Note…"
        onInput={(event) => setHasText(event.currentTarget.value.trim().length > 0)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            /* Esc follows focus: the note closes, the run above it stays. */
            event.preventDefault()
            event.stopPropagation()
            onCancel()
          }
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            void send()
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {state === "failed" ? (
          <span className="mr-auto text-fact text-red">the mail did not send</span>
        ) : null}
        <Press kind="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Press>
        <Press kind="primary" size="sm" disabled={!ready} onClick={() => void send()}>
          {state === "sending" ? "Sending…" : "Send"}
        </Press>
      </div>
    </form>
  )
}

/** For the surfaces that only have a diff and a file: number it and draw it. */
export function AnnotatableUnifiedDiff({
  file,
  diff,
}: {
  readonly file: string
  readonly diff: string
}): ReactNode {
  return <AnnotatableDiff file={file} lines={numberDiffLines(diff)} />
}
