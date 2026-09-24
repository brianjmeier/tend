/**
 * The existing conversation's provider chooser. The program's MARK, first
 * in the composer's [mark] [model] [effort] line (Brian, 2026-09-23: a
 * program is identified by its icon, the way T3 Code does it, never by its
 * name — the name is the trigger's tooltip and accessible name), opens the
 * list of programs the session's machine offers. The trigger draws from the
 * session's glance (`face`: catalog id, name, an authored mark), so it is
 * right before the menu has ever opened; the open menu's read only confirms
 * it, and an accepted switch paints the chosen row's mark until the next
 * glance agrees. The trigger, the rows and the read loop are the kit's
 * (`program-menu.tsx`), shared with the picker a session starts from
 * (AG-03): one list, never two. Rows come from `sessions.programs`, and
 * choosing one asks the controller to configure the conversation's
 * `program` setting.
 *
 * An accepted switch names its row at once, without a closed-menu poll; a
 * refusal keeps the prior name and shows its reason. Submissions are
 * disabled while one configure is in flight.
 *
 * While a turn runs or a request waits, the trigger itself is blocked:
 * `aria-disabled`, still focusable, a press opens nothing, and the reason
 * prints beside it as visible text it names by `aria-describedby`.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import type { ConversationProgram } from "../../../tend/src/index"
import {
  cx,
  faceOfRow,
  ProgramMenu,
  ProgramTrigger,
  useProgramAvailability,
  type ProgramIdentity,
} from "../../../kit/src/index"
import type { ChatController } from "../chat/chat-session"
import { useDismiss } from "../shell/use-dismiss"

export { PROVIDER_REFRESH_MS, stateLineOf, useProgramAvailability } from "../../../kit/src/index"

export function ProviderMenu({
  controller,
  sessionId,
  active,
  face,
  busy,
  busyReason = "Switch after this turn settles",
  resting = false,
}: {
  readonly controller: ChatController
  readonly sessionId: string
  readonly active: boolean
  /** The conversation's program as the glance names it — the trigger's
   *  mark and name from the first paint. */
  readonly face: ProgramIdentity
  /** A running turn or a pending request refuses switching. */
  readonly busy: boolean
  /** Why the chooser is blocked while `busy`: visible text beside the
   *  trigger, which names it by `aria-describedby`. */
  readonly busyReason?: string
  /** The conversation rests (no child stands): a switch wakes it on the
   *  program chosen, and the open menu says so (C1, A1). */
  readonly resting?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  /* A switch was accepted: the read's program outranks the glance until
     the glance moves (to the chosen program, or to another). */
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
  const availability = useProgramAvailability({ open, active, key: sessionId, load })
  useDismiss(
    open,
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

  /* The face the trigger wears: the glance's, until the open menu's read
     (or an accepted switch) names the current program — that row's own
     face, which stands after close only while a switch is accepted and
     the glance has not caught up. */
  const read = availability.currentProgram
  const shown: ProgramIdentity =
    read === null || !(open || accepted)
      ? face
      : read === face.program && availability.rows.every((row) => row.id !== read)
        ? face
        : faceOfRow(availability.rows, read)
  const currentId = shown.program

  const busyId = `provider-busy-${sessionId}`

  /* The mark keeps its box on a crowded line (a long model name gives way,
     never the mark); only while the busy reason prints beside it may the
     control shrink, and then the reason is what truncates. */
  return (
    <div ref={container} className={cx("relative flex items-center gap-1", busy ? "min-w-0" : "shrink-0")} data-provider-control="">
      <ProgramTrigger
        face={shown}
        open={open}
        blocked={busy}
        describedBy={busyId}
        onPress={() => setOpen((held) => !held)}
      />
      {busy ? (
        <span id={busyId} className="min-w-0 truncate text-meta text-muted">
          {busyReason}
        </span>
      ) : null}
      {open ? (
        <ProgramMenu rows={availability.rows} currentId={currentId} blocked={busy || submitting} onChoose={(row) => void choose(row)}>
          {resting ? (
            <p className="px-[10px] pb-1 pt-1.5 text-meta text-muted">Switching wakes this conversation on the program you choose.</p>
          ) : null}
          {failure === null ? null : (
            <p role="status" className="px-[10px] py-1 text-meta text-red">
              {failure}
            </p>
          )}
          {availability.error === null ? null : (
            <p role="status" className="px-[10px] py-1 text-meta text-red">
              {availability.error}
            </p>
          )}
        </ProgramMenu>
      ) : null}
    </div>
  )
}
