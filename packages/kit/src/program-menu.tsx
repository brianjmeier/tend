/**
 * The program chooser's shared parts. A program is identified by its MARK
 * (Brian, 2026-09-23: the way T3 Code does it, never by its name — the
 * name is the trigger's tooltip and accessible name, and the row's text),
 * and there is one list of programs wherever one is chosen: the existing
 * conversation's Provider menu (the renderer's `provider-menu.tsx`) and the
 * picker a session starts from (AG-03, `RegionIntake`) both draw the
 * trigger and the rows from here, so they never drift apart.
 *
 * Rows come from a read (`sessions.programs` for a conversation,
 * `contexts.programs` for a session not yet started): each carries where
 * the program stands on the machine — ready, installed, not signed in, not
 * installed, unavailable — and every row but a ready one prints that under
 * its label, in the daemon's own sentence (C8). A row that cannot be chosen
 * is blocked with `aria-disabled`, never `disabled`: it stays in the Tab
 * order and under a finger, so the reason is reachable by keyboard and
 * touch as well as by hover (A6, T3).
 *
 * The read happens only while the menu is open and its surface is active:
 * one immediately, then one five seconds after each settlement, never
 * overlapping. Closing, unmounting, hiding the surface or changing what the
 * rows are for aborts the read and clears its timer, and a late answer is
 * dropped rather than painted.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import type { ConversationProgram, ConversationProgramsAnswer } from "../../tend/src/handle"
import { cx } from "./cx"
import { Icon, ProgramMark, programNameOf, type ProgramIdentity } from "./icons"
import { FOCUS_RING } from "./primitives"
import { useDismiss } from "./use-dismiss"

/** How long after a settled read the next one is scheduled while open. */
export const PROVIDER_REFRESH_MS = 5_000

/** The clock the refresh waits on; a test drives it by hand. */
export type ProgramMenuTimers = {
  readonly setTimeout: (callback: () => void, ms: number) => unknown
  readonly clearTimeout: (handle: unknown) => void
}

const WINDOW_TIMERS: ProgramMenuTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => { clearTimeout(handle as ReturnType<typeof setTimeout>) },
}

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

export type ProgramAvailability = Availability & {
  /** A switch was accepted: name its program at once, and let no read that
   *  was already in flight overwrite it. */
  readonly accept: (id: string) => void
}

export const useProgramAvailability = (input: {
  readonly open: boolean
  readonly active: boolean
  /** What the rows are for — a session's id, or a context's for a session
   *  not yet started. A change clears the rows and drops the old answer. */
  readonly key: string
  readonly load: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly intervalMs?: number
  readonly timers?: ProgramMenuTimers
}): ProgramAvailability => {
  const { open, active, key, load, intervalMs } = input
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
    if (loadedFor.current !== key) {
      loadedFor.current = key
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
  }, [open, active, key, load, intervalMs, timers])

  return { ...availability, accept }
}

/** The face a program row wears once it is the chosen one: its own label
 *  and mark, from the read. Absent from the rows, the id alone. */
export const faceOfRow = (rows: readonly ConversationProgram[], id: string): ProgramIdentity => {
  const row = rows.find((candidate) => candidate.id === id)
  return row === undefined ? { program: id } : { program: row.id, label: row.label, icon: row.icon }
}

/** The trigger: the program's mark and a chevron, in the same 24px box as
 *  the model and effort presses beside it on a composer — on the phone
 *  too. Its name (`Provider: <name>`) and tooltip carry the program's name;
 *  nothing else does. Blocked with `aria-disabled` while `blocked`, still
 *  focusable, a press opening nothing. */
export function ProgramTrigger({
  face,
  open,
  blocked = false,
  describedBy,
  onPress,
}: {
  readonly face: ProgramIdentity
  readonly open: boolean
  readonly blocked?: boolean
  /** The id of the visible text saying why the trigger is blocked. */
  readonly describedBy?: string
  readonly onPress: () => void
}) {
  const name = programNameOf(face)
  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`Provider: ${name}`}
      aria-disabled={blocked || undefined}
      aria-describedby={blocked ? describedBy : undefined}
      title={name}
      className={cx(
        "flex h-6 shrink-0 cursor-pointer items-center gap-[2px] rounded-chip border-0 bg-transparent px-[6px] text-meta text-muted hover:bg-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
        open && "bg-selected",
        FOCUS_RING,
      )}
      onClick={() => {
        if (blocked) return
        onPress()
      }}
    >
      <ProgramMark program={face.program} label={name} icon={face.icon} size={14} />
      <Icon name="chevron_d" size={10} />
    </button>
  )
}

