import { useCallback, useEffect, useRef, useState } from "react"

import { isRefused, type Client, type Refused } from "../../../../packages/client/src/index"
import type { Answer, ArchivedLine, TendyId } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"

export type Busy = { readonly kind: "restoring" | "deleting"; readonly tendy: TendyId }

export type ArchiveSurface =
  | { readonly phase: "loading" }
  | { readonly phase: "failed"; readonly why: string }
  | { readonly phase: "ready"; readonly lines: readonly ArchivedLine[]; readonly busy: Busy | null; readonly refusal: string | null }

export type HeldArchive = {
  readonly surface: ArchiveSurface
  readonly read: () => void
  readonly dismiss: () => void
  readonly restore: (tendy: TendyId) => void
  readonly forget: (tendy: TendyId) => void
}

const READ_FAILED = "Tend could not read the archive."

const spoken = (why: string, fallback: string): string => (why.length > 0 ? why : fallback)

const refusalOf = (answer: Answer | Refused, fallback: string): string | null => {
  if (isRefused(answer)) return spoken(answer.why, fallback)
  if (answer.kind === "refused") return spoken(answer.refusal.why, fallback)
  if (answer.kind === "queued") return `It waits for ${answer.condition.waitsFor}.`
  return null
}

const settled = (refusal: string | null) => (was: ArchiveSurface): ArchiveSurface => (was.phase === "ready" ? { ...was, busy: null, refusal } : was)

export const useArchive = (client: Client, data: Data, open: (tendy: TendyId) => void): HeldArchive => {
  const [surface, setSurface] = useState<ArchiveSurface>({ phase: "loading" })
  const request = useRef(0)
  const read = useCallback(() => {
    const stamp = ++request.current
    void client.call("tendies.archived", {}).then((lines) => {
      if (request.current !== stamp) return
      if (isRefused(lines)) return setSurface({ phase: "failed", why: spoken(lines.why, READ_FAILED) })
      setSurface((was) => ({ phase: "ready", lines, busy: was.phase === "ready" ? was.busy : null, refusal: was.phase === "ready" ? was.refusal : null }))
    })
  }, [client])
  useEffect(read, [read, data])
  const act = (busy: Busy, send: () => Promise<Answer | Refused>, fallback: string, onDone: () => void) => {
    if (surface.phase !== "ready" || surface.busy !== null) return
    setSurface({ ...surface, busy, refusal: null })
    void send().then((answer) => {
      const refusal = refusalOf(answer, fallback)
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
    restore: (tendy) => act({ kind: "restoring", tendy }, () => client.call("tendies.restore", { tendy }), "Tend could not restore this.", () => open(tendy)),
    forget: (tendy) => act({ kind: "deleting", tendy }, () => client.call("tendies.forget", { tendy }), "Tend could not delete this.", () => {}),
  }
}
