import { external, fields, flag, inner, list, nullable, real, struct, text } from "./decode"
import { hand, type Hand } from "./answer"
import { PageId, SessionId, ThreadId } from "./ids"

export type Point = { readonly x: number; readonly y: number }

const point = struct<Point>({ x: real, y: real })

export type Rect = { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

const rect = struct<Rect>({ x: real, y: real, w: real, h: real })

export type Mark =
  | { readonly kind: "arrow"; readonly from: Point; readonly to: Point }
  | { readonly kind: "line"; readonly from: Point; readonly to: Point }
  | { readonly kind: "ring"; readonly rect: Rect }
  | { readonly kind: "path"; readonly points: readonly Point[] }

export const mark = external<Mark>({
  arrow: fields({ from: point, to: point }),
  line: fields({ from: point, to: point }),
  ring: inner("rect", rect),
  path: inner("points", list(point)),
})

export type Reply = { readonly from: Hand; readonly body: string }

export type Thread = {
  readonly id: ThreadId
  readonly session: SessionId
  readonly page: PageId
  readonly element: string
  readonly quote: string
  readonly body: string
  readonly replies: readonly Reply[]
  readonly resolved: boolean
  readonly mark: Mark | null
}

export const thread = struct<Thread>({
  id: ThreadId,
  session: SessionId,
  page: PageId,
  element: text,
  quote: text,
  body: text,
  replies: list(struct<Reply>({ from: hand, body: text })),
  resolved: flag,
  mark: nullable(mark),
})

export type NewComment = { readonly page: PageId; readonly element: string; readonly quote: string; readonly body: string; readonly mark: Mark | null }

const newComment = struct<NewComment>({ page: PageId, element: text, quote: text, body: text, mark: nullable(mark) })

export type Letter = { readonly kind: "comments"; readonly to: SessionId; readonly comments: readonly NewComment[] }

export const letter = external<Letter>({ comments: fields({ to: SessionId, comments: list(newComment) }) })
