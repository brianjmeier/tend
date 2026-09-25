/** A bounded, reviewable replay of *revive verbs*, never old prompts. */

import type { StateDocument, SessionRecord } from "../../apps/daemon/src/state/state-document"
import type { DeferredPiRevive, PiMigrationEntry } from "./pi-program-migration"
import type { OfflinePiMigrationReceipt } from "./pi-program-migration-offline"

export type ResumeRefusal = { readonly id: string; readonly reason: string }
export type ResumeReview = {
  readonly ready: readonly DeferredPiRevive[]
  readonly already: readonly DeferredPiRevive[]
  readonly held: readonly DeferredPiRevive[]
  readonly refused: readonly ResumeRefusal[]
}

const find = (document: StateDocument, contextId: string, id: string): SessionRecord | undefined =>
  document.contexts.find((context) => context.id === contextId)?.sessions.find((session) => session.id === id)

const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right)
const homeOf = (session: SessionRecord): string | undefined =>
  session.run?.kind === "conversation" ? session.run.stateDir ?? session.run.sessionFile : undefined

const reviewOne = (
  item: DeferredPiRevive,
  entry: PiMigrationEntry | undefined,
  receipt: OfflinePiMigrationReceipt,
  current: StateDocument,
  backup: StateDocument,
): "ready" | "already" | "held" | string => {
  if (entry === undefined || entry.place !== "live" || entry.contextId !== item.contextId || entry.epoch !== item.epoch ||
    receipt.skipped.some((skip) => skip.id === item.id)) return "The migration receipt does not name one eligible live conversation."
  const context = current.contexts.find((candidate) => candidate.id === item.contextId)
  if (context?.agent !== "pi") return "Its active context no longer declares Pi."
  const session = find(current, item.contextId, item.id)
  const prior = find(backup, item.contextId, item.id)
  if (session === undefined || prior === undefined || prior.run?.kind !== "conversation" || prior.run.program !== entry.from ||
    prior.run.summary.epoch !== item.epoch || homeOf(prior) !== entry.transcript || session.run?.kind !== "conversation" ||
    session.run.program !== "pi" || session.machine !== prior.machine) return "Its program, owner or saved identity changed."
  if (session.alive) {
    return session.run.summary.epoch === item.epoch + 1 && session.run.summary.status === "idle" &&
      session.run.summary.pendingRequests === 0 && same(session.mail, prior.mail)
      ? "already" : "The conversation advanced beyond the reviewed revive."
  }
  const run = session.run
  if (item.interruptedThisCutover || run.interruptedTurn !== undefined || prior.run.interruptedTurn !== undefined) return "held"
  if (run.summary.epoch !== item.epoch || run.summary.status !== "exited" || run.summary.pendingRequests !== 0 ||
    run.restedByDaemon === true || homeOf(session) !== entry.transcript ||
    !same(run.files ?? {}, receipt.manifests[item.contextId] ?? {}) ||
    !same(session.mail, prior.mail) || !same(session.launch, prior.launch) || session.token !== prior.token ||
    !same(run.resume, prior.run.resume) || !same(run.transcriptAccess, prior.run.transcriptAccess) ||
    !same(run.handoff, prior.run.handoff) || !same(run.configured, prior.run.configured) ||
    !same(run.draft, prior.run.draft) || !same(run.interruptedTurn, prior.run.interruptedTurn)) {
    return "The resting conversation, mailbox or launch changed since migration."
  }
  return "ready"
}

export const reviewDeferredPiRevives = (
  receipt: OfflinePiMigrationReceipt,
  current: StateDocument,
  backup: StateDocument,
): ResumeReview => {
  const ready: DeferredPiRevive[] = [], already: DeferredPiRevive[] = [], held: DeferredPiRevive[] = [], refused: ResumeRefusal[] = []
  const seen = new Set<string>()
  for (const item of receipt.deferredRevives) {
    if (seen.has(item.id)) { refused.push({ id: item.id, reason: "The receipt repeats this conversation." }); continue }
    seen.add(item.id)
    const matching = receipt.entries.filter((entry) => entry.id === item.id)
    const result = reviewOne(item, matching.length === 1 ? matching[0] : undefined, receipt, current, backup)
    if (result === "ready") ready.push(item)
    else if (result === "already") already.push(item)
    else if (result === "held") held.push(item)
    else refused.push({ id: item.id, reason: result })
  }
  return { ready, already, held, refused }
}

export type ResumePorts = {
  inspect(item: DeferredPiRevive): Promise<"ready" | "already">
  revive(item: DeferredPiRevive): Promise<void>
  confirm(item: DeferredPiRevive): Promise<void>
}

export const runBoundedPiRevives = async (
  items: readonly DeferredPiRevive[],
  ports: ResumePorts,
): Promise<{ readonly completed: readonly DeferredPiRevive[]; readonly already: readonly DeferredPiRevive[]; readonly refused?: ResumeRefusal; readonly notAttempted: readonly DeferredPiRevive[] }> => {
  let next = 0, stopped = false
  let refused: ResumeRefusal | undefined
  const completed: DeferredPiRevive[] = [], already: DeferredPiRevive[] = []
  const attempted = new Set<string>()
  const lane = async () => {
    while (!stopped && next < items.length) {
      const item = items[next++]!
      attempted.add(item.id)
      try {
        const status = await ports.inspect(item)
        if (status === "already") { already.push(item); continue }
        if (stopped) return
        await ports.revive(item)
        await ports.confirm(item)
        completed.push(item)
      } catch (error) {
        if (!stopped) refused = { id: item.id, reason: error instanceof Error ? error.message : String(error) }
        stopped = true
      }
    }
  }
  await Promise.all([lane(), lane()])
  return { completed, already, ...(refused === undefined ? {} : { refused }), notAttempted: items.filter((item) => !attempted.has(item.id)) }
}
