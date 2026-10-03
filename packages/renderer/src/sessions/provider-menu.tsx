
import { useCallback, useEffect, useRef, useState } from "react"
import type { ConversationProgram } from "../../../tend/src/index"
import {
  faceOfRow,
  ProgramMenu,
  ProgramTrigger,
  useProgramAvailability,
  type ProgramIdentity,
} from "../../../kit/src/index"
import { useTimers } from "../../../kit/src/clock"
import { PROVIDER_REFRESH_MS } from "../../../kit/src/program-menu"
import type { ChatController } from "../chat/chat-session"
import { useDismiss } from "../shell/use-dismiss"

export function ProviderMenu({
  controller,
  sessionId,
  active,
  face,
  busy,
  busyReason = "Available when idle",
  resting = false,
}: {
  readonly controller: ChatController
  readonly sessionId: string
  readonly active: boolean
  readonly face: ProgramIdentity
  readonly busy: boolean
  readonly busyReason?: string
  readonly resting?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [accepted, setAccepted] = useState(false)
  useEffect(() => {
    setAccepted(false)
  }, [face.program])
  const live = useRef(true)
  const container = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const load = useCallback(
    (signal: AbortSignal) => controller.programs(signal),
    [controller],
  )
  const shownOpen = open && !busy
  useEffect(() => {
    if (busy) setOpen(false)
  }, [busy])
  const timers = useTimers()
  const availability = useProgramAvailability({ open: shownOpen, active, key: sessionId, load, timers, intervalMs: PROVIDER_REFRESH_MS })
  useDismiss(
    shownOpen,
    (target) => target instanceof Node && (container.current?.contains(target) ?? false),
    () => setOpen(false),
  )

  const choose = async (row: ConversationProgram): Promise<void> => {
    if (!row.available || busy || submitting) return
    setSubmitting(true)
    const accepted = await controller
      .configure({ setting: "program", value: row.id })
      .catch(() => false)
    if (!live.current) return
    setSubmitting(false)
    if (!accepted) {
      const refused = controller.getModel().notices.filter((notice) => notice.tone === "error").at(-1)
      setFailure(refused?.message ?? "The provider change was refused.")
      return
    }
    setFailure(null)
    availability.accept(row.id)
    setAccepted(true)
    setOpen(false)
  }

  const read = availability.currentProgram
  const shown: ProgramIdentity =
    read === null || !(open || accepted)
      ? face
      : read === face.program && availability.rows.every((row) => row.id !== read)
        ? face
        : faceOfRow(availability.rows, read)
  const currentId = shown.program

  const busyId = `provider-busy-${sessionId}`

  return (
    <div ref={container} className="relative flex shrink-0 items-center" data-provider-control="">
      <ProgramTrigger
        face={shown}
        open={shownOpen}
        blocked={busy}
        disabled={busy}
        describedBy={busyId}
        onPress={() => setOpen((held) => !held)}
      />
      {busy ? (
        <span id={busyId} className="sr-only">
          {busyReason}
        </span>
      ) : null}
      {shownOpen ? (
        <ProgramMenu rows={availability.rows} currentId={currentId} loading={availability.loading} failed={availability.error !== null} blocked={busy || submitting} onChoose={(row) => void choose(row)}>
          {resting ? (
            <p className="m-0 px-2 py-1.5 text-meta text-muted">Switching wakes this conversation on the program you choose.</p>
          ) : null}
          {failure === null ? null : (
            <p role="status" className="m-0 px-2 py-1 text-meta text-red">
              {failure}
            </p>
          )}
          {availability.error === null ? null : (
            <p role="status" className="m-0 px-2 py-1 text-meta text-red">
              {availability.error}
            </p>
          )}
        </ProgramMenu>
      ) : null}
    </div>
  )
}
