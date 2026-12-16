import { askedOn, decodeWith, defineTool, doneAll, flag, list, refused, struct, text, union, type Answer, type AskedFar, type Json, type Tend, type WaitsFor } from "tend"

import { commitWaits, loopRefusal, prRef, unedited, waitsIn, type Edited, type Far, type Repo } from "./depends"
import type { PrRef, Refused } from "./reads"

const WAITS_HERE = "pr.waitsHere"

const BY_TEND = `${WAITS_HERE} is run by pr.block and pr.trainEdge, in Tend's hand, on each machine linked to this one: call those`

type Kept = { readonly waits: readonly WaitsFor<PrRef>[] }

const keptShape = struct<Kept>({ waits: list(struct<WaitsFor<PrRef>>({ waits: prRef, on: prRef })) })

type Linked =
  | { readonly kind: "answers"; readonly name: string; readonly machine: string; readonly yours: boolean; readonly held: readonly string[] }
  | { readonly kind: "silent"; readonly name: string; readonly machine: string; readonly yours: boolean; readonly why: string }

const linkedShape = struct<{ readonly machines: readonly Linked[] }>({
  machines: list(union<Linked>({ answers: { name: text, machine: text, yours: flag, held: list(text) }, silent: { name: text, machine: text, yours: flag, why: text } })),
})

const askedThere = (tend: Tend, pull: PrRef, row: Linked): Promise<AskedFar<Kept>> =>
  row.kind === "silent" ? Promise.resolve({ kind: "unread", why: `${row.name} is not answering: ${row.why}` }) : askedOn(tend, row.machine, WAITS_HERE, { owner: pull.owner, repo: pull.repo }, "pull request waits", keptShape)

export const farWaits = async (tend: Tend, pull: PrRef): Promise<Far> => {
  const answered = await tend.call("garden.machines", {})
  const listed = answered.kind === "done" ? decodeWith(linkedShape, answered.done) : { kind: "refused" as const, why: answered.kind === "refused" ? answered.refusal.why : `it answered ${answered.kind}` }
  if (listed.kind !== "decoded") return { kind: "unread", why: `the linked machines cannot be listed: ${listed.why}` }
  const asked = await Promise.all(listed.value.machines.filter((row) => !row.yours).map((row) => askedThere(tend, pull, row)))
  const unread = asked.find((one) => one.kind === "unread")
  if (unread !== undefined && unread.kind === "unread") return { kind: "unread", why: unread.why }
  return { kind: "read", waits: asked.flatMap((one) => (one.kind === "read" ? one.there.waits : [])) }
}

export const farRechecked = async <T>(tend: Tend, pull: PrRef, added: WaitsFor<PrRef>, undo: (repo: Repo) => Edited<T> | Refused): Promise<Refused | null> => {
  const far = await farWaits(tend, pull)
  const checked = await commitWaits(tend, pull, (repo): Edited<string | null> | Refused => {
    const loop = loopRefusal(repo, added, far)
    if (loop === null) return unedited(null)
    const undone = undo(repo)
    return undone.kind === "refused" ? undone : { ...undone, value: loop }
  })
  if (checked.kind === "refused") return checked
  return checked.value === null ? null : { kind: "refused", refusing: "invalid", why: checked.value }
}

const waitsHere = async (tend: Tend, owner: string, repo: string): Promise<Answer> => {
  if (tend.caller.kind !== "toolkit") return refused("denied", BY_TEND)
  const pull = { owner, repo, number: 0 }
  const read = await commitWaits(tend, pull, (now) => (now.unreadable.length > 0 ? { kind: "refused", refusing: "invalid", why: `what pr keeps for ${now.unreadable.join(", ")} does not read here` } : unedited(waitsIn(now))))
  return read.kind === "committed" ? doneAll({ waits: read.value as unknown as Json }) : refused(read.refusing, read.why)
}

export const farTools = {
  waitsHere: defineTool({
    says: "The pull request waits this machine keeps in one repository, read by Tend from another machine before a new wait is written, so a loop across machines is refused like one here.",
    input: { owner: "string", repo: "string" },
    onlyReads: true,
    call: async (tend, input) => waitsHere(tend, input.owner, input.repo),
  }),
}
