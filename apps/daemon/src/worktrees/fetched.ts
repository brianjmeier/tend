import { parseRemote, type Repo } from "../../../../packages/repo/src/index"
import { fetchesOf, type Fetches, type Fetching } from "../../../../packages/tend/src/fetched"
import type { Clock } from "../../../../packages/world/src/index"
import { faultWords } from "./index"

export type FetchedRepo = { readonly repo: Repo; readonly fetches: Fetches }

const failed = (why: string): Fetching => ({ kind: "failed", why })

export const fetchedRepo = (held: Repo, clock: Clock): FetchedRepo => {
  const fetchOnly = async (remote: string, signal: AbortSignal): Promise<Fetching> => {
    const parsed = parseRemote(remote)
    if (typeof parsed !== "string") return failed(`${JSON.stringify(remote)} is not a remote git can be handed`)
    const cloned = await held.clones()
    if (cloned.kind !== "clones") return failed(faultWords(cloned))
    if (!cloned.clones.some((one) => one.remote === parsed)) return failed(`${remote} is not cloned on this machine yet: Tend clones it when a Tendy of this garden first works or reads in it`)
    const ensured = await held.ensure(parsed, signal)
    return ensured.kind === "ensured" ? { kind: "fetched" } : failed(faultWords(ensured))
  }
  const fetches = fetchesOf(clock, fetchOnly)
  const ensure: Repo["ensure"] = async (remote, signal) => {
    const ensured = await held.ensure(remote, signal)
    if (ensured.kind === "ensured") fetches.noted(remote)
    return ensured
  }
  return { fetches, repo: { ...held, ensure } }
}
