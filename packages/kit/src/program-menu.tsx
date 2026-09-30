/**
 * The program chooser's shared parts. A program is identified by its MARK
 * (Brian, 2026-09-23: the way T3 Code does it, never by its name — the
 * name is the trigger's tooltip and accessible name, and the row's text),
 * and there is one list of programs wherever one is chosen: the existing
 * conversation's Provider menu (the renderer's `provider-menu.tsx`) and the
 * picker a session starts from (AG-03, `RegionIntake`) both draw the
 * trigger and the rows from here, so they never drift apart.
 *
 * On the phone the rows stand in a bottom sheet (h7: every menu on the
 * phone is one), the same rows at the sheet's 48px; anywhere else they are
 * a popover anchored to the trigger.
 *
 * Rows come from a read (`sessions.programs` for a conversation,
 * `stations.programs` for a session not yet started): each carries where
 * the program stands on the machine — ready, installed, not signed in, not
 * installed, unavailable. Installed rows with no further fact stay one line;
 * refused rows print the daemon's short reason under the name (C8). A row that cannot be chosen
 * is blocked with `aria-disabled`, never `disabled`: it stays in the Tab
 * order and under a finger, so the reason is reachable by keyboard and
 * touch as well as by hover (A6, T3).
 *
 * The read happens only while the menu is open and its surface is active:
 * one immediately, then one five seconds after each settlement, never
 * overlapping. Closing, unmounting, hiding the surface or changing what the
 * rows are for aborts the read and clears its timer, and a late answer is
 * dropped rather than painted.
 *
 * The open menu keeps the overlays' focus contract (`use-dismiss.ts`): a
 * pick or Esc that leaves focus on nothing hands it back to the trigger
 * that opened the menu, so the keyboard never drops to the body inside an
 * intake; a press elsewhere keeps the focus it took.
 */

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import type { ConversationProgram, ConversationProgramsAnswer } from "../../tend/src/handle"
import { cx } from "./cx"
import { Icon, ProgramMark, programNameOf, type ProgramIdentity } from "./icons"
import { SheetFrame } from "./overlays"
import { FOCUS_RING } from "./primitives"
import { useScreen } from "./screen"
import { useDismiss, useRestoreFocus } from "./use-dismiss"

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

/** The line under a row's label: nothing for a ready program or an installed
 *  program without another fact; otherwise the daemon's sentence or state.
 *  Printed as given, never matched on. */
