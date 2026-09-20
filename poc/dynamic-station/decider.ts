/**
 * The port. A station hands a brief and its facts to whoever decides the
 * render: a model over JSON, a rules baseline, or one day Jev answering
 * the same questions one at a time.
 */

import type { Question } from "./questions"
import type { Render } from "./render-schema"

export type Usage = {
  readonly prompt: number
  readonly completion: number
  readonly reasoning: number
  readonly total: number
}

export const NO_USAGE: Usage = { prompt: 0, completion: 0, reasoning: 0, total: 0 }

export type Attempt = {
  readonly model: string
  readonly latencyMs: number
  readonly usage: Usage
  readonly raw: string
  readonly errors: readonly string[]
}

export type Decision = {
  readonly render: Render
  readonly attempts: readonly Attempt[]
}

export type Brief = {
  readonly station: string
  readonly verbs: readonly string[]
  readonly plates: readonly string[]
  readonly instructions: string
  readonly rowIds: readonly string[]
  readonly rowQuestions: readonly Question[]
  readonly stationQuestions: readonly Question[]
}

export type Decider = {
  readonly name: string
  decide(brief: Brief, state: unknown): Promise<Decision>
}

const fenced = /```(?:json)?\s*([\s\S]*?)```/i

const balanced = (raw: string): string | null => {
  const start = raw.indexOf("{")
  if (start < 0) return null
  let depth = 0
  let isInString = false
  let isEscaped = false
  for (let index = start; index < raw.length; index += 1) {
    const character = raw[index]
    if (isEscaped) {
      isEscaped = false
      continue
    }
    if (character === "\\" && isInString) {
      isEscaped = true
      continue
    }
    if (character === '"') isInString = !isInString
    if (isInString) continue
    if (character === "{") depth += 1
    if (character === "}") {
      depth -= 1
      if (depth === 0) return raw.slice(start, index + 1)
    }
  }
  return null
}

/** The JSON inside whatever a model wrote around it. */
export const jsonOf = (raw: string): unknown => {
  const inFence = fenced.exec(raw)
  const candidates = [inFence ? inFence[1]! : null, balanced(inFence ? inFence[1]! : raw), raw.trim()]
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      return JSON.parse(candidate)
    } catch {
      continue
    }
  }
  return null
}

/** No answer inside the contract, after every attempt the caller allowed. */
export class Undecided extends Error {
  readonly attempts: readonly Attempt[]
  constructor(attempts: readonly Attempt[]) {
    const last = attempts[attempts.length - 1]
    super(`no answer inside the contract after ${attempts.length} attempts — last: ${last?.errors.join(" · ") ?? "nothing came back"}`)
    this.name = "Undecided"
    this.attempts = attempts
  }
}
