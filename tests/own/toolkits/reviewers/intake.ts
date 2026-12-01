import { flag, isRecord, list, nullable, text, whole, type Decoder } from "tend"

export type Author = { readonly login: string; readonly bot: boolean }

export type Review = { readonly by: Author; readonly state: string; readonly head: string | null }

export type Comment = { readonly id: string; readonly by: Author; readonly body: string }

export type Facts = {
  readonly number: number
  readonly url: string
  readonly head: string
  readonly state: string
  readonly author: Author
  readonly tend: string | null
  readonly draft: boolean
  readonly labels: readonly string[]
  readonly baseRef: string
  readonly mergeable: string
  readonly decision: string | null
  readonly ci: string | null
  readonly failedChecks: readonly string[]
  readonly requestedReviewers: readonly string[]
  readonly reviews: readonly Review[]
  readonly comments: readonly Comment[]
}

type Fields<T> = { readonly [K in keyof T]-?: Decoder<T[K]> }

export const shape = <T>(fields: Fields<T>): Decoder<T> => ({
  decode: (value, where, refuse) => {
    if (!isRecord(value)) return refuse(`${where} must be an object`)
    return Object.fromEntries(Object.entries(fields).map(([name, decoder]) => [name, (decoder as Decoder<unknown>).decode(value[name], `${where}.${name}`, refuse)])) as T
  },
})

const author = shape<Author>({ login: text, bot: flag })

export const facts = shape<Facts>({
  number: whole,
  url: text,
  head: text,
  state: text,
  author,
  tend: nullable(text),
  draft: flag,
  labels: list(text),
  baseRef: text,
  mergeable: text,
  decision: nullable(text),
  ci: nullable(text),
  failedChecks: list(text),
  requestedReviewers: list(text),
  reviews: list(shape<Review>({ by: author, state: text, head: nullable(text) })),
  comments: list(shape<Comment>({ id: text, by: author, body: text })),
})

export type Intake =
  | { readonly kind: "out" }
  | { readonly kind: "unknown" }
  | { readonly kind: "conflicts"; readonly base: string }
  | { readonly kind: "failing"; readonly checks: readonly string[] }
  | { readonly kind: "review"; readonly round: number; readonly asks: readonly string[] }

export const intakeOf = (_one: Facts, _taken: readonly string[]): Intake => ({ kind: "out" })
