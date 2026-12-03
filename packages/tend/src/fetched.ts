import type { Clock } from "../../world/src/index"

export const FETCHED_KEPT_MS = 60_000

export const FETCH_CUT_MS = 30_000

export type Fetched =
  | { readonly kind: "fetched"; readonly at: number }
  | { readonly kind: "not fetched"; readonly why: string; readonly last: number | null }
  | { readonly kind: "refused"; readonly why: string }

export type Fetching = { readonly kind: "fetched" } | { readonly kind: "failed"; readonly why: string }

export type Fetch = (remote: string, signal: AbortSignal) => Promise<Fetching>

export type Fetches = {
  fetched(remote: string): Promise<Fetched>
  noted(remote: string): void
}

export const fetchesOf = (_clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">, _fetch: Fetch): Fetches => ({
  noted: () => {},
  fetched: async () => ({ kind: "not fetched", why: "not built yet", last: null }),
})

export const NO_REPOSITORY_TO_FETCH = "this garden has no repository to fetch: the person chooses one on its board"
