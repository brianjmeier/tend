import { useEffect, useRef, useState } from "react"

import type { Picked, RoleId } from "../../../../packages/protocol/src/index"
import type { Choice } from "../../../../packages/view/src/index"
import { cx, Icon } from "../kit/icons"
import { ALWAYS_RETURNS_FOCUS, Intake, IntakeChoice, IntakeField, IntakeLine, IntakeOneLine, IntakeText, useOverlayFocus } from "../kit/intake"
import { FOCUS_RING, Press, pressClass } from "../kit/primitives"
import { OPENS_ON_ROUTE, pickedWords, RoutePicker, type PickerHost, type Picks, type RouteChoice } from "../kit/route-picker"

export type Spawned = { readonly kind: "started" } | { readonly kind: "refused"; readonly why: string }

export type ReadPicks = (role: RoleId, machine: string) => Promise<Picks>

const PICKER_TITLE = "What the new Tendy runs on"

const READING: Picks = { kind: "reading" }

const kept = (was: RouteChoice | null, picks: Picks): RouteChoice | null => {
  if (picks.kind !== "read") return null
  const on = picks.pickable.entries.filter((entry) => entry.on)
  if (was !== null && was.kind === "picked" && on.some((entry) => entry.name === was.picked.program)) return was
  return picks.pickable.ladders.length > 0 ? { kind: "garden" } : null
}

const choiceWords = (choice: RouteChoice | null, picks: Picks): string => {
  if (picks.kind === "reading") return "Reading…"
  if (choice === null) return "Choose a program"
  if (choice.kind === "picked") return pickedWords(choice.picked, picks.kind === "read" ? picks.pickable.entries : [])
  return choice.kind === "garden" ? "The garden's ladder" : choice.ladder
}

const routeOf = (choice: RouteChoice | null): Picked | null => (choice !== null && choice.kind === "picked" ? choice.picked : null)

export function SpawnTendyDialog({
  garden,
  roles,
  machines,
  machine,
  readPicks,
  host,
  onSettings,
  onStart,
  onCancel,
}: {
  readonly garden: string
  readonly roles: readonly Choice<RoleId>[]
  readonly machines: readonly Choice<string>[]
  readonly machine: string
  readonly readPicks: ReadPicks
  readonly host: PickerHost
  readonly onSettings: () => void
  readonly onStart: (role: RoleId, name: string | null, brief: string, machine: string, route: Picked | null) => Promise<Spawned>
  readonly onCancel: () => void
}) {
  const [chosen, setChosen] = useState<RoleId | null>(roles[0]?.value ?? null)
  const role = roles.find((each) => each.value === chosen) ?? roles[0] ?? null
  const [on, setOn] = useState(machine)
  const place = machines.find((each) => each.value === on) ?? null
  const [name, setName] = useState("")
  const [brief, setBrief] = useState("")
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const [picks, setPicks] = useState<Picks>(READING)
  const [choice, setChoice] = useState<RouteChoice | null>(null)
  const [picking, setPicking] = useState(false)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, "textarea", ALWAYS_RETURNS_FOCUS)
  const purpose = brief.trim()
  const asking = role?.value ?? null
  useEffect(() => {
    if (asking === null) return
    let current = true
    setPicks(READING)
    void readPicks(asking, on).then((read) => {
      if (!current) return
      setPicks(read)
      setChoice((was) => kept(was, read))
    })
    return () => {
      current = false
    }
  }, [asking, on, readPicks])
  const start = async () => {
    if (busy || role === null || purpose === "" || choice === null) return
    setBusy(true)
    setRefusal(null)
    const spawned = await onStart(role.value, name.trim() === "" ? null : name, purpose, on, routeOf(choice))
    if (spawned.kind === "started") return
    setRefusal(spawned.why)
    setBusy(false)
  }
  const cancel = () => {
    if (!busy) onCancel()
  }
  const words = choiceWords(choice, picks)
  return (
    <div
      ref={root}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={cancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          cancel()
          return
        }
        trap(event)
      }}
    >
      <div onClick={(event) => event.stopPropagation()}>
        <Intake
          title={`Spawn a Tendy in ${garden}`}
          submitLabel="Spawn"
          submitIcon="plus"
          hint="start"
          canSubmit={role !== null && purpose !== "" && choice !== null}
          busy={busy}
          refusal={refusal}
          onSubmit={() => void start()}
          foot={
            <Press kind="ghost" icon="x" onClick={cancel}>
              Cancel
            </Press>
          }
        >
          <IntakeLine label="Role">
            {role === null ? (
              <span className="text-meta text-muted">No role can be given to a new Tendy.</span>
            ) : (
              <IntakeChoice value={role.label} icon="users" options={roles} onChoose={setChosen} />
            )}
          </IntakeLine>
          {machines.length > 1 ? (
            <IntakeLine label="Machine">
              <IntakeChoice value={place === null ? on : place.label} icon="machine" options={machines} onChoose={setOn} />
            </IntakeLine>
          ) : null}
          {role === null ? null : (
            <IntakeLine label="Runs on">
              <div className="relative">
                <button
                  type="button"
                  aria-label={`Runs on: ${words}`}
                  aria-haspopup="dialog"
                  aria-expanded={picking}
                  disabled={picks.kind === "reading"}
                  className={cx(pressClass("quiet"), "w-full max-w-full", picking && "bg-selected", FOCUS_RING)}
                  onClick={() => setPicking((was) => !was)}
                >
                  <Icon name="program" size={14} />
                  <span className="truncate">{words}</span>
                </button>
                {picking ? (
                  <RoutePicker
                    title={PICKER_TITLE}
                    picks={picks}
                    chosen={choice}
                    ladders="garden"
                    opens={OPENS_ON_ROUTE}
                    host={host}
                    working={false}
                    onChoose={(next) => {
                      setChoice(next)
                      setPicking(false)
                    }}
                    onSettings={onSettings}
                    onClose={() => setPicking(false)}
                  />
                ) : null}
              </div>
              {picks.kind === "refused" ? <span className="text-meta text-red">{picks.why}</span> : null}
              {picks.kind === "read" && choice === null ? <span className="text-meta text-muted">No ladder serves this role here: pick a program for it to run on.</span> : null}
            </IntakeLine>
          )}
          <IntakeField label="Name">
            <IntakeOneLine value={name} placeholder="Left empty, Tend picks a name" onInput={setName} />
          </IntakeField>
          <IntakeField label="What it is for">
            <IntakeText value={brief} placeholder="Add the missing test on the products endpoint" onInput={setBrief} />
          </IntakeField>
        </Intake>
      </div>
    </div>
  )
}
