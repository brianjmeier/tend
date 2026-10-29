import { describe, expect, test } from "bun:test"

import { backfillFollowups, backfillWorldOf, type BackfillWorld, type PullOnGitHub } from "./backfill-followups"
import type { ManagedCommandRunner } from "./lib/managed-command"
import type { FollowupFiling, LinearSource } from "./sources/linear"

const SENTENCE = "and asked for this beyond the PR:"
const approval = (login: string, pr: number) => `@${login} approved https://github.com/acme/repo/pull/${pr} at head abc1234, ${SENTENCE}\n\nThe work.`

const world = (filings: FollowupFiling[], pulls: Record<number, PullOnGitHub>, built: Record<number, string> = {}) => {
  const held = new Map(filings.map((filing) => [filing.issue, { ...filing, related: [...filing.related] }]))
  const writes: string[] = []
  const backfill: BackfillWorld = {
    filings: async () => [...held.values()],
    builtTicketOf: (pr) => built[pr.number] ?? null,
    pull: async (pr) => {
      const pull = pulls[pr.number]
      if (pull === undefined) throw new Error(`no #${pr.number}`)
      return pull
    },
    team: "THE",
    retitle: async (issue, title) => { writes.push(`retitle ${issue}`); held.get(issue)!.title = title },
    relate: async (issue, related) => { writes.push(`relate ${issue} ${related}`); held.get(issue)!.related.push(related) },
  }
  return { backfill, writes, held }
}

const filing = (issue: string, description: string, title = "Add X", related: string[] = []): FollowupFiling => ({ issue, title, description, related })

