import { createContext, useContext, useId, useRef, useState, type KeyboardEvent } from "react"

import type { FileEdit } from "../../../../packages/protocol/src/index"
import { cx, Icon, type IconName } from "../kit/icons"
import { BOX_FOCUS_RING, FOCUS_RING, pressClass, type PressKind } from "../kit/primitives"

export type NoteOn = { readonly kind: "line"; readonly file: string; readonly anchor: string | null } | { readonly kind: "chat" }

export type Note = { readonly on: NoteOn; readonly quote: string; readonly note: string }

export type Notes = { readonly collect: (note: Note) => boolean }

export const NotesContext = createContext<Notes | null>(null)

export type DiffLineTone = "added" | "removed" | "hunk" | "context"

export type DiffLine = { readonly text: string; readonly tone: DiffLineTone; readonly anchor: string | null }

const isFileHeader = (text: string): boolean => text.startsWith("+++") || text.startsWith("---")

const toneOf = (text: string): DiffLineTone => {
  if (isFileHeader(text)) return "context"
  if (text.startsWith("+")) return "added"
  if (text.startsWith("-")) return "removed"
  if (text.startsWith("@@")) return "hunk"
  return "context"
}

const linesIn = (diff: string): readonly string[] => (diff.endsWith("\n") ? diff.slice(0, -1) : diff).split("\n")

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

export const numberDiffLines = (diff: string): readonly DiffLine[] => {
  let oldLine: number | null = null
  let newLine: number | null = null
  return linesIn(diff).map((text): DiffLine => {
    const tone = toneOf(text)
    if (tone === "hunk") {
      const header = HUNK.exec(text)
      oldLine = header === null ? null : Number(header[1])
      newLine = header === null ? null : Number(header[2])
      return { text, tone, anchor: null }
    }
    if (isFileHeader(text)) return { text, tone, anchor: null }
    if (tone === "added") {
      const anchor = newLine === null ? null : String(newLine)
      if (newLine !== null) newLine += 1
      return { text, tone, anchor }
    }
    if (tone === "removed") {
      const anchor = oldLine === null ? null : `-${oldLine}`
      if (oldLine !== null) oldLine += 1
      return { text, tone, anchor }
    }
    const anchor = newLine === null ? null : String(newLine)
    if (newLine !== null) newLine += 1
    if (oldLine !== null) oldLine += 1
    return { text, tone, anchor }
  })
}

const SIDE_TONE: Readonly<Record<string, DiffLineTone>> = { "+": "added", "-": "removed" }

const sideLines = (diff: string): readonly DiffLine[] => linesIn(diff).map((text) => ({ text, tone: SIDE_TONE[text.slice(0, 1)] ?? "context", anchor: null }))

export const linesOf = (edit: FileEdit): readonly DiffLine[] => (edit.kind === "numbered" ? numberDiffLines(edit.diff) : sideLines(edit.diff))

const headOf = (on: NoteOn): readonly string[] => (on.kind === "chat" ? [] : [on.anchor === null ? on.file : `${on.file}:${on.anchor}`, ""])

export const quoted = (quote: string): string => quote.split("\n").map((line) => `> ${line}`).join("\n")

export const noteText = (note: Note): string => {
  const words = note.note.trim()
  return [...headOf(note.on), quoted(note.quote), ...(words === "" ? [] : ["", words])].join("\n")
}

const LINE_TONE: Readonly<Record<DiffLineTone, string>> = {
  added: "bg-green-wash text-green",
  removed: "bg-red-wash text-red",
  hunk: "text-muted",
  context: "text-muted",
}

const MARKED = "outline outline-1 -outline-offset-1 outline-line-strong"

const MARKS_ON_HOVER = "cursor-pointer hover:outline hover:outline-1 hover:-outline-offset-1 hover:outline-line-strong"

