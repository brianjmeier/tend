/** Line notes are collected for explicit review in the ordinary chat composer. */

import { createContext, useContext, useRef, useState, type ReactNode } from "react"

import { cx, Press } from "../../../kit/src/index"

export type DiffNote = {
  readonly file: string
  readonly anchor: string | null
  readonly quote: string
  readonly note: string
}

/** Renderer-local collection only; this port never sends a message. */
export type AnnotationPort = {
  readonly collect: (note: DiffNote) => void
}

export const AnnotationContext = createContext<AnnotationPort | null>(null)

export type DiffLineTone = "added" | "removed" | "hunk" | "context"

export type NumberedDiffLine = {
  readonly text: string
  readonly tone: DiffLineTone
  /** The anchor the note will carry: `42` (new side), `-42` (old side), or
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

/** Complete text appended to the ordinary draft. */
export const annotationText = ({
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
 * notes cannot be collected draws exactly as before.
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
              onCollect={(note) => {
                port.collect({ file, anchor: line.anchor, quote: line.text, note })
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
  onCollect,
  onCancel,
}: {
  readonly onCollect: (note: string) => void
  readonly onCancel: () => void
}) {
  /* Uncontrolled on purpose: the words are read when collected (the field uses onInput); only
     the readiness of the button is state. */
  const noteRef = useRef<HTMLTextAreaElement | null>(null)
  const [hasText, setHasText] = useState(false)
  const [state, setState] = useState<"idle" | "collecting" | "failed">("idle")
  const ready = hasText && state !== "collecting"
  const collecting = useRef(false)
  const collect = () => {
    const note = noteRef.current?.value ?? ""
    if (collecting.current || !ready || note.trim().length === 0) return
    collecting.current = true
    setState("collecting")
    try {
      onCollect(note)
    } catch {
      collecting.current = false
      setState("failed")
    }
  }
  return (
    <form
      className="mx-[6px] mb-2 mt-1 grid gap-[6px] whitespace-normal rounded-tab border border-line bg-surface p-2 font-sans"
      onSubmit={(event) => {
        event.preventDefault()
        collect()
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
            collect()
          }
        }}
      />
      <div className="flex items-center justify-end gap-2">
        {state === "failed" ? (
          <span role="alert" className="mr-auto text-fact text-red">The note could not be added.</span>
        ) : null}
        <Press kind="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Press>
        <Press kind="primary" size="sm" disabled={!ready} onClick={() => collect()}>
          {state === "collecting" ? "Adding…" : "Add note"}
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
