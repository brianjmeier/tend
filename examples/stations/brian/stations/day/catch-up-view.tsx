import { useEffect, useState } from "react"

import { ContextMenu, IconButton, type MenuEntry, type MenuItem, Plate, Press } from "tend/kit"

import type { DrawnCatchUp, DrawnCatchUpRow, DrawnCatchUpWindow, Hop } from "./presentation"

type At = { readonly x: number; readonly y: number }

/** Brian, 2026-10-01: a provisional choice and a ticket set aside are marked like an answer. */
const RECORDED_LABELS: Readonly<Partial<Record<DrawnCatchUpRow["state"], string>>> = { provisional: "Provisional", folded: "Folded", "not needed": "Not needed" }

const settlementLabel = (row: DrawnCatchUpRow): string => {
  const recorded = RECORDED_LABELS[row.state]
  if (recorded !== undefined) return recorded
  if (row.initialOutcome === undefined) return "Answered"
  return `${row.initialOutcome === "held" ? "Held" : "Declined"} · default answered`
}

const answerAccount = (row: DrawnCatchUpRow): string => {
  if (row.escalation === "answered") return `Default accepted by Workers: ${row.answer} · ${row.reason}`
  return `Double reported: ${row.answer} · ${row.reason}`
}

const hopEntryOf = (hop: Hop, open: (hop: Hop) => void): MenuItem =>
  hop.reason === undefined ? { label: hop.label, onSelect: () => open(hop) } : { label: hop.label, disabled: true, title: hop.reason }

/** One answer given while he was away: Stands ✓ and Change ✎ as glyphs, the reading and every agent on it in ⋯ (needs-you rulings). */
function CatchUpRow({ row, openHop, stand, change }: { row: DrawnCatchUpRow; openHop: (hop: Hop) => void; stand: (id: string) => void; change: (row: DrawnCatchUpRow) => void }) {
  const [readingOpen, setReadingOpen] = useState(false)
  const [moreAt, setMoreAt] = useState<At | null>(null)
  const others = row.hop?.others ?? []
  const menu: MenuEntry[] = [
    ...(row.reading === undefined ? [] : [{ label: readingOpen ? "Hide the reading" : "Show the reading", onSelect: () => setReadingOpen(!readingOpen) }]),
    ...others.map((hop) => hopEntryOf(hop, openHop)),
  ]
  const lead = row.hop?.lead
  return <div data-catch-up-row={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-line px-3 py-2 phone:grid-cols-1">
    <button type="button" className="min-w-0 rounded-press border-0 bg-transparent p-0 text-left outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => { if (lead !== undefined) openHop({ ...lead, compose: "" }) }} aria-label={`Open ${row.workerTitle}`}>
      <span className="flex flex-wrap items-baseline gap-x-2 text-note">
        <span className="text-note tabular-nums text-muted">{row.timeLabel}</span>
        <span className="text-note tabular-nums text-muted">{row.ageLabel}</span>
        <span className="font-semibold text-ink">{row.workerTitle}</span>
        <span className="text-green">{settlementLabel(row)} · {row.reach}</span>
      </span>
      <span className="block text-row-title text-ink">{row.question || "No question recorded"}</span>
      <span className="block text-note text-muted">{answerAccount(row)}</span>
      {row.undo === "" ? null : <span className="block text-note text-muted">Undo: {row.undo}</span>}
    </button>
    <div className="flex items-start gap-1 phone:justify-end">
      <IconButton name="check" label="Stands" size={13} box={24} onClick={() => stand(row.id)} />
      <IconButton name="pencil" label="Change" size={13} box={24} {...(row.change?.reason === undefined ? {} : { disabled: true, reason: row.change.reason })} onClick={() => change(row)} />
      {menu.length === 0 ? null : <IconButton name="dots" label="More" size={13} box={24} tone="faint" active={moreAt !== null} onClick={(event) => setMoreAt({ x: event.clientX, y: event.clientY })} />}
    </div>
    {readingOpen && row.reading !== undefined ? <div data-double-reading={row.id} className="col-span-2 rounded-press bg-paper-deep px-3 py-2 text-note text-muted phone:col-span-1">
      <span className="font-semibold text-ink">Double's reading</span>
      <p className="whitespace-pre-wrap">{row.reading}</p>
    </div> : null}
    <ContextMenu items={menu} at={moreAt} label={`More on ${row.workerTitle}`} onClose={() => setMoreAt(null)} />
  </div>
}

const NO_WINDOW: DrawnCatchUpWindow = { id: "", spanLabel: "", from: 0 }

/** Back's review surface (needs-you rulings): what the doubles answered, one list per AFK window, each answer staying until it Stands or is Changed. A question still waiting on Brian stands on its worker's row in Needs you, not here. */
export function CatchUpView({ catchUp, openHop, stand, change, error }: { catchUp: DrawnCatchUp; openHop: (hop: Hop) => void; stand: (claimId?: string) => void; change: (row: DrawnCatchUpRow) => void; error: string }) {
  const count = catchUp.answered.length
  const [open, setOpen] = useState(true)
  const rowIds = catchUp.answered.map((row) => row.id).join(":")
  useEffect(() => { if (rowIds !== "") setOpen(true) }, [rowIds])
  if (count === 0 && catchUp.nothingNeeded === 0) return null
  const windows = catchUp.windows ?? [NO_WINDOW]
  const rowsOf = (window: DrawnCatchUpWindow): DrawnCatchUpRow[] => catchUp.answered.filter((row) => window.id === "" || row.window === window.id)
  return <section data-catch-up="" className="mt-3">
    <Plate label="Catch up" count={count} open={open} onToggle={() => setOpen(!open)} />
    {open ? <div data-catch-up-open="" className="ml-[22px] overflow-hidden rounded-card border border-line bg-card phone:ml-0">
      {count === 0 ? null : <div data-catch-up-answered="">
        <div className="flex items-center justify-between px-3 py-2 text-note font-semibold text-green">
          <span>Answered for you · {count}</span>
          <Press kind="quiet" size="sm" icon="check" className="touch:min-h-11" onClick={() => stand()}>All stand</Press>
        </div>
        {windows.map((window) => {
          const rows = rowsOf(window)
          if (rows.length === 0) return null
          return <div key={window.id} data-catch-up-window={window.id}>
            {window.spanLabel === "" ? null : <div className="px-3 pt-2 text-note tabular-nums text-muted">{window.spanLabel}</div>}
            {rows.map((row) => <CatchUpRow key={row.id} row={row} openHop={openHop} stand={stand} change={change} />)}
          </div>
        })}
      </div>}
      {catchUp.nothingNeeded === 0 ? null : <p className="px-3 py-2 text-note text-muted">{catchUp.nothingNeeded} reported nothing needed</p>}
      {error === "" ? null : <p role="alert" className="px-3 py-2 text-note text-warning-text">{error}</p>}
    </div> : null}
  </section>
}