/** The open menu: one row per program the machine offers, the current one
 *  checked, each blocked row dimmed and described by its reason; then
 *  whatever notes the caller prints under them (a resting note, a
 *  refusal, a failed read). Opens above its trigger on a composer, below
 *  it in a card. */
export function ProgramMenu({
  rows,
  currentId,
  blocked = false,
  placement = "above",
  onChoose,
  children,
}: {
  readonly rows: readonly ConversationProgram[]
  readonly currentId: string
  /** Every row is blocked (a turn runs, a choice is in flight). */
  readonly blocked?: boolean
  readonly placement?: "above" | "below"
  readonly onChoose: (row: ConversationProgram) => void
  readonly children?: ReactNode
}) {
  return (
    <div
      role="menu"
      aria-label="Provider"
      className={cx(
        "absolute left-0 z-[3] w-[300px] rounded-menu bg-surface p-1 shadow-pop",
        placement === "above" ? "bottom-full mb-1" : "top-full mt-1",
      )}
    >
      {rows.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">No programs</div> : null}
      {rows.map((row) => {
        const current = row.id === currentId
        const rowBlocked = !row.available || blocked
        const line = stateLineOf(row)
        const reasonId = `provider-reason-${row.id}`
        return (
          <button
            key={row.id}
            type="button"
            role="menuitemradio"
            aria-checked={current}
            aria-label={row.label}
            aria-disabled={rowBlocked || undefined}
            aria-describedby={line === null ? undefined : reasonId}
            className={cx(
              "flex w-full min-h-7 cursor-pointer items-start gap-2 rounded-row border-0 bg-transparent px-[10px] py-1 text-left text-ui text-ink hover:bg-hover aria-disabled:cursor-not-allowed phone:min-h-11 phone:py-2",
              FOCUS_RING,
            )}
            onClick={() => {
              if (rowBlocked) return
              onChoose(row)
            }}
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
      {children}
    </div>
  )
}

/**
 * The picker a session starts from (AG-03): the same trigger and rows as
 * the conversation's Provider menu, over the context's catalog. It wears
 * the station's declared agent until a program is picked, and the pick is
 * the caller's to carry — nothing here starts anything. The rows are read
 * while the menu is open, exactly as the conversation's are.
 */
export function ProgramPicker({
  contextId,
  agent,
  value,
  onPick,
  load,
  intervalMs,
  timers,
  anchored = true,
}: {
  readonly contextId: string
  /** The station's declared agent — the default. */
  readonly agent: string
  /** The picked program, or null for the default. */
  readonly value: string | null
  readonly onPick: (program: string) => void
  readonly load: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly intervalMs?: number
  readonly timers?: ProgramMenuTimers
  /** Whether the menu hangs from the trigger (the default) or from the
   *  nearest positioned ancestor — a phone's form row, so a 300px menu
   *  opens from the row's left edge rather than off the screen. */
  readonly anchored?: boolean
}) {
  const [open, setOpen] = useState(false)
  const container = useRef<HTMLDivElement | null>(null)
  const availability = useProgramAvailability({
    open,
    active: true,
    key: contextId,
    load,
    ...(intervalMs === undefined ? {} : { intervalMs }),
    ...(timers === undefined ? {} : { timers }),
  })
  useDismiss(
    open,
    (target) => target instanceof Node && (container.current?.contains(target) ?? false),
    () => setOpen(false),
  )
  const currentId = value ?? agent
  const face = faceOfRow(availability.rows, currentId)
  return (
    <div ref={container} className={cx("flex shrink-0 items-center", anchored ? "relative" : "static")} data-start-picker={contextId}>
      <ProgramTrigger face={face} open={open} onPress={() => setOpen((held) => !held)} />
      {open ? (
        <ProgramMenu
          rows={availability.rows}
          currentId={currentId}
          placement="below"
          onChoose={(row) => {
            onPick(row.id)
            setOpen(false)
          }}
        >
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
