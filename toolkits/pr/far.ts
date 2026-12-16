import { askedOn, defineTool, doneAll, list, refused, struct, type Answer, type Json, type Tend, type WaitsFor } from "tend"

import { commitWaits, prRef, unedited, waitsIn, type Far } from "./depends"
import type { PrRef } from "./reads"

const WAITS_HERE = "pr.waitsHere"

const BY_TEND = `${WAITS_HERE} is run by pr.block and pr.trainEdge, in Tend's hand, on each machine linked to this one: call those`

type Kept = { readonly waits: readonly WaitsFor<PrRef>[] }

const keptShape = struct<Kept>({ waits: list(struct<WaitsFor<PrRef>>({ waits: prRef, on: prRef })) })

const linked = (tend: Tend): readonly string[] => [...new Set(tend.roster().entries.map((entry) => String(entry.machine)))].filter((machine) => machine !== String(tend.machine)).sort()

export const farWaits = async (tend: Tend, pull: PrRef): Promise<Far> => {
  const asked = await Promise.all(linked(tend).map((machine) => askedOn(tend, machine, WAITS_HERE, { owner: pull.owner, repo: pull.repo }, "pull request waits", keptShape)))
  const unread = asked.find((one) => one.kind === "unread")
  if (unread !== undefined && unread.kind === "unread") return { kind: "unread", why: unread.why }
  return { kind: "read", waits: asked.flatMap((one) => (one.kind === "read" ? one.there.waits : [])) }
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
