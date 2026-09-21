/**
 * `bun poc/dynamic-station/serve.ts` — the station, drawn by whoever you
 * pick, on http://127.0.0.1:5188. The API answers the same thing as JSON.
 */

import { Undecided, type Attempt, type Decider } from "./decider"
import { ALL_FIXTURES } from "./fixtures"
import { jevDecider } from "./jev-decider"
import { llmDecider } from "./llm-decider"
import { LADDER } from "./models"
import { REASONING_STYLES, type ReasoningStyle } from "./opencode"
import { PAGE } from "./page"
import { rulesDecider } from "./rules-decider"
import { briefOf, fixtureAt, liveRows } from "./station"

const PORT = 5188

const deciderOf = (model: string, reasoning: string): Decider => {
  if (model === "rules" || model === "") return rulesDecider
  if (model === "jev") return jevDecider
  const style = REASONING_STYLES.includes(reasoning as ReasoningStyle) ? (reasoning as ReasoningStyle) : undefined
  return llmDecider(model, { reasoning: style })
}

const sourceOf = async (url: URL) => {
  if (url.searchParams.get("source") === "live") {
    const live = await liveRows()
    return { rows: live.rows, why: live.why || `live · ${live.rows.length} open pull requests` }
  }
  const index = Number(url.searchParams.get("n") ?? "1") - 1
  const fixture = fixtureAt(Number.isFinite(index) ? index : 0)
  return { rows: fixture.rows, why: `fixture · ${fixture.name}` }
}

const totals = (attempts: readonly Attempt[]) => ({
  totalMs: attempts.reduce((sum, attempt) => sum + attempt.latencyMs, 0),
  totalTokens: attempts.reduce((sum, attempt) => sum + attempt.usage.total, 0),
})

const decide = async (url: URL): Promise<Response> => {
  const model = url.searchParams.get("model") ?? "rules"
  const decider = deciderOf(model, url.searchParams.get("reasoning") ?? "")
  const source = await sourceOf(url)
  if (source.rows.length === 0) {
    return Response.json({ render: null, attempts: [], decider: decider.name, rowCount: 0, totalMs: 0, totalTokens: 0, why: source.why, error: source.why })
  }
  const brief = briefOf(source.rows)
  try {
    const decision = await decider.decide(brief, { station: brief.station, rows: source.rows })
    return Response.json({
      render: decision.render,
      attempts: decision.attempts,
      decider: decider.name,
      rowCount: source.rows.length,
      why: source.why,
      ...totals(decision.attempts),
    })
  } catch (error) {
    const attempts = error instanceof Undecided ? error.attempts : []
    return Response.json({
      render: null,
      attempts,
      decider: decider.name,
      rowCount: source.rows.length,
      why: source.why,
      error: error instanceof Error ? error.message : String(error),
      ...totals(attempts),
    })
  }
}

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  idleTimeout: 200,
  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === "/api/decide") return decide(url)
    if (url.pathname === "/") {
      return new Response(PAGE(ALL_FIXTURES.map((fixture) => fixture.name), LADDER, REASONING_STYLES), {
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    }
    return new Response("not here", { status: 404 })
  },
})

console.log(`dynamic station on http://${server.hostname}:${server.port}`)
