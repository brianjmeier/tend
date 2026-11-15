import { defineRole, type Answer, type Json, type Tend } from "tend"
import { garden, type FakeWorld, type Garden } from "tend/testing"

import github from "./index"
import type { Item } from "./pulls"

export const GRAPHQL = "https://api.github.com/graphql"

export const TEND = "tend-agent"

type Http = FakeWorld["http"]

type Answered = Parameters<Http["respond"]>[2]

const picks = (id: string) => defineRole({ id, tools: ["github.pulls"], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [] })

export const planted = (token: string | null): Garden => {
  const g = garden({ tools: [github], roles: [picks("lander"), picks("reviewer")] })
  if (token !== null) g.choose("github.token", token)
  return g
}

export const httpOf = (tend: Tend): Http => {
  const http = tend.world.http
  if (!("respond" in http)) throw new Error("the test garden's world has no scripted HTTP")
  return http as Http
}

const bytes = (body: string): Uint8Array => new TextEncoder().encode(body)

export const ok = (body: Json): Answered => ({ kind: "response", status: 200, headers: [], body: bytes(JSON.stringify(body)) })

export const status = (code: number, headers: readonly (readonly [string, string])[], body: string): Answered => ({ kind: "response", status: code, headers, body: bytes(body) })

export const answer = (http: Http, answered: Answered): void => http.respond("POST", GRAPHQL, answered)

export const head = (n: number, version: number): string => `${String(n).padStart(20, "0")}${String(version).padStart(20, "0")}`

export const listed = (n: number, version: number): Json => ({
  number: n,
  updatedAt: `2026-01-0${version}T00:00:00Z`,
  headRefOid: head(n, version),
  baseRefOid: head(0, 1),
  mergeable: "MERGEABLE",
  mergeQueueEntry: null,
  autoMergeRequest: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
})

export const listPage = (prs: readonly (readonly [number, number])[]): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 4000, resetAt: "2026-01-05T10:00:00Z" },
      repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: prs.map(([n, version]) => listed(n, version)) } },
    },
  })

export const startOf = (nodes: readonly Json[]): Json => ({ pageInfo: { hasPreviousPage: false, startCursor: null }, nodes })

export const pageBefore = (cursor: string | null, nodes: readonly Json[]): Json => ({ pageInfo: { hasPreviousPage: true, startCursor: cursor }, nodes })

export type Pull = { [field: string]: Json }

export const pull = (n: number, version: number): Pull => ({
  number: n,
  title: `PR ${n}`,
  url: `https://github.com/o/r/pull/${n}`,
  author: { __typename: "User", login: "robin" },
  authorAssociation: "MEMBER",
  isCrossRepository: false,
  headRefOid: head(n, version),
  headRefName: `robin/pr-${n}`,
  baseRefName: "main",
  baseRefOid: head(0, 1),
  isDraft: false,
  mergeable: "MERGEABLE",
  mergeQueueEntry: null,
  autoMergeRequest: null,
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] },
  reviewRequests: { nodes: [] },
  reviews: startOf([{ id: `R${n}`, author: { __typename: "User", login: "ana" }, state: "APPROVED", body: "", commit: { oid: head(n, version) } }]),
  timelineItems: startOf([]),
  comments: { nodes: [{ id: `C${n}`, author: { __typename: "Bot", login: "review-bot" }, body: "walkthrough" }] },
  reviewThreads: { nodes: [{ id: `T${n}`, isResolved: false, comments: { nodes: [{ author: { __typename: "User", login: "ana" } }] } }] },
})

export const detailOf = (shown: Json, viewer: Json): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
      viewer,
      repository: { defaultBranchRef: { name: "main" }, pullRequest: shown },
    },
  })

export const detail = (n: number, version: number): Answered => detailOf(pull(n, version), { login: TEND })

export const older = (field: string, page: Json): Answered =>
  ok({ data: { rateLimit: { cost: 1, remaining: 3998, resetAt: "2026-01-05T10:00:00Z" }, repository: { pullRequest: { [field]: page } } } })

export const QUERY = { owner: "o", repo: "r" }

export const pulls = (tend: Tend): Promise<Answer> => tend.call("github.pulls", QUERY)

export const itemsOf = (answer: Answer): readonly Item[] => {
  if (answer.kind !== "done") throw new Error(`github.pulls did not answer items: ${JSON.stringify(answer)}`)
  return answer.done.items as unknown as readonly Item[]
}

export const heads = (items: readonly Item[]): readonly string[] => items.map((item) => (item.item === "read" ? item.facts.head : `#${item.number} failed`))

export const why = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : `not refused: ${answer.kind}`)

export const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

export const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve()
}

export const drive = async <T>(g: Garden, work: Promise<T>, stepMs: number, most: number): Promise<{ readonly answer: T; readonly waited: number }> => {
  const ended: { answer: T | null; done: boolean } = { answer: null, done: false }
  void work.then((answer) => {
    ended.answer = answer
    ended.done = true
  })
  const step = async (waited: number): Promise<{ readonly answer: T; readonly waited: number }> => {
    await flush()
    if (ended.done) return { answer: ended.answer as T, waited }
    if (waited >= most) throw new Error(`the work had not ended after ${most} ms`)
    g.clock.advance(stepMs)
    return step(waited + stepMs)
  }
  return step(0)
}
