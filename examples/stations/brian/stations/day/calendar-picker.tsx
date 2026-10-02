import { useState } from "react"
import { Icon, Press, Refusal } from "tend/kit"

import type { CalendarChoice } from "./calendar/port"

type CalendarPickerProps = {
  readonly selected: readonly string[]
  readonly choices: readonly CalendarChoice[]
  readonly busy: boolean
  readonly error: string
  readonly onToggle: (id: string, selected: boolean) => void
  readonly onRefresh: () => void
  readonly connection?: {
    label: string
    begin: () => Promise<string>
    complete: (redirect: string) => Promise<void>
    open: (url: string) => void
  }
}

/** Day's calendars, a section of Day's settings (DAY-09): the connection, then every calendar it reads with a box each — a box takes effect as it is ticked. */
export function CalendarPicker({ selected, choices, busy, error, onToggle, onRefresh, connection }: CalendarPickerProps) {
  const [authorizationUrl, setAuthorizationUrl] = useState("")
  const [redirect, setRedirect] = useState("")
  const [authorizationBusy, setAuthorizationBusy] = useState(false)
  const [authorizationStatus, setAuthorizationStatus] = useState("")
  const begin = async () => {
    if (connection === undefined || authorizationBusy) return
    setAuthorizationBusy(true)
    setAuthorizationStatus("")
    setAuthorizationUrl("")
    try {
      const url = await connection.begin()
      setAuthorizationUrl(url)
      connection.open(url)
      setAuthorizationStatus("After consent, copy the complete address from your browser and paste it below.")
    } catch { setAuthorizationStatus("Could not open calendar consent. Check Day's connection on its machine.") }
    finally { setAuthorizationBusy(false) }
  }
  const complete = async () => {
    if (connection === undefined || authorizationBusy || redirect.trim() === "") return
    const pasted = redirect.trim()
    setRedirect("")
    setAuthorizationUrl("")
    setAuthorizationBusy(true)
    setAuthorizationStatus("")
    try {
      await connection.complete(pasted)
      setAuthorizationStatus(`${connection.label} connected. Choose the calendars Day should show.`)
      onRefresh()
    } catch { setAuthorizationStatus("Could not finish calendar consent. Begin again if the redirect expired.") }
    finally { setAuthorizationBusy(false) }
  }
  const available = new Set(choices.map((choice) => choice.id))
  const rows = [...choices, ...selected.filter((id) => !available.has(id)).map((id) => ({ id, label: `${id} · unavailable` }))]
  return (
    <section aria-label="Calendars" data-calendar-picker="" className="mx-auto mt-3 w-full max-w-[820px] rounded-card border border-line bg-card pb-2 text-ink">
      <div className="flex min-h-9 flex-wrap items-center gap-2 px-3 pt-1">
        <Icon name="clock" size={13} className="text-muted" />
        <h3 className="m-0 min-w-0 flex-1 text-row-title font-semibold">Calendars</h3>
        <Press kind="ghost" size="sm" icon="refresh" busy={busy} onClick={onRefresh}>Reload list</Press>
      </div>
      <div className="px-3"><Refusal text={error} /></div>
      {connection === undefined ? null : <div data-calendar-connection="" className="mx-3 mt-1 rounded-card border border-line bg-paper-deep p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 text-row-title font-medium">Connect {connection.label}</span>
          <Press kind="quiet" size="sm" icon="external" busy={authorizationBusy} onClick={() => { void begin() }}>Open consent</Press>
          {authorizationUrl === "" ? null : <a className="text-note underline" href={authorizationUrl} target="_blank" rel="noreferrer">Open consent link</a>}
        </div>
        <label className="mt-2 block text-note text-muted" htmlFor="day-calendar-redirect">Complete browser redirect URL</label>
        <textarea id="day-calendar-redirect" className="mt-1 w-full rounded-press border border-line bg-card p-2 text-note text-ink" rows={2}
          value={redirect} maxLength={16_384} autoComplete="off" spellCheck={false}
          onChange={(event) => setRedirect(event.currentTarget.value)} />
        <div className="flex justify-end"><Press kind="quiet" size="sm" icon="check" busy={authorizationBusy} disabled={redirect.trim() === ""} onClick={() => { void complete() }}>Finish connection</Press></div>
        <p role="status" className="m-0 text-note text-muted">{authorizationStatus}</p>
      </div>}
      {error === "" && rows.length === 0 ? <p className="m-0 px-3 py-2 text-note text-muted">No readable calendars found for this connection.</p> : null}
      <div role="group" aria-label="Calendars to show on Day" className="mt-1 grid gap-1 px-1 sm:grid-cols-2">
        {rows.map((choice) => <label key={choice.id} className="flex min-h-9 min-w-0 items-center gap-2 rounded-press px-2 text-row-title hover:bg-hover">
          <input type="checkbox" checked={selected.includes(choice.id)} onChange={(event) => onToggle(choice.id, event.currentTarget.checked)} />
          <span className="min-w-0 truncate">{choice.label}</span>
        </label>)}
      </div>
    </section>
  )
}
