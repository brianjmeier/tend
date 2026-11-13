import type { ReactNode } from "react"

export type BoardNote = {
  readonly key: string
  readonly board: string
  readonly shape: string
  readonly element: string | null
  readonly content: ReactNode
}

export type PlacedNote = { readonly key: string; readonly left: number; readonly top: number; readonly content: ReactNode }

export const NOTE_GAP_PX = 12

export function BoardNotes({ notes, reserve }: { readonly notes: readonly PlacedNote[]; readonly reserve: number }) {
  if (notes.length === 0) return null
  return (
    <div data-board-notes="" className="pointer-events-none absolute inset-y-0 left-0 z-[3] overflow-clip" style={{ right: reserve }}>
      {notes.map((note) => (
        <div
          key={note.key}
          data-board-note={note.key}
          className="pointer-events-auto absolute"
          style={{ left: note.left, top: note.top }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {note.content}
        </div>
      ))}
    </div>
  )
}