export function Diff({ file, lines }: { readonly file: string; readonly lines: readonly DiffLine[] }) {
  const notes = useContext(NotesContext)
  const [open, setOpen] = useState<number | null>(null)
  const toggle = (index: number): void => setOpen(open === index ? null : index)
  return (
    <div className="overflow-x-auto font-mono text-fact leading-[1.5]" data-diff={file}>
      {lines.map((line, index) => {
        const notable = notes !== null && line.tone !== "hunk"
        const press = notable
          ? {
              role: "button",
              tabIndex: 0,
              "aria-label": `Annotate line ${line.anchor ?? index + 1}`,
              "aria-expanded": open === index,
              onClick: () => toggle(index),
              onKeyDown: (event: KeyboardEvent) => {
                if (event.key !== "Enter" && event.key !== " ") return
                event.preventDefault()
                toggle(index)
              },
            }
          : {}
        return (
          <div key={index}>
            <div data-diff-line={line.tone} className={cx("whitespace-pre px-[6px]", LINE_TONE[line.tone], notable && MARKS_ON_HOVER, open === index && MARKED, notable && FOCUS_RING)} {...press}>
              {line.text === "" ? " " : line.text}
            </div>
            {open === index && notes !== null ? (
              <NoteForm
                empty="refused"
                quote={null}
                onCancel={() => setOpen(null)}
                onCollect={(note) => {
                  const taken = notes.collect({ on: { kind: "line", file, anchor: line.anchor }, quote: line.text, note })
                  if (taken) setOpen(null)
                  return taken
                }}
              />
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function FormPress({ kind, icon, disabled, onPress, children }: { readonly kind: PressKind; readonly icon: IconName; readonly disabled: boolean; readonly onPress: () => void; readonly children: string }) {
  return (
    <button type="button" className={pressClass(kind)} disabled={disabled} onClick={onPress}>
      <Icon name={icon} size={14} />
      {children}
    </button>
  )
}

type Collecting = "idle" | "collecting" | "failed"

export type EmptyNote = "refused" | "quotes"

export function NoteForm({ empty, quote, onCollect, onCancel }: { readonly empty: EmptyNote; readonly quote: string | null; readonly onCollect: (note: string) => boolean; readonly onCancel: () => void }) {
  const about = useId()
  const field = useRef<HTMLTextAreaElement | null>(null)
  const [words, setWords] = useState("")
  const [state, setState] = useState<Collecting>("idle")
  const ready = (empty === "quotes" || words.trim() !== "") && state !== "collecting"
  const collect = (): void => {
    if (!ready) return
    setState("collecting")
    setState(onCollect(words) ? "idle" : "failed")
  }
  return (
    <form
      className={cx("mx-[6px] mb-2 mt-1 grid gap-[6px] whitespace-normal rounded-tab border border-line bg-surface p-2 font-sans", BOX_FOCUS_RING)}
      data-note-form=""
      onSubmit={(event) => {
        event.preventDefault()
        collect()
      }}
    >
      {quote === null ? null : (
        <pre id={about} className="m-0 max-h-32 overflow-y-auto whitespace-pre-wrap font-mono text-fact text-muted [overflow-wrap:anywhere]">
          {quoted(quote)}
        </pre>
      )}
      <textarea
        ref={field}
        className="w-full resize-y border-0 bg-transparent p-0 font-sans text-fact text-ink outline-none placeholder:text-faint"
        aria-label="Annotation"
        aria-describedby={quote === null ? undefined : about}
        autoFocus
        rows={2}
        value={words}
        placeholder="Note…"
        onChange={(event) => setWords(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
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
          <span role="alert" className="mr-auto text-fact text-red">
            The note could not be added.
          </span>
        ) : null}
        <FormPress kind="ghost" icon="x" disabled={false} onPress={onCancel}>
          Cancel
        </FormPress>
        <FormPress kind="primary" icon="plus" disabled={!ready} onPress={collect}>
          {state === "collecting" ? "Adding…" : "Add note"}
        </FormPress>
      </div>
    </form>
  )
}

export function FileEdits({ files }: { readonly files: readonly FileEdit[] }) {
  return (
    <div className="my-1 flex flex-col gap-2" data-edits="">
      {files.map((edit, index) => (
        <div key={`${index}-${edit.path}`} className="overflow-hidden rounded-tab border border-line">
          <p className="m-0 border-b border-line bg-paper-deep px-[6px] py-[2px] font-mono text-fact text-muted [overflow-wrap:anywhere]" data-edit-path="">
            {edit.path}
          </p>
          <Diff file={edit.path} lines={linesOf(edit)} />
        </div>
      ))}
    </div>
  )
}
