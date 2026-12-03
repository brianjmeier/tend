import { thrownWords, within, type Clock } from "../../world/src/index"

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

type Tried = { readonly at: number; readonly answer: Fetched }

const CUT = `the fetch did not end within ${FETCH_CUT_MS / 1000} s, so it was stopped`

export const fetchesOf = (clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">, fetch: Fetch): Fetches => {
  const good = new Map<string, number>()
  const tried = new Map<string, Tried>()
  const running = new Map<string, Promise<Fetched>>()

  const noted = (remote: string): void => {
    good.set(remote, clock.now())
  }

  const answerOf = (remote: string, outcome: Fetching): Fetched => {
    if (outcome.kind === "failed") return { kind: "not fetched", why: outcome.why, last: good.get(remote) ?? null }
    const at = clock.now()
    good.set(remote, at)
    return { kind: "fetched", at }
  }

  const run = async (remote: string): Promise<Fetched> => {
    const cut = new AbortController()
    const trying = fetch(remote, cut.signal).catch((error: unknown): Fetching => ({ kind: "failed", why: thrownWords(error) }))
    const outcome = await within(clock, FETCH_CUT_MS, trying, (): Fetching => {
      cut.abort(new Error(CUT))
      return { kind: "failed", why: CUT }
    })
    const answer = answerOf(remote, outcome)
    tried.set(remote, { at: clock.now(), answer })
    return answer
  }

  const kept = (remote: string): Fetched | null => {
    const now = clock.now()
    const last = good.get(remote)
    if (last !== undefined && now - last < FETCHED_KEPT_MS) return { kind: "fetched", at: last }
    const recent = tried.get(remote)
    return recent !== undefined && now - recent.at < FETCHED_KEPT_MS ? recent.answer : null
  }

  return {
    noted,
    fetched: (remote) => {
      const answer = kept(remote)
      if (answer !== null) return Promise.resolve(answer)
      const going = running.get(remote)
      if (going !== undefined) return going
      const started = run(remote).finally(() => running.delete(remote))
      running.set(remote, started)
      return started
    },
  }
}

export const NO_REPOSITORY_TO_FETCH = "this garden has no repository to fetch: the person chooses one on its board"