export const stateLineOf = (row: Pick<ConversationProgram, "state" | "reason">): string | null => {
  switch (row.state) {
    case "ready":
      return null
    case "installed":
      return row.reason ?? null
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
  /** True until this key's first read settles. */
  readonly loading: boolean
}

const EMPTY_AVAILABILITY: Availability = { rows: [], currentProgram: null, error: null, loading: true }

export type ProgramAvailability = Availability & {
  /** A switch was accepted: name its program at once, and let no read that
   *  was already in flight overwrite it. */
  readonly accept: (id: string) => void
}

export const useProgramAvailability = (input: {
  readonly open: boolean
  readonly active: boolean
  /** What the rows are for — a session's id, or a station's for a session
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
    setAvailability((held) => ({ ...held, currentProgram: id, error: null, loading: false }))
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
          setAvailability({ rows: answer.programs, currentProgram: answer.currentProgram, error: null, loading: false })
        }
      } catch (failure) {
        if (cancelled.current || read.signal.aborted) return
        if (started === generation.current) {
          setAvailability((held) => ({ ...held, error: reasonOf(failure), loading: false }))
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

/** The field's visible word wherever the picker is a form's field: the
 *  same word the trigger's accessible name and the menu open with, so a
 *  screen reader and a voice command meet one name. */
export const PROVIDER_FIELD_LABEL = "Provider"

/** The trigger: the program's mark and a chevron, in the same 24px box as
 *  the model and effort presses beside it on a composer — on the phone
 *  too. Its name (`Provider: <name>`) and tooltip carry the program's name;
 *  nothing else does. Callers can use a native disabled button for a temporary
 *  unavailable control; otherwise a blocked picker stays focusable with
 *  `aria-disabled`. As a phone form's `row` it is the
 *  whole 44px line — the field's word, the mark, a chevron — the target
 *  every other choice row of the form is (G6), never a chip beside a dead
 *  label. */
export function ProgramTrigger({
  face,
  open,
  blocked = false,
  disabled = false,
  describedBy,
  onPress,
  row = false,
}: {
  readonly face: ProgramIdentity
  readonly open: boolean
  readonly blocked?: boolean
  /** Use the native disabled state when the control should leave the tab order. */
  readonly disabled?: boolean
  /** The id of the visible text saying why the trigger is blocked. */
  readonly describedBy?: string
  readonly onPress: () => void
  readonly row?: boolean
}) {
  const name = programNameOf(face)
  return (
    <button
      type="button"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-label={`${PROVIDER_FIELD_LABEL}: ${name}`}
      disabled={disabled}
      aria-disabled={blocked && !disabled || undefined}
      aria-describedby={blocked ? describedBy : undefined}
      title={name}
      className={cx(
        row
          ? "flex h-11 min-w-0 flex-1 cursor-pointer items-center gap-[10px] border-0 bg-transparent p-0 text-left text-[15px] text-ink aria-disabled:cursor-not-allowed aria-disabled:opacity-50 disabled:cursor-not-allowed disabled:opacity-50"
          : "flex h-6 shrink-0 cursor-pointer items-center gap-[2px] rounded-chip border-0 bg-transparent px-[6px] text-meta text-muted enabled:hover:bg-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50 disabled:cursor-not-allowed disabled:opacity-50",
        open && !row && "bg-selected",
        FOCUS_RING,
      )}
      onClick={() => {
        if (blocked || disabled) return
        onPress()
      }}
    >
      {row ? <span className="w-24 flex-none text-muted">{PROVIDER_FIELD_LABEL}</span> : null}
      <ProgramMark program={face.program} label={name} icon={face.icon} size={14} />
      {row ? (
        <span className="ml-auto text-faint">
          <Icon name="chevron_r" size={14} />
        </span>
      ) : (
        <Icon name="chevron_d" size={10} />
      )}
    </button>
  )
}

/** Where the open menu stands: above its trigger on a composer, below it
 *  in a card, or as the phone's bottom sheet. */
export type ProgramMenuPlacement = "above" | "below" | "sheet"

/** The open menu: one row per program the machine offers, the current one
 *  checked, each blocked row dimmed and described by its reason; then
 *  whatever notes the caller prints under them (a resting note, a
 *  refusal, a failed read). A popover above or below its trigger, or the
 *  phone's sheet — the same rows, at the sheet's size, with the check at
 *  the row's end as the phone's other choice rows have it. */
export function ProgramMenu({
  rows,
  currentId,
  loading = false,
  failed = false,
  blocked = false,
  placement = "above",
  onChoose,
  children,
}: {
  readonly rows: readonly ConversationProgram[]
  readonly currentId: string
  /** The first read is still in flight; an empty result is reported separately. */
  readonly loading?: boolean
  /** A failed read has its own explanation below the rows. */
  readonly failed?: boolean
  /** Every row is blocked (a turn runs, a choice is in flight). */
  readonly blocked?: boolean
  readonly placement?: ProgramMenuPlacement
  readonly onChoose: (row: ConversationProgram) => void
  readonly children?: ReactNode
}) {
  const sheet = placement === "sheet"
  const sharedReasonId = useId()
  const sharedReason = rows.length > 1 && rows[0]?.state === "installed" && rows[0].reason !== undefined &&
    rows.every(row => row.state === "installed" && row.reason === rows[0]!.reason) ? rows[0].reason : null
  /* Leaving with focus on nothing (a chosen row unmounted, Esc from a row)
     hands it back to the trigger that opened the menu; the sheet's frame
     speaks that contract itself. */
  useRestoreFocus(!sheet)
  const empty = rows.length === 0 && !failed ? <div className={sheet ? "px-5 py-3 text-[15px] text-muted" : "px-[10px] py-2 text-ui text-muted"}>{loading ? "Loading programs…" : "No programs"}</div> : null
  const list = rows.map((row) => {
    const current = row.id === currentId
    const rowBlocked = !row.available || blocked
    const line = stateLineOf(row)
    const reasonId = `provider-reason-${row.id}`
    const check = <Icon name="check" size={sheet ? 16 : 12} {...(sheet ? { stroke: 2.2 } : {})} />
    return (
      <button
        key={row.id}
        type="button"
        role="menuitemradio"
        aria-checked={current}
        aria-label={row.label}
        aria-disabled={rowBlocked || undefined}
        aria-describedby={line === null ? undefined : line === sharedReason ? sharedReasonId : reasonId}
        className={cx(
          sheet
            ? "flex min-h-12 w-full cursor-pointer items-start gap-3 border-0 bg-transparent px-5 py-[14px] text-left text-[15px] text-ink active:bg-hover aria-disabled:cursor-not-allowed"
            : "flex min-h-9 w-full cursor-pointer items-start gap-2 rounded-row border-0 bg-transparent px-2 py-1 text-left text-ui text-ink hover:bg-hover aria-disabled:cursor-not-allowed phone:min-h-11 phone:py-2",
          FOCUS_RING,
        )}
        onClick={() => {
          if (rowBlocked) return
          onChoose(row)
        }}
      >
        <span className={cx(sheet ? "mt-[2px] shrink-0" : "mt-[3px] shrink-0", row.available ? "text-ink" : "text-faint")}>
          <ProgramMark program={row.id} label={row.label} icon={row.icon} size={sheet ? 16 : 14} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx("truncate", row.available ? "text-ink" : "text-faint")}>{row.label}</span>
          {line === null || line === sharedReason ? null : (
            <span id={reasonId} className={cx("text-muted [overflow-wrap:anywhere]", sheet ? "text-[13px]" : "text-meta")}>
              {line}
            </span>
          )}
        </span>
        {current ? <span className={cx("mt-[2px] shrink-0", sheet ? "text-ink" : "text-accent")}>{check}</span> : null}
      </button>
    )
  })
  const shared = sharedReason === null ? null : <p id={sharedReasonId} className={cx("m-0 border-t border-line text-meta text-muted", sheet ? "px-5 py-2" : "px-2 py-1.5")}>{sharedReason}</p>
  if (sheet) {
    const frame = (
      <SheetFrame label={PROVIDER_FIELD_LABEL} autoFocus>
        <div className="flex h-10 items-center px-5 text-[13px] text-muted">
          <span className="font-semibold text-ink">{PROVIDER_FIELD_LABEL}</span>
        </div>
        {empty}
        {list}
        {shared}
        {children}
      </SheetFrame>
    )
    /* A bottom sheet is `fixed`; it leaves for the body so no transformed
       or scrolling ancestor (the intake screen's column) holds it
       (ledger 283). */
    return typeof document === "undefined" ? frame : createPortal(frame, document.body)
  }
  return (
    <div
      role="menu"
      aria-label={PROVIDER_FIELD_LABEL}
      className={cx(
        "absolute left-0 z-[3] w-[280px] rounded-menu bg-surface p-1 shadow-pop",
        placement === "above" ? "bottom-full mb-1" : "top-full mt-1",
      )}
    >
      {empty}
      {list}
      {shared}
      {children}
    </div>
  )
}

/**
 * The picker a session starts from (AG-03): the same trigger and rows as
 * the conversation's Provider menu, over the station's catalog. It wears
 * the station's declared agent — by the name and mark the snapshot
 * carries for it, before any read, as a conversation's control wears its
 * glance — until a program is picked, and the pick is the caller's to
 * carry: nothing here starts anything. The rows are read while the menu
 * is open, exactly as the conversation's are.
 */
export function ProgramPicker({
  stationId,
  agent,
  value,
  onPick,
  load,
  intervalMs,
  timers,
  row = false,
  blocked = false,
}: {
  readonly stationId: string
  /** The station's declared agent — the default — with its face. */
  readonly agent: ProgramIdentity
  /** The picked program, or null for the default. */
  readonly value: string | null
  readonly onPick: (program: string) => void
  readonly load: (signal: AbortSignal) => Promise<ConversationProgramsAnswer>
  readonly intervalMs?: number
  readonly timers?: ProgramMenuTimers
  /** A submitted intake keeps the program it sent; its picker cannot change until that answer settles. */
  readonly blocked?: boolean
  /** A phone form's row: the picker is the whole 44px line — the field's
   *  word, the mark, a chevron — as every other choice row of the form. */
  readonly row?: boolean
}) {
  const [open, setOpen] = useState(false)
  useEffect(() => { if (blocked) setOpen(false) }, [blocked])
  const container = useRef<HTMLDivElement | null>(null)
  /* On the phone the rows stand in a bottom sheet, as every menu of the
     intake screen's other rows does (h7); the sheet lives on the body, and
     a press on it or on its scrim is the picker's by use-dismiss's rule. */
  const phone = useScreen().kind === "phone"
  const availability = useProgramAvailability({
    open: open && !blocked,
    active: true,
    key: stationId,
    load,
    ...(intervalMs === undefined ? {} : { intervalMs }),
    ...(timers === undefined ? {} : { timers }),
  })
  useDismiss(
    open && !blocked,
    (target) => target instanceof Node && (container.current?.contains(target) ?? false),
    () => setOpen(false),
  )
  const currentId = value ?? agent.program
  /* The face the trigger wears: the read's row for the current program
     once there is one; before any read, the station's agent as the
     snapshot names it, or a pick by its id alone. */
  const face =
    value === null && availability.rows.every((candidate) => candidate.id !== currentId)
      ? agent
      : faceOfRow(availability.rows, currentId)
  return (
    <div
      ref={container}
      className={cx("relative flex items-center", row ? "mx-4 h-11 border-b border-line" : "shrink-0")}
      data-start-picker={stationId}
    >
      <ProgramTrigger face={face} open={open && !blocked} blocked={blocked} row={row} onPress={() => setOpen((held) => !held)} />
      {open && !blocked ? (
        <ProgramMenu
          rows={availability.rows}
          currentId={currentId}
          loading={availability.loading}
          failed={availability.error !== null}
          placement={phone ? "sheet" : "below"}
          onChoose={(row) => {
            if (blocked) return
            onPick(row.id)
            setOpen(false)
          }}
        >
          {availability.error === null ? null : (
            <p role="status" className={phone ? "m-0 px-5 py-2 text-[13px] text-red" : "m-0 px-2 py-1 text-meta text-red"}>
              {availability.error}
            </p>
          )}
        </ProgramMenu>
      ) : null}
    </div>
  )
}
