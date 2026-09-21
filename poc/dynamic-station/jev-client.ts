/**
 * Jev, the answerer the station asks. One POST, typed questions in, typed
 * answers out — Jev writes no text and names no plate. A choice comes back
 * with its probabilities, a score with its rubric legend, a noul as a
 * number from 0 to 1. Every answer is decoded here, so a station only ever
 * sees a question it asked answered in the type it declared.
 */

import { existsSync, readFileSync } from "node:fs"

export type JevNoulQuestion = { readonly type: "noul"; readonly instructions: string }
export type JevChoiceQuestion = {
  readonly type: "choice"
  readonly instructions: string
  readonly criteria: Readonly<Record<string, string>>
}
export type JevScoreQuestion = {
  readonly type: "score"
  readonly instructions: string
  readonly criteria: readonly string[]
}
export type JevQuestion = JevNoulQuestion | JevChoiceQuestion | JevScoreQuestion

export type JevNoulAnswer = { readonly type: "noul"; readonly noul: number }
export type JevChoiceAnswer = {
  readonly type: "choice"
  readonly choice: string
  readonly confidence?: number
  readonly probabilities?: Readonly<Record<string, number>>
}
export type JevScoreAnswer = {
  readonly type: "score"
  readonly score: number
  readonly confidence?: number
  readonly legend?: Readonly<Record<string, string>>
  readonly probabilities?: Readonly<Record<string, number>>
}
export type JevAnswer = JevNoulAnswer | JevChoiceAnswer | JevScoreAnswer

export type JevUsage = { readonly input_tokens: number; readonly output_tokens: number }

export type JevAnswers = {
  readonly model: string
  readonly answers: Readonly<Record<string, JevAnswer>>
  readonly usage: JevUsage
}

export type JevInput = {
  readonly key: string
  readonly state: unknown
  readonly questions: Record<string, JevQuestion>
  readonly fetch?: typeof fetch
}

const ENDPOINT = "https://api.typesafe.ai/v1/systemone"
const REFUSAL_BODY_CHARS = 200
const RETRYABLE = [429, 529]
const RETRY_DELAY_MS = 800

const clip = (value: string, bound: number): string => (value.length <= bound ? value : value.slice(0, bound - 1) + "…")

const dotenv = (): string | undefined => {
  const file = new URL("./.env", import.meta.url).pathname
  if (!existsSync(file)) return undefined
  const line = readFileSync(file, "utf8")
    .split("\n")
    .find((one) => one.startsWith("TYPESAFE_API_KEY="))
  if (line === undefined) return undefined
  const value = line.slice("TYPESAFE_API_KEY=".length).trim()
  return value.length === 0 ? undefined : value
}

export const jevKey = (): string | undefined => {
  const fromEnv = process.env.TYPESAFE_API_KEY
  if (fromEnv !== undefined && fromEnv.trim().length > 0) return fromEnv.trim()
  return dotenv()
}

const refused = (status: number, body: string): Error =>
  new Error(`Jev refused (${status}): ${clip(body, REFUSAL_BODY_CHARS)}`)

const isRetryable = (status: number): boolean => RETRYABLE.includes(status)

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

type Sent = { readonly text: string; readonly status: number }

const send = async (doFetch: typeof fetch, key: string, state: unknown, questions: Record<string, JevQuestion>): Promise<Sent> => {
  const response = await doFetch(ENDPOINT, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "jev-latest", state, questions }),
  })
  return { text: await response.text(), status: response.status }
}

const decodeNoul = (id: string, answer: Record<string, unknown>): JevNoulAnswer => {
  if (typeof answer.noul !== "number") throw new Error(`Jev answered "${id}" without a noul`)
  return { type: "noul", noul: answer.noul }
}

const decodeChoice = (id: string, answer: Record<string, unknown>): JevChoiceAnswer => {
  if (typeof answer.choice !== "string") throw new Error(`Jev answered "${id}" without a choice`)
  if (typeof answer.confidence !== "number" || answer.probabilities === undefined || typeof answer.probabilities !== "object") {
    return { type: "choice", choice: answer.choice }
  }
  return {
    type: "choice",
    choice: answer.choice,
    confidence: answer.confidence,
    probabilities: answer.probabilities as Readonly<Record<string, number>>,
  }
}

const decodeScore = (id: string, answer: Record<string, unknown>): JevScoreAnswer => {
  if (typeof answer.score !== "number") throw new Error(`Jev answered "${id}" without a score`)
  return {
    type: "score",
    score: answer.score,
    ...(typeof answer.confidence === "number" ? { confidence: answer.confidence } : {}),
    ...(answer.legend === undefined || typeof answer.legend !== "object" ? {} : { legend: answer.legend as Readonly<Record<string, string>> }),
    ...(answer.probabilities === undefined || typeof answer.probabilities !== "object" ? {} : { probabilities: answer.probabilities as Readonly<Record<string, number>> }),
  }
}

const decodeAnswer = (id: string, question: JevQuestion, value: unknown): JevAnswer => {
  const answer = value as Record<string, unknown> | null | undefined
  if (answer === null || answer === undefined || typeof answer !== "object") {
    throw new Error(`Jev answered nothing for "${id}"`)
  }
  if (answer.type !== question.type) {
    throw new Error(`Jev answered "${id}" as ${String(answer.type)} where ${question.type} was asked`)
  }
  if (question.type === "noul") return decodeNoul(id, answer)
  if (question.type === "choice") return decodeChoice(id, answer)
  return decodeScore(id, answer)
}

const usageOf = (value: unknown): JevUsage => {
  const usage = value as { input_tokens?: unknown; output_tokens?: unknown } | null | undefined
  if (usage === null || usage === undefined || typeof usage !== "object") return { input_tokens: 0, output_tokens: 0 }
  return {
    input_tokens: typeof usage.input_tokens === "number" ? usage.input_tokens : 0,
    output_tokens: typeof usage.output_tokens === "number" ? usage.output_tokens : 0,
  }
}

const decode = (text: string, questions: Record<string, JevQuestion>): JevAnswers => {
  const parsed = JSON.parse(text) as { model?: unknown; answers?: unknown; usage?: unknown }
  const answers = parsed.answers as Record<string, unknown> | null | undefined
  if (answers === null || answers === undefined || typeof answers !== "object") {
    throw new Error("Jev answered no questions")
  }
  const decoded: Record<string, JevAnswer> = {}
  for (const [id, question] of Object.entries(questions)) decoded[id] = decodeAnswer(id, question, answers[id])
  return { model: typeof parsed.model === "string" ? parsed.model : "jev", answers: decoded, usage: usageOf(parsed.usage) }
}

export const askJev = async ({ key, state, questions, fetch: doFetch = fetch }: JevInput): Promise<JevAnswers> => {
  const first = await send(doFetch, key, state, questions)
  if (first.status === 200) return decode(first.text, questions)
  if (!isRetryable(first.status)) throw refused(first.status, first.text)
  await sleep(RETRY_DELAY_MS)
  const retried = await send(doFetch, key, state, questions)
  if (retried.status !== 200) throw refused(retried.status, retried.text)
  return decode(retried.text, questions)
}
