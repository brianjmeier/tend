import { isRecord } from "./lib/decode"

/** Presses GitHub refused because the devbox gh login lacks the `workflow` scope: only Brian can grant it, so the station stops pressing them for the day and tells him once. */
export type ScopeVerb = "auto-merge" | "rebase"
export type ScopeBlock = { verb: ScopeVerb; at: number }
export type WorkflowScope = { noticedOn: string | null; blocks: ReadonlyMap<number, ScopeBlock> }

export const NO_SCOPE_BLOCKS: WorkflowScope = { noticedOn: null, blocks: new Map() }
const INVALID = "Invalid workflow scope file."
const FIX = "run `gh auth refresh -s workflow` there"

export const isMissingWorkflowScope = (refusal: string): boolean => /without `?workflow`? scope/i.test(refusal)
export const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

export const blockedWords = `blocked · GitHub needs the workflow scope on the devbox gh login: ${FIX}`

export const todaysBlocks = (scope: WorkflowScope, now: number): Map<number, ScopeBlock> =>
  new Map([...scope.blocks].filter(([, block]) => dayOf(block.at) === dayOf(now)))

export const scopeNotice = (pr: number, blocks: ReadonlyMap<number, ScopeBlock>): string => [
  `#${pr} touches .github/workflows; GitHub needs the workflow scope on the devbox gh login to merge or rebase it: ${FIX}.`,
  `It blocks: ${[...blocks].sort(([a], [b]) => a - b).map(([n, block]) => `#${n} (${block.verb})`).join(", ")}.`,
  "The station does not press these again today; Merge or Rebase on the row tries at once.",
].join("\n")

export const scopePath = (statePath: string): string => `${statePath}.workflow-scope.json`
export const scopeText = (scope: WorkflowScope): string => JSON.stringify({ version: 1, noticedOn: scope.noticedOn, blocks: Object.fromEntries(scope.blocks) })

const isBlock = (value: unknown): value is ScopeBlock => isRecord(value) && (value.verb === "auto-merge" || value.verb === "rebase") && typeof value.at === "number"

export const readScope = (text: string | null): WorkflowScope => {
  if (text === null) return NO_SCOPE_BLOCKS
  const value = JSON.parse(text) as { version?: unknown; noticedOn?: unknown; blocks?: unknown }
  if (value.version !== 1 || !(value.noticedOn === null || typeof value.noticedOn === "string") || !isRecord(value.blocks)) throw new Error(INVALID)
  const blocks = new Map<number, ScopeBlock>()
  for (const [key, each] of Object.entries(value.blocks)) {
    const pr = Number(key)
    if (!Number.isSafeInteger(pr) || pr <= 0 || !isBlock(each)) throw new Error(INVALID)
    blocks.set(pr, each)
  }
  return { noticedOn: value.noticedOn, blocks }
}
