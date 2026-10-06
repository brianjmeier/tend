import { useEffect, useRef, useState } from "react"
import { Icon, Press, Refusal, useScreen, useTimers } from "tend/kit"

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
    completion?: "poll" | "paste"
    begin: () => Promise<{ url: string; attempt?: string; completion: "poll" | "paste" }>
    complete: (value: string) => Promise<boolean>
    open: (url: string) => void
  }
}

/** Day's calendars, a section of Day's settings (DAY-09): the connection, then every calendar it reads with a box each — a box takes effect as it is ticked. */
export function CalendarPicker({ selected, choices, busy, error, onToggle, onRefresh, connection }: CalendarPickerProps) {
  const timers = useTimers()
  const phone = useScreen().kind === "phone"
  const submitting = useRef(false)
  const [authorizationUrl, setAuthorizationUrl] = useState("")
  const [redirect, setRedirect] = useState("")
  const [authorizationBusy, setAuthorizationBusy] = useState(false)
  const [authorizationStatus, setAuthorizationStatus] = useState("")
  const [authorizationAttempt, setAuthorizationAttempt] = useState("")
  const [authorizationCompletion, setAuthorizationCompletion] = useState<"poll" | "paste">(connection?.completion ?? "paste")
  const pollGeneration = useRef(0)
  const cancelPollDelay = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => { pollGeneration.current += 1; submitting.current = false; cancelPollDelay.current?.() }, [connection?.label, connection?.completion])
  const wait = (milliseconds: number) => new Promise<void>((resolve) => {
    const finish = () => { cancelPollDelay.current = undefined; resolve() }
    const timer = timers.setTimeout(finish, milliseconds)
    cancelPollDelay.current = () => { timers.clearTimeout(timer); finish() }
  })
  const pollForConnection = async (attempt: string, generation: number) => {
    const active = connection
    if (active === undefined) return
    const deadline = timers.now() + 5 * 60_000
    while (generation === pollGeneration.current && timers.now() < deadline) {
      await wait(1_000)
      if (generation !== pollGeneration.current) return
      try {
        const connected = await active.complete(attempt)
        if (generation !== pollGeneration.current) return
        if (connected) {
          setAuthorizationAttempt("")
          setAuthorizationStatus(`${active.label} connected. Choose the calendars Day should show.`)
          onRefresh()
          return
        }
      } catch (failure) {
        if (generation !== pollGeneration.current) return
        setAuthorizationAttempt("")
        setAuthorizationStatus(failure instanceof Error ? failure.message : "Could not check the Zapier connection. Check the connection before reopening consent.")
        return
      }
    }
    if (generation === pollGeneration.current) {
      setAuthorizationAttempt("")
      setAuthorizationStatus("This connection link expired. Begin again to connect Google Calendar.")
    }
  }
  const begin = async () => {
    if (connection === undefined || submitting.current) return
    const generation = ++pollGeneration.current
    submitting.current = true
    cancelPollDelay.current?.()
    setAuthorizationAttempt("")
    setAuthorizationBusy(true)
    setAuthorizationStatus("")
    setAuthorizationUrl("")
    try {
      const flow = await connection.begin()
      if (generation !== pollGeneration.current) return
      if (flow.url === "" || (flow.completion === "poll" && !flow.attempt)) throw new Error("Day returned an incomplete connection attempt. Open consent again.")
      setAuthorizationUrl(flow.url)
      setAuthorizationCompletion(flow.completion)
      connection.open(flow.url)
      if (flow.completion === "poll" && flow.attempt !== undefined) {
        setAuthorizationAttempt(flow.attempt)
        setAuthorizationStatus("Finish connecting Google Calendar in the browser. Day will notice when it is done.")
        void pollForConnection(flow.attempt, generation)
      } else setAuthorizationStatus("After consent, copy the complete address from your browser and paste it below.")
    } catch (failure) {
      if (generation !== pollGeneration.current) return
      setAuthorizationStatus(failure instanceof Error ? failure.message : "Sign in to Zapier on Day's machine first.")
    } finally { if (generation === pollGeneration.current) { submitting.current = false; setAuthorizationBusy(false) } }
  }
  const complete = async () => {
    if (connection === undefined || submitting.current || redirect.trim() === "") return
    const generation = pollGeneration.current
    submitting.current = true
    const pasted = redirect.trim()
    setRedirect("")
    setAuthorizationUrl("")
    setAuthorizationBusy(true)
    setAuthorizationStatus("")
    try {
      const connected = await connection.complete(pasted)
      if (generation !== pollGeneration.current) return
      if (connected) {
        setAuthorizationStatus(`${connection.label} connected. Choose the calendars Day should show.`)
        onRefresh()
      }
    } catch (failure) { if (generation === pollGeneration.current) setAuthorizationStatus(failure instanceof Error ? failure.message : "Could not finish calendar consent.") }
    finally { if (generation === pollGeneration.current) { submitting.current = false; setAuthorizationBusy(false) } }
  }
  const available = new Set(choices.map((choice) => choice.id))
  const rows = [...choices, ...selected.filter((id) => !available.has(id)).map((id) => ({ id, label: `${id} · unavailable` }))]
  return (
    <section aria-label="Calendars" data-calendar-picker="" className="mx-auto mt-3 w-full max-w-[820px] rounded-card border border-line bg-card pb-2 text-ink">
      <div className="flex min-h-9 flex-wrap items-center gap-2 px-3 pt-1">
        <Icon name="clock" size={13} className="text-muted" />
        <h3 className="m-0 min-w-0 flex-1 text-row-title font-semibold">Calendars</h3>
        <Press kind="ghost" size={phone ? "touch" : "sm"} icon="refresh" busy={busy} onClick={onRefresh}>Reload list</Press>
      </div>
      <div className="px-3"><Refusal text={error} /></div>
      {connection === undefined ? null : <div data-calendar-connection="" className="mx-3 mt-1 rounded-card border border-line bg-paper-deep p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 flex-1 text-row-title font-medium">Connect {connection.label}</span>
          <Press kind="quiet" size={phone ? "touch" : "sm"} icon="external" busy={authorizationBusy} onClick={() => { void begin() }}>{authorizationCompletion === "poll" ? "Connect Google Calendar" : "Open consent"}</Press>
        </div>
        <p className="m-0 mt-1 text-note text-muted">{authorizationCompletion === "poll" ? "Consent opens in your browser. Day checks for completion automatically." : "Consent opens in your browser. Paste the final address here to finish."}</p>
        {authorizationCompletion === "paste" ? <>
          {authorizationUrl === "" ? null : <a className="text-note underline" href={authorizationUrl} target="_blank" rel="noreferrer">Open consent link</a>}
          <label className="mt-2 block text-note text-muted" htmlFor="day-calendar-redirect">Complete browser redirect URL</label>
          <textarea id="day-calendar-redirect" className="mt-1 w-full rounded-press border border-line bg-card p-2 text-note text-ink phone:text-base phone:min-h-11" rows={2} value={redirect} maxLength={16_384} autoComplete="off" spellCheck={false} onChange={(event) => setRedirect(event.currentTarget.value)} />
          <div className="flex justify-end"><Press kind="quiet" size={phone ? "touch" : "sm"} icon="check" busy={authorizationBusy} disabled={redirect.trim() === ""} onClick={() => { void complete() }}>Finish connection</Press></div>
        </> : authorizationAttempt === "" ? null : <p className="m-0 py-2 text-note text-muted">Waiting for browser consent…</p>}
        <p role="status" className="m-0 text-note text-muted">{authorizationStatus}</p>
      </div>}
      {error === "" && rows.length === 0 ? <p className="m-0 px-3 py-2 text-note text-muted">No readable calendars found for this connection.</p> : null}
      <div role="group" aria-label="Calendars to show on Day" className="mt-1 grid gap-1 px-1 sm:grid-cols-2">
        {rows.map((choice) => <label key={choice.id} className="flex min-h-9 phone:min-h-11 min-w-0 items-center gap-2 rounded-press px-2 text-row-title hover:bg-hover">
          <input type="checkbox" checked={selected.includes(choice.id)} onChange={(event) => onToggle(choice.id, event.currentTarget.checked)} />
          <span className="min-w-0 truncate">{choice.label}</span>
        </label>)}
      </div>
    </section>
  )
}
