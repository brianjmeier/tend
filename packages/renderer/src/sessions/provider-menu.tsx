/**
 * The existing conversation's provider chooser. The program's MARK, first
 * in the composer's [mark] [model] [effort] line (Brian, 2026-09-23: a
 * program is identified by its icon, the way T3 Code does it, never by its
 * name — the name is the trigger's tooltip and accessible name), opens the
 * list of programs the session's machine offers. The trigger draws from the
 * session's glance (`face`: catalog id, name, an authored mark), so it is
 * right before the menu has ever opened; the open menu's read only confirms
 * it, and an accepted switch paints the chosen row's mark until the next
 * glance agrees. Rows come from `sessions.programs` (a read): each carries where
 * it stands on the machine — ready, installed, not signed in, not
 * installed, unavailable — and every row but a ready one prints that under
 * its label, in the daemon's own sentence (C8). A row that cannot be chosen
 * is blocked with `aria-disabled`, never `disabled`: it stays in the Tab
 * order and under a finger, so the reason is reachable by keyboard and
 * touch as well as by hover (A6, T3). Choosing a row asks the controller
 * to configure the conversation's `program` setting.
 *
 * Reads happen only while the dropdown is open and the surface is active:
 * one immediately, then one five seconds after each settlement, never
 * overlapping. Closing, unmounting, hiding the surface or changing the
 * session aborts the read and clears its timer, and a late answer is
 * dropped rather than painted. An accepted switch names its row at once,
 * without a closed-menu poll; a refusal keeps the prior name and shows its
 * reason. Submissions are disabled while one configure is in flight.
 *
 * While a turn runs or a request waits, the trigger itself is blocked the
 * same way: `aria-disabled`, still focusable, a press opens nothing, and
 * the reason prints beside it as visible text it names by
 * `aria-describedby`.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import type {
  ConversationProgram,
  ConversationProgramsAnswer,
} from "../../../tend/src/index"
import { cx, FOCUS_RING, Icon, ProgramMark, programNameOf, type ProgramIdentity } from "../../../kit/src/index"
import type { ChatController } from "../chat/chat-session"
import type { StreamTimers } from "../client/page-client"
import { useDismiss } from "../shell/use-dismiss"

/** How long after a settled read the next one is scheduled while open. */
export const PROVIDER_REFRESH_MS = 5_000

const reasonOf = (failure: unknown): string =>
  failure instanceof Error ? failure.message : "The programs could not be read."

/** The line under a row's label: nothing for a ready program; otherwise
 *  the daemon's sentence, or the state's own word when it wrote none.
 *  Printed as given, never matched on. */
export const stateLineOf = (row: Pick<ConversationProgram, "state" | "reason">): string | null => {
  switch (row.state) {
    case "ready":
      return null
    case "installed":
      return row.reason ?? "Installed"
    case "signed-out":
      return row.reason ?? "Not signed in"
    case "missing":
      return row.reason ?? "Not installed"
    case "unavailable":
      return row.reason ?? "Unavailable"
  }
}

type Availability = {
  readonly rows: readonly ConversationProgram[]
  readonly currentProgram: string | null
  readonly error: string | null
}

const EMPTY_AVAILABILITY: Availability = { rows: [], currentProgram: null, error: null }

const WINDOW_TIMERS: StreamTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => { clearTimeout(handle as ReturnType<typeof setTimeout>) },
}

export type ProgramAvailability = Availability & {
  readonly accept: (id: string) => void
}

