import { useState } from "react"
import { Press, Refusal } from "tend/kit"

import type { CalendarChoice } from "./calendar/port"

type CalendarPickerProps = {
  readonly selected: readonly string[]
  readonly choices: readonly CalendarChoice[]
  readonly busy: boolean
  readonly error: string
  readonly onToggle: (id: string, selected: boolean) => void
  readonly onRefresh: () => void
  readonly onSync: () => void
  readonly onSave: () => void
  readonly onCancel: () => void
  readonly onSettings: () => void
  readonly connection?: {
    label: string
    begin: () => Promise<string>
    complete: (redirect: string) => Promise<void>
    open: (url: string) => void
  }
}

/** Calendar selection belongs to Day and changes only after Save. */
export function CalendarPicker({ selected, choices, busy, error, onToggle, onRefresh, onSync, onSave, onCancel, onSettings, connection }: CalendarPickerProps) {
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
    } catch { setAuthorizationStatus("Could not open calendar consent. Try again or check Day's connection on its machine.") }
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
    <section aria-label="Choose calendars" data-calendar-picker="" className="mx-2 rounded-card border border-line bg-card p-3 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-row-title font-semibold">Calendars on Day</h2>
          <p className="text-note text-muted">Choose the calendars whose meetings should appear on your clock.</p>
        </div>
        <Press kind="quiet" size="sm" disabled={busy} onClick={onRefresh}>Reload calendar list</Press>
      </div>
      <Refusal text={error} />
      {connection === undefined ? null : <div className="mt-3 rounded-card border border-line bg-paper-deep p-3">
        <h3 className="text-row-title font-semibold">Connect {connection.label}</h3>
        <p className="text-note text-muted">Consent opens in your browser. The connection stays on Day's machine. A localhost page that cannot load after consent is expected; copy its full address.</p>
        <Press kind="quiet" size="sm" disabled={authorizationBusy} onClick={() => { void begin() }}>Open consent</Press>
        {authorizationUrl === "" ? null : <a className="ml-2 text-note underline" href={authorizationUrl} target="_blank" rel="noreferrer">Open consent link</a>}
        <label className="mt-2 block text-note" htmlFor="day-calendar-redirect">Complete browser redirect URL</label>
        <textarea id="day-calendar-redirect" className="mt-1 w-full rounded-press border border-line bg-card p-2 text-note text-ink" rows={2}
          value={redirect} maxLength={16_384} autoComplete="off" spellCheck={false} disabled={authorizationBusy}
          onChange={(event) => setRedirect(event.currentTarget.value)} />
        <div className="flex justify-end"><Press kind="quiet" size="sm" disabled={authorizationBusy || redirect.trim() === ""} onClick={() => { void complete() }}>Finish connection</Press></div>
        <p role="status" className="text-note text-muted">{authorizationStatus}</p>
      </div>}
      {error === "" && rows.length === 0 ? <p className="py-3 text-note text-muted">No readable calendars found for this connection.</p> : null}
      <div role="group" aria-label="Calendars to show on Day" className="mt-3 grid gap-1 sm:grid-cols-2">
        {rows.map((choice) => <label key={choice.id} className="flex min-w-0 items-center gap-2 rounded-press px-2 py-2 text-row-title hover:bg-hover">
          <input type="checkbox" checked={selected.includes(choice.id)} disabled={busy} onChange={(event) => onToggle(choice.id, event.currentTarget.checked)} />
          <span className="min-w-0 truncate">{choice.label}</span>
        </label>)}
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-line pt-3">
        <Press kind="quiet" size="sm" onClick={onSettings}>Day settings</Press>
        <Press kind="quiet" size="sm" disabled={busy} onClick={onSync}>Sync saved calendars</Press>
        <Press kind="quiet" size="sm" onClick={onCancel}>Cancel</Press>
        <Press kind="primary" size="sm" busy={busy} disabled={busy} onClick={onSave}>Save calendars</Press>
      </div>
    </section>
  )
}
