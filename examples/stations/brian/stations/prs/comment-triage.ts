import type { CheapModel } from "./lib/cheap-model"
import { isRecord } from "./lib/decode"
import { messageOf } from "./lib/errors"

/** Whether a standalone PR comment asks the author for work. `why` is null only when triage could not answer, and then the fix is owed as before. */
export type CommentTriage = { needsWork: false; why: string } | { needsWork: true; why: string | null }

export const UNTRIAGED: CommentTriage = Object.freeze({ needsWork: true, why: null })

const TRIAGE_TIMEOUT_MS = 30_000
const BODY_CHARS = 6_000

const TRIAGE_SYSTEM = [
  "You read one comment left on a GitHub pull request and decide whether it asks the PR's author for any work.",
  "Work is a code change, a reply, or an answer to a question. A bot reporting that it failed, a summary, a thank-you, a status note or an approval asks for none.",
  'Answer with strict JSON and nothing else: {"needsWork": boolean, "why": string}. `why` is one short sentence saying what the comment asks for, or why it asks for nothing.',
].join("\n")

const promptOf = (input: { body: string; by: string; title: string; head: string }) => [
  `Pull request: ${input.title}`,
  `Head commit: ${input.head}`,
  `Comment by @${input.by}:`,
  input.body.slice(0, BODY_CHARS),
].join("\n")

const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/

const verdictOf = (text: string): CommentTriage | null => {
  const trimmed = text.trim()
  const unfenced = FENCE.exec(trimmed)?.[1] ?? trimmed
  try {
    const parsed: unknown = JSON.parse(unfenced)
    if (!isRecord(parsed) || typeof parsed.needsWork !== "boolean" || typeof parsed.why !== "string" || parsed.why.trim() === "") return null
    const why = parsed.why.replace(/\s+/g, " ").trim()
    return parsed.needsWork ? { needsWork: true, why } : { needsWork: false, why }
  } catch {
    return null
  }
}

export const triageComment = async (cheap: CheapModel, input: { body: string; by: string; title: string; head: string }, warn: (line: string) => void): Promise<CommentTriage> => {
  const answer = await cheap.ask({ job: "commentTriage", system: TRIAGE_SYSTEM, prompt: promptOf(input), timeoutMs: TRIAGE_TIMEOUT_MS })
    .catch((error: unknown) => ({ trouble: messageOf(error) }))
  if ("trouble" in answer) {
    warn(`comment triage could not answer, so the fix is owed: ${answer.trouble}`)
    return UNTRIAGED
  }
  const verdict = verdictOf(answer.text)
  if (verdict === null) warn(`comment triage answered without the JSON verdict, so the fix is owed: ${answer.text.slice(0, 200)}`)
  return verdict ?? UNTRIAGED
}