describe("backfilling the approval follow-ups already filed", () => {
  test("a dry run lists a follow-up from any approver, with what it would change, and writes nothing", async () => {
    const { backfill, writes } = world([filing("THE-77", approval("someone-else", 12)), filing("THE-78", `@a, ${approval("b", 13)}`)], { 12: { headRef: "brian/the-1234-retry", title: "Retry" }, 13: { headRef: "fix-it", title: "THE-55 Fix it" } })
    expect(await backfillFollowups(backfill, true)).toEqual([
      { issue: "THE-77", pr: "https://github.com/acme/repo/pull/12", ticket: "THE-1234", titleBefore: "Add X", titleAfter: "[Follow-up from THE-1234] Add X", relationAdded: true, skippedBecause: null },
      { issue: "THE-78", pr: "https://github.com/acme/repo/pull/13", ticket: "THE-55", titleBefore: "Add X", titleAfter: "[Follow-up from THE-55] Add X", relationAdded: true, skippedBecause: null },
    ])
    expect(writes).toEqual([])
  })

  test("a real run prefixes and relates each, the PRs station's filing first; a second run changes nothing", async () => {
    const { backfill, writes, held } = world([filing("THE-77", approval("alanpog", 12))], { 12: { headRef: "brian/the-1234-retry", title: "Retry" } }, { 12: "THE-900" })
    const first = await backfillFollowups(backfill, false)
    expect(first).toEqual([{ issue: "THE-77", pr: "https://github.com/acme/repo/pull/12", ticket: "THE-900", titleBefore: "Add X", titleAfter: "[Follow-up from THE-900] Add X", relationAdded: true, skippedBecause: null }])
    expect(writes).toEqual(["retitle THE-77", "relate THE-77 THE-900"])
    expect(held.get("THE-77")).toMatchObject({ title: "[Follow-up from THE-900] Add X", related: ["THE-900"] })
    const second = await backfillFollowups(backfill, false)
    expect(second).toEqual([{ issue: "THE-77", pr: "https://github.com/acme/repo/pull/12", ticket: "THE-900", titleBefore: "[Follow-up from THE-900] Add X", titleAfter: "[Follow-up from THE-900] Add X", relationAdded: false, skippedBecause: "already prefixed and related" }])
    expect(writes).toHaveLength(2)
  })

  test("one already prefixed is only related, one already related only prefixed, one with both is skipped", async () => {
    const { backfill, writes } = world([
      filing("THE-1", approval("x", 12), "[Follow-up from THE-1234] Add X"),
      filing("THE-2", approval("x", 12), "Add Y", ["the-1234"]),
      filing("THE-3", approval("x", 12), "[Follow-up from THE-1234] Add Z", ["THE-1234"]),
    ], { 12: { headRef: "brian/the-1234-retry", title: "Retry" } })
    const done = await backfillFollowups(backfill, false)
    expect(done.map(({ issue, relationAdded, titleAfter, skippedBecause }) => ({ issue, relationAdded, titleAfter, skippedBecause }))).toEqual([
      { issue: "THE-1", relationAdded: true, titleAfter: "[Follow-up from THE-1234] Add X", skippedBecause: null },
      { issue: "THE-2", relationAdded: false, titleAfter: "[Follow-up from THE-1234] Add Y", skippedBecause: null },
      { issue: "THE-3", relationAdded: false, titleAfter: "[Follow-up from THE-1234] Add Z", skippedBecause: "already prefixed and related" },
    ])
    expect(writes).toEqual(["relate THE-1 THE-1234", "retitle THE-2"])
  })

  test("a description that only mentions the sentence, or names no PR, is not one of them", async () => {
    const { backfill, writes } = world([
      filing("THE-1", `Context: @x approved https://github.com/acme/repo/pull/12, ${SENTENCE}`),
      filing("THE-2", "@x approved https://github.com/acme/repo/pull/12 at head abc1234."),
      filing("THE-3", `@x approved the plan, ${SENTENCE}`),
    ], { 12: { headRef: "brian/the-1234-retry", title: "Retry" } })
    expect(await backfillFollowups(backfill, false)).toEqual([])
    expect(writes).toEqual([])
  })

  test("a PR whose ticket cannot be found, or that GitHub cannot read, is listed with why it was skipped", async () => {
    const { backfill, writes } = world([filing("THE-1", approval("x", 12)), filing("THE-2", approval("x", 14))], { 12: { headRef: "retry", title: "Retry the client" } })
    expect(await backfillFollowups(backfill, false)).toEqual([
      { issue: "THE-1", pr: "https://github.com/acme/repo/pull/12", ticket: null, titleBefore: "Add X", titleAfter: "Add X", relationAdded: false, skippedBecause: "no ticket in the PR's Backlog filing, branch or title" },
      { issue: "THE-2", pr: "https://github.com/acme/repo/pull/14", ticket: null, titleBefore: "Add X", titleAfter: "Add X", relationAdded: false, skippedBecause: "GitHub could not read the PR: no #14" },
    ])
    expect(writes).toEqual([])
  })
})

describe("what the backfill reaches", () => {
  const items = { source: "Linear · THE", publishedAt: 0, items: [{ kind: "ticket" as const, id: "THE-900", key: "THE-900", title: "Built", isDone: false, url: "", repository: "repo", prs: [12] }] }
  const catalog = { repo: { origin: "git@github.com:acme/repo.git", defaultBranch: "main" } }
  const asked: (readonly string[])[] = []
  const runner: ManagedCommandRunner = { run: async (argv) => { asked.push(argv); return { exitCode: 0, stdout: JSON.stringify({ headRef: "brian/the-1234-x", title: "X" }), stderr: "" } } }
  const reach = backfillWorldOf({ linear: {} as LinearSource, runner, items, catalog, team: "THE" })

  test("the PR's builder is found in Backlog's own filing only for the repository the PR is in", () => {
    expect(reach.builtTicketOf({ owner: "acme", repo: "repo", number: 12, url: "" })).toBe("THE-900")
    expect(reach.builtTicketOf({ owner: "other", repo: "repo", number: 12, url: "" })).toBeNull()
  })

  test("GitHub is asked for the PR's branch and title", async () => {
    expect(await reach.pull({ owner: "acme", repo: "repo", number: 12, url: "" })).toEqual({ headRef: "brian/the-1234-x", title: "X" })
    expect(asked).toEqual([["gh", "api", "repos/acme/repo/pulls/12", "--jq", "{headRef: .head.ref, title: .title}"]])
  })
})
