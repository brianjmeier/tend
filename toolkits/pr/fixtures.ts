import { defineRole, defineToolkit, done, type Answer, type GatedCall, type Json, type Ruling, type Tend, type Toolkit } from "tend"
import { garden, type Garden } from "tend/testing"

import github from "../github/index"
import { answer, GRAPHQL, ok, status, TEND, type Answered } from "../github/fixtures"
import pr from "./index"

export const REST = "https://api.github.com/repos/o/r"

export const ONE = { owner: "o", repo: "r", number: 1 }

const CALLS = [...Object.keys(pr.tools).map((name) => `pr.${name}`), "github.pulls"]

const role = (id: string) => defineRole({ id, tools: CALLS, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" } })

const allowing = (id: string, rule: (call: GatedCall) => Ruling): Toolkit =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
    settings: [],
    secrets: [],
    tools: { rules: { says: "What it rules on.", input: {}, onlyReads: true, call: async () => done("rules", "reviewer requests") } },
    listens: [],
    publishes: {},
    base: false,
    supervises: { covers: "owner", supervisors: [{ id: "reviewer-requests", when: async (_tend: Tend, call: GatedCall) => (call.gated.kind === "tool" && call.gated.call === "pr.requestReview" ? call : null), then: async (_tend: Tend, call: GatedCall) => rule(call) }], helpers: [] },
    parts: {},
    components: {},
    ended: async () => {},
  })

export const QUOTE = "remember that every kettle change is reviewed by kim"

export const wordsSafety = allowing("words-safety", (call) => ({
  kind: "allow",
  reason: "the person named these reviewers",
  words: call.caller.who.kind === "tendy" ? { kind: "typed", tendy: call.caller.who.tendy, quote: QUOTE } : null,
}))

export const lookalikeSafety = allowing("lookalike-safety", () => ({ kind: "allow", reason: `the person, in words to fixer: “${QUOTE}”`, words: null }))

const plant = (token: string | null, supervising: readonly Toolkit[]): Garden => {
  const g = garden({ toolkits: [github, pr, ...supervising], roles: [role("fixer"), role("reviewer")] })
  if (token !== null) g.choose("github.token", token)
  return g
}

export const planted = (token: string | null): Garden => plant(token, [])

export const supervisedBy = (token: string | null, supervisor: Toolkit): Garden => plant(token, [supervisor])

export const call = (tend: Tend, name: string, input: Json): Promise<Answer> => tend.call(name, input)

export const doneOf = (answered: Answer): { readonly [field: string]: Json } => {
  if (answered.kind !== "done") throw new Error(`the call was not done: ${JSON.stringify(answered)}`)
  return answered.done as { readonly [field: string]: Json }
}

export const missingPull: Answered = ok({
  data: { rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" }, viewer: { login: TEND }, repository: { defaultBranchRef: { name: "main" }, pullRequest: null } },
  errors: [{ type: "NOT_FOUND", path: ["repository", "pullRequest"], locations: [{ line: 4, column: 3 }], message: "Could not resolve to a PullRequest with the number of 1." }],
})

export const missingRepository: Answered = ok({
  data: { rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" }, viewer: { login: TEND }, repository: null },
  errors: [{ type: "NOT_FOUND", path: ["repository"], locations: [{ line: 4, column: 3 }], message: "Could not resolve to a Repository with the name 'o/r'." }],
})

export const graphqlOk = (data: Json): Answered => ok({ data })

export const lostAnswer: Answered = status(502, [], "")

export type Sent = { readonly method: string; readonly url: string; readonly body: Json }

const decoder = new TextDecoder()

const bodyOf = (bytes: Uint8Array): Json => (bytes.length === 0 ? null : (JSON.parse(decoder.decode(bytes)) as Json))

const isRead = (sent: Sent): boolean => sent.url === GRAPHQL && typeof sent.body === "object" && sent.body !== null && !Array.isArray(sent.body) && String((sent.body as { readonly query: Json }).query).trimStart().startsWith("query")

export const allSent = (g: Garden): readonly Sent[] => g.world.http.sent().map((request) => ({ method: request.method, url: request.url, body: bodyOf(request.body) }))

export const writesSent = (g: Garden): readonly Sent[] =>
  allSent(g)
    .filter((sent) => !isRead(sent))
    .map((sent) => (sent.url === GRAPHQL ? { ...sent, body: (sent.body as { readonly variables: Json }).variables } : sent))

export const bodies = (g: Garden): readonly string[] => writesSent(g).map((sent) => String((sent.body as { readonly body: Json }).body))

export const openedHead = (n: number): string => String(n).padStart(40, "d")

export const scriptOpen = (g: Garden, n: number): void => {
  answer(g.world.http, ok({ data: { rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" }, repository: { head: { name: `robin/pr-${n}` }, base: { name: "main" }, pullRequests: { nodes: [] } } } }))
  g.world.http.respond("POST", `${REST}/pulls`, ok({ number: n, html_url: `https://github.com/o/r/pull/${n}`, head: { sha: openedHead(n) } }))
}

export const opening = (n: number): Json => ({ owner: "o", repo: "r", head: `robin/pr-${n}`, base: "main", title: `PR ${n}`, body: "" })
