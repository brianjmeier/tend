import { decodeEvidence, type ExplanationInput } from "./evidence"
import type { Explanation } from "./library"
import type { ExplanationRunner } from "./process"

export const explain = async (input: ExplanationInput, run: ExplanationRunner): Promise<Explanation> => {
  return explainCaptured(JSON.stringify(input), run)
}

export const explainCaptured = async (raw: string, run: ExplanationRunner): Promise<Explanation> => {
  decodeEvidence(raw)
  const output = await run(raw)
  const value: unknown = JSON.parse(output)
  if (value === null || typeof value !== "object" || Array.isArray(value) || !("why" in value) || !("alternatives" in value)) throw new Error("Invalid explanation result")
  return value as Explanation
}
