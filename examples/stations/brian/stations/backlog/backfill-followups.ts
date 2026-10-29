import { isRecord } from "./lib/decode"
import { followupTitleOf, type Items } from "./lib/item-shapes"
import { runJson, type ManagedCommandRunner } from "./lib/managed-command"
import type { ManagedRepositories } from "./lib/managed-repositories"
import { builtTicketsOf, ticketKeysAmong } from "./lib/projects"
import { FOLLOWUP_ASK, type FollowupFiling, type LinearSource } from "./sources/linear"

export type ApprovedPr = { owner: string; repo: string; number: number; url: string }
export type PullOnGitHub = { headRef: string; title: string }

export type BackfillWorld = {
  filings: () => Promise<readonly FollowupFiling[]>
  builtTicketOf: (pr: ApprovedPr) => string | null
  pull: (pr: ApprovedPr) => Promise<PullOnGitHub>
  team: string
  retitle: (issue: string, title: string) => Promise<void>
  relate: (issue: string, related: string) => Promise<void>
}

export type Backfilled = { issue: string; pr: string; ticket: string | null; titleBefore: string; titleAfter: string; relationAdded: boolean; skippedBecause: string | null }

const APPROVED = /^@[\w.[\]-]+(?:, @[\w.[\]-]+)* approved (https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+))\b/

export const approvedPrOf = (description: string): ApprovedPr | null => {
  const found = APPROVED.exec(description)
  if (found === null || !description.includes(FOLLOWUP_ASK)) return null
  return { url: found[1]!, owner: found[2]!, repo: found[3]!, number: Number(found[4]) }
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

type Found = { ticket: string } | { ticket: null; why: string }

const ticketOf = async (world: BackfillWorld, pr: ApprovedPr): Promise<Found> => {
  const built = world.builtTicketOf(pr)
  if (built !== null) return { ticket: built }
  let pull: PullOnGitHub
  try { pull = await world.pull(pr) }
  catch (error) { return { ticket: null, why: `GitHub could not read the PR: ${messageOf(error)}` } }
  const named = ticketKeysAmong([world.team])(pull.headRef) ?? ticketKeysAmong([world.team])(pull.title)
  return named === null ? { ticket: null, why: "no ticket in the PR's Backlog filing, branch or title" } : { ticket: named }
}

const backfillOne = async (world: BackfillWorld, filing: FollowupFiling, pr: ApprovedPr, dryRun: boolean): Promise<Backfilled> => {
  const found = await ticketOf(world, pr)
  const unchanged = { issue: filing.issue, pr: pr.url, ticket: found.ticket, titleBefore: filing.title, titleAfter: filing.title, relationAdded: false }
  if (found.ticket === null) return { ...unchanged, skippedBecause: found.why }
  const { ticket } = found
  const titleAfter = followupTitleOf(filing.title, ticket)
  const relationAdded = !filing.related.some((related) => related.toUpperCase() === ticket)
  if (titleAfter === filing.title && !relationAdded) return { ...unchanged, skippedBecause: "already prefixed and related" }
  if (!dryRun) {
    try {
      if (titleAfter !== filing.title) await world.retitle(filing.issue, titleAfter)
      if (relationAdded) await world.relate(filing.issue, ticket)
    } catch (error) {
      return { ...unchanged, skippedBecause: `Linear refused: ${messageOf(error)}` }
    }
  }
  return { ...unchanged, titleAfter, relationAdded, skippedBecause: null }
}

/** Each approval follow-up already filed, titled from and related to its PR's ticket; a dry run only lists what it would change. */
export const backfillFollowups = async (world: BackfillWorld, dryRun: boolean): Promise<Backfilled[]> => {
  const done: Backfilled[] = []
  for (const filing of await world.filings()) {
    const pr = approvedPrOf(filing.description)
    if (pr !== null) done.push(await backfillOne(world, filing, pr, dryRun))
  }
  return done
}

const repositoryNamed = (catalog: ManagedRepositories, pr: ApprovedPr): string | null => {
  const full = `${pr.owner}/${pr.repo}`.toLowerCase()
  const found = Object.entries(catalog).find(([, repository]) => repository.origin.toLowerCase().replace(/\.git$/, "").split(/[:/]/).slice(-2).join("/") === full)
  return found === undefined ? null : found[0]
}

export type BackfillReach = { linear: LinearSource; runner: ManagedCommandRunner; items: Items; catalog: ManagedRepositories; team: string }

/** The backfill over Linear, GitHub's read of each PR, and the PR's builder as Backlog published it. */
export const backfillWorldOf = ({ linear, runner, items, catalog, team }: BackfillReach): BackfillWorld => ({
  filings: linear.followupFilings,
  builtTicketOf: (pr) => {
    const repository = repositoryNamed(catalog, pr)
    return repository === null ? null : builtTicketsOf(items, repository)(pr.number)
  },
  pull: async (pr) => {
    const read = await runJson(runner, ["gh", "api", `repos/${pr.owner}/${pr.repo}/pulls/${pr.number}`, "--jq", "{headRef: .head.ref, title: .title}"])
    if (!isRecord(read) || typeof read.headRef !== "string" || typeof read.title !== "string") throw new Error(`GitHub answered #${pr.number} without its branch and title.`)
    return { headRef: read.headRef, title: read.title }
  },
  team,
  retitle: (issue, title) => linear.update(issue, { title }),
  relate: linear.relate,
})
