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
}

/** Calendar selection belongs to Day and changes only after Save. */
export function CalendarPicker({ selected, choices, busy, error, onToggle, onRefresh, onSync, onSave, onCancel, onSettings }: CalendarPickerProps) {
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