export const useProgramAvailability = (input: {
  readonly open: boolean
  readonly active: boolean
  readonly sessionId: string
  readonly load: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly intervalMs?: number
  /** The clock the refresh waits on; a test drives it by hand. */
  readonly timers?: StreamTimers
}): ProgramAvailability => {
  const { open, active, sessionId, load, intervalMs } = input
  const timers = input.timers ?? WINDOW_TIMERS
  const [availability, setAvailability] = useState<Availability>(EMPTY_AVAILABILITY)
  const loadedFor = useRef<string | null>(null)
  const generation = useRef(0)
  const accept = useCallback((id: string) => {
    generation.current += 1
    setAvailability((held) => ({ ...held, currentProgram: id, error: null }))
  }, [])

  useEffect(() => {
    if (!open || !active) return
    if (loadedFor.current !== sessionId) {
      loadedFor.current = sessionId
      setAvailability(EMPTY_AVAILABILITY)
    }
    const cancelled = { current: false }
    const read = new AbortController()
    let timer: unknown = null
    const tick = async (): Promise<void> => {
      const started = generation.current
      try {
        const answer = await load(read.signal)
        if (cancelled.current) return
        if (started === generation.current) {
          setAvailability({ rows: answer.programs, currentProgram: answer.currentProgram, error: null })
        }
      } catch (failure) {
        if (cancelled.current || read.signal.aborted) return
        if (started === generation.current) {
          setAvailability((held) => ({ ...held, error: reasonOf(failure) }))
        }
      }
      if (!cancelled.current) timer = timers.setTimeout(() => void tick(), intervalMs ?? PROVIDER_REFRESH_MS)
    }
    void tick()
    return () => {
      cancelled.current = true
      read.abort()
      if (timer !== null) timers.clearTimeout(timer)
    }
  }, [open, active, sessionId, load, intervalMs, timers])

  return { ...availability, accept }
}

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
  const availability = useProgramAvailability({ open, active, sessionId, load })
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
  const readRow = read === null ? undefined : availability.rows.find((row) => row.id === read)
  const shown: ProgramIdentity =
    read === null || !(open || accepted)
      ? face
      : readRow === undefined
        ? read === face.program ? face : { program: read }
        : { program: readRow.id, label: readRow.label, icon: readRow.icon }
  const currentId = shown.program
  const name = programNameOf(shown)

  const busyId = `provider-busy-${sessionId}`

  /* The mark keeps its box on a crowded line (a long model name gives way,
     never the mark); only while the busy reason prints beside it may the
     control shrink, and then the reason is what truncates. */
  return (
    <div ref={container} className={cx("relative flex items-center gap-1", busy ? "min-w-0" : "shrink-0")} data-provider-control="">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Provider: ${name}`}
        aria-disabled={busy || undefined}
        aria-describedby={busy ? busyId : undefined}
        title={name}
        className={cx(
          /* The same 24px box as the model and effort presses beside it, on
             the phone too: the line is one line (the rows under it are the
             finger-sized part). */
          "flex h-6 shrink-0 cursor-pointer items-center gap-[2px] rounded-chip border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
          open && "bg-selected",
          FOCUS_RING,
        )}
        onClick={() => {
          if (busy) return
          setOpen((held) => !held)
        }}
      >
        <ProgramMark program={shown.program} label={name} icon={shown.icon} size={14} />
        <Icon name="chevron_d" size={10} />
      </button>
      {busy ? (
        <span id={busyId} className="min-w-0 truncate text-meta text-muted">
          {busyReason}
        </span>
      ) : null}
      {open ? (
        <div
          role="menu"
          aria-label="Provider"
          className="absolute bottom-full left-0 z-[3] mb-1 w-[300px] rounded-menu bg-surface p-1 shadow-pop"
        >
          {availability.rows.length === 0 ? (
            <div className="px-[10px] py-2 text-ui text-muted">No programs</div>
          ) : null}
          {availability.rows.map((row) => {
            const current = row.id === currentId
            const blocked = !row.available || busy || submitting
            const line = stateLineOf(row)
            const reasonId = `provider-reason-${row.id}`
            return (
              <button
                key={row.id}
                type="button"
                role="menuitemradio"
                aria-checked={current}
                aria-label={row.label}
                aria-disabled={blocked || undefined}
                aria-describedby={line === null ? undefined : reasonId}
                className={cx(
                  "flex w-full min-h-7 cursor-pointer items-start gap-2 rounded-row border-0 bg-transparent px-[10px] py-1 text-left text-ui text-ink hover:bg-hover aria-disabled:cursor-not-allowed phone:min-h-11 phone:py-2",
                  FOCUS_RING,
                )}
                onClick={() => void choose(row)}
              >
                <span className="mt-[3px] w-3 shrink-0 text-accent">{current ? <Icon name="check" size={12} /> : null}</span>
                <span className={cx("mt-[3px] shrink-0", row.available ? "text-ink" : "text-faint")}>
                  <ProgramMark program={row.id} label={row.label} icon={row.icon} size={14} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className={cx("truncate", row.available ? "text-ink" : "text-faint")}>{row.label}</span>
                  {line === null ? null : (
                    <span id={reasonId} className="text-meta text-muted [overflow-wrap:anywhere]">
                      {line}
                    </span>
                  )}
                </span>
              </button>
            )
          })}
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
        </div>
      ) : null}
    </div>
  )
}
