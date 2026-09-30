import { useEffect, useState } from "react"

import { Plate, Press } from "tend/kit"

import type { DrawnCatchUp, DrawnCatchUpRow } from "./presentation"

const labelFor = (row: DrawnCatchUpRow): string => row.state === "unverified" ? "Check Worker" : row.state === "answered" ? "Answered" : row.state === "held" ? "Held" : "Declined"

const settlementLabel = (row: DrawnCatchUpRow): string =>
  row.initialOutcome === undefined ? labelFor(row) : `${row.initialOutcome === "held" ? "Held" : "Declined"} · default answered`

const answerAccount = (row: DrawnCatchUpRow): string => {
  if (row.escalation === "answered") return `Default accepted by Workers: ${row.answer} · ${row.reason}`
  if (row.state === "answered" || row.state === "unverified") return `Double reported: ${row.answer} · ${row.reason}`
  return row.reason
}

function CatchUpRow({ row, openWorker, stand }: { row: DrawnCatchUpRow; openWorker: (id: string) => void; stand?: (id: string) => void }) {
  const [readingOpen, setReadingOpen] = useState(false)
  return <div data-catch-up-row={row.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-line px-3 py-2 phone:grid-cols-1">
    <button type="button" className="min-w-0 rounded-press border-0 bg-transparent p-0 text-left outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => openWorker(row.workerId)} aria-label={`Open ${row.workerTitle}`}>
      <span className="flex flex-wrap items-baseline gap-x-2 text-note">
        <span className="font-mono text-fact text-muted">{row.timeLabel}</span>
        <span className="font-mono text-fact text-muted">{row.ageLabel}</span>
        <span className="font-semibold text-ink">{row.workerTitle}</span>
        <span className={row.state === "answered" ? "text-green" : "text-warning-text"}>{settlementLabel(row)} · {row.reach}</span>
      </span>
      <span className="block text-row-title text-ink">{row.question || "No question recorded"}</span>
      {row.escalation === "pending" ? <span className="block text-note text-warning-text">Waiting one minute for your answer before the double may offer its small default.</span> : null}
      {row.escalation === "observing" ? <span className="block text-note text-warning-text">The minute has passed. Waiting for current Worker state before offering any default.</span> : null}
      {row.escalation === "sent" ? <span className="block text-note text-warning-text">The double was asked to offer its default only if your input was still unchanged.</span> : null}
      {row.escalation === "suppressed" ? <span className="block text-note text-muted">The default was stopped because you answered or AFK ended.</span> : null}
      {row.escalation === "answered" ? <span className="block text-note text-green">Workers accepted the double's proposed default after the wait.</span> : null}
      <span className="block text-note text-muted">{answerAccount(row)}</span>
      {row.undo === "" ? null : <span className="block text-note text-muted">Undo: {row.undo}</span>}
    </button>
    <div className="flex items-start gap-1 phone:justify-end">
      {row.reading === undefined ? null : <Press kind="quiet" size="sm" className="touch:min-h-11" onClick={() => setReadingOpen(!readingOpen)}>{readingOpen ? "Hide reading" : "Show reading"}</Press>}
      {stand === undefined ? null : <Press kind="quiet" size="sm" className="touch:min-h-11" onClick={() => stand(row.id)}>Stands</Press>}
    </div>
    {readingOpen && row.reading !== undefined ? <div data-double-reading={row.id} className="col-span-2 rounded-press bg-paper-deep px-3 py-2 text-note text-muted phone:col-span-1">
      <span className="font-semibold text-ink">Double's reading</span>
      <p className="whitespace-pre-wrap">{row.reading}</p>
    </div> : null}
  </div>
}

/** Back's review surface: what waits first, then observed answers. The plate
 * opens when fresh rows arrive and never hides an unverified answer as done. */
export function CatchUpView({ catchUp, openWorker, stand, error }: { catchUp: DrawnCatchUp; openWorker: (id: string) => void; stand: (claimId?: string) => void; error: string }) {
  const count = catchUp.waiting.length + catchUp.answered.length
  const [open, setOpen] = useState(true)
  const rowIds = [...catchUp.waiting, ...catchUp.answered].map((row) => row.id).join(":")
  useEffect(() => { if (rowIds !== "") setOpen(true) }, [rowIds])
  if (count === 0 && catchUp.nothingNeeded === 0) return null
  return <section data-catch-up="" className="mt-3">
    <Plate label="Catch up" count={count} open={open} onToggle={() => setOpen(!open)} />
    {open ? <div data-catch-up-open="" className="ml-[22px] overflow-hidden rounded-card border border-line bg-card phone:ml-0">
      {catchUp.waiting.length === 0 ? null : <div data-catch-up-waiting="">
        <div className="px-3 py-2 text-note font-semibold text-warning-text">Waiting for you · {catchUp.waiting.length}</div>
        {catchUp.waiting.map((row) => <CatchUpRow key={row.id} row={row} openWorker={openWorker} />)}
      </div>}
      {catchUp.answered.length === 0 ? null : <div data-catch-up-answered="">
        <div className="flex items-center justify-between px-3 py-2 text-note font-semibold text-green">
          <span>Answered for you · {catchUp.answered.length}</span>
          <Press kind="quiet" size="sm" className="touch:min-h-11" onClick={() => stand()}>All stand</Press>
        </div>
        {catchUp.answered.map((row) => <CatchUpRow key={row.id} row={row} openWorker={openWorker} stand={stand} />)}
      </div>}
      {catchUp.nothingNeeded === 0 ? null : <p className="px-3 py-2 text-note text-muted">{catchUp.nothingNeeded} reported nothing needed</p>}
      {error === "" ? null : <p role="alert" className="px-3 py-2 text-note text-warning-text">{error}</p>}
    </div> : null}
  </section>
}
