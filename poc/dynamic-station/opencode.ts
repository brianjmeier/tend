/**
 * The OpenCode Go endpoint, spoken plainly: one session id for the life of
 * the process, a descriptive agent, and every knob a model might or might
 * not accept kept in one place so a 400 teaches the table in `models.ts`
 * instead of the caller.
 */

import type { Usage } from "./decider"

const ENDPOINT = "https://opencode.ai/zen/go/v1/chat/completions"
const MODELS_ENDPOINT = "https://opencode.ai/zen/go/v1/models"
const AGENT = "tend-dynamic-station-poc/0.1"
const SESSION = crypto.randomUUID()

export type ReasoningStyle =
  | "as-is"
  | "effort-low"
  | "effort-minimal"
  | "thinking-disabled"
  | "enable-thinking-false"

export const REASONING_STYLES: readonly ReasoningStyle[] = [
  "as-is",
  "effort-low",
  "effort-minimal",
  "thinking-disabled",
  "enable-thinking-false",
]

export type Turn = { readonly role: "system" | "user" | "assistant"; readonly content: string }

export type Reply = {
  readonly text: string
  readonly usage: Usage
  readonly latencyMs: number
  readonly status: number
  readonly error: string
}

const dotenv = async (): Promise<string> => {
  const file = Bun.file(new URL("./.env", import.meta.url).pathname)
  if (!(await file.exists())) return ""
  const line = (await file.text()).split("\n").find((one) => one.startsWith("OPENCODE_GO_KEY="))
  return line ? line.slice("OPENCODE_GO_KEY=".length).trim() : ""
}

let held = ""

export const keyOf = async (): Promise<string> => {
  if (held) return held
  held = process.env.OPENCODE_GO_KEY ?? (await dotenv())
  return held
}

const headers = (key: string) => ({
  authorization: `Bearer ${key}`,
  "content-type": "application/json",
  "x-opencode-session": SESSION,
  "user-agent": AGENT,
})

const reasoningOf = (style: ReasoningStyle): Record<string, unknown> => {
  if (style === "effort-low") return { reasoning_effort: "low" }
  if (style === "effort-minimal") return { reasoning_effort: "minimal" }
  if (style === "thinking-disabled") return { thinking: { type: "disabled" } }
  if (style === "enable-thinking-false") return { enable_thinking: false }
  return {}
}

const usageOf = (raw: any): Usage => {
  const reasoning = raw?.completion_tokens_details?.reasoning_tokens ?? raw?.reasoning_tokens ?? 0
  return {
    prompt: raw?.prompt_tokens ?? 0,
    completion: raw?.completion_tokens ?? 0,
    reasoning,
    total: raw?.total_tokens ?? 0,
  }
}

export type Ask = {
  readonly model: string
  readonly turns: readonly Turn[]
  readonly maxTokens?: number
  readonly reasoning?: ReasoningStyle
  readonly isJsonMode?: boolean
  readonly temperature?: number
}

export const chat = async (ask: Ask): Promise<Reply> => {
  const key = await keyOf()
  if (!key) return { text: "", usage: { prompt: 0, completion: 0, reasoning: 0, total: 0 }, latencyMs: 0, status: 0, error: "no OPENCODE_GO_KEY in the environment or in poc/dynamic-station/.env" }
  const body = {
    model: ask.model,
    messages: ask.turns,
    max_tokens: ask.maxTokens ?? 2600,
    temperature: ask.temperature ?? 0,
    ...(ask.isJsonMode ? { response_format: { type: "json_object" } } : {}),
    ...reasoningOf(ask.reasoning ?? "as-is"),
  }
  const started = Date.now()
  const response = await fetch(ENDPOINT, { method: "POST", headers: headers(key), body: JSON.stringify(body) })
  const text = await response.text()
  const latencyMs = Date.now() - started
  if (!response.ok) {
    return { text: "", usage: usageOf(null), latencyMs, status: response.status, error: text.slice(0, 400) }
  }
  const parsed = JSON.parse(text)
  return {
    text: parsed?.choices?.[0]?.message?.content ?? "",
    usage: usageOf(parsed?.usage),
    latencyMs,
    status: response.status,
    error: "",
  }
}

export const listModels = async (): Promise<readonly string[]> => {
  const key = await keyOf()
  const response = await fetch(MODELS_ENDPOINT, { headers: headers(key) })
  if (!response.ok) return []
  const parsed = (await response.json()) as { data?: { id: string }[] }
  return (parsed.data ?? []).map((one) => one.id)
}
