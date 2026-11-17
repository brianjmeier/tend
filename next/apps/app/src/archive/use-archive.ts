import { useCallback, useEffect, useRef, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { ArchivedLine, TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { outcomeOf } from "../outcome"
import { noticeOr, restoreTendy } from "./restore"

export type Busy = { readonly kind: "restoring" | "deleting"; readonly tendy: TendyId }

export type ArchiveSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly why: string }
  | { readonly phase: "ready"; readonly lines: readonly ArchivedLine[]; readonly busy: Busy | null; readonly refusal: string | null }

export type HeldArchive = {
  readonly surface: ArchiveSurface
  readonly read: () => void
  readonly dismiss: () => void
  readonly restore: (tendy: TendyId, name: string) => void
  readonly forget: (tendy: TendyId) => void
}

const READ_FAILED = "Tend could not read the archive."

const settled = (refusal: string | null) => (was: ArchiveSurface): ArchiveSurface => (was.phase === "ready" ? { ...was, busy: null, refusal } : was)

export const useArchive = (client: Client, data: Data, open: (tendy: TendyId, name: string) => void): HeldArchive => {
  const [surface, setSurface] = useState<ArchiveSurface>({ phase: "loading" })
  const request = useRef(0)
  const read = useCallback(() => {
    const stamp = ++request.current
    void client.call("tendies.archived", {}).then((called) => {
      if (request.current !== stamp) return
      const outcome = outcomeOf(called)
      if (outcome.kind !== "answer") return setSurface({ phase: "failed", why: outcome.why.length > 0 ? outcome.why : READ_FAILED })
      const lines = outcome.answer
      setSurface((was) => ({ phase: "ready", lines, busy: was.phase === "ready" ? was.busy : null, refusal: was.phase === "ready" ? was.refusal : null }))
    })
  }, [client])
  useEffect(read, [read, data])
  const act = (busy: Busy, send: () => Promise<string | null>, onDone: () => void) => {
    if (surface.phase !== "ready" || surface.busy !== null) return
    setSurface({ ...surface, busy, refusal: null })
    void send().then((refusal) => {
      setSurface(settled(refusal))
      if (refusal !== null) return
      onDone()
      read()
    })
  }
  return {
    surface,
    read,
    dismiss: () => setSurface(settled(null)),
    restore: (tendy, name) => act({ kind: "restoring", tendy }, () => restoreTendy(client, tendy), () => open(tendy, name)),
    forget: (tendy) =>
      act(
        { kind: "deleting", tendy },
        () => client.call("tendies.forget", { tendy }).then((answer) => noticeOr(answer, "Tend could not delete this.")),
        () => {},
      ),
  }
}
