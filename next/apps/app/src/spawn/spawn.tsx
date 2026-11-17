import { useRef, useState } from "react"

import type { RoleId } from "../../../../packages/protocol/src/index"
import type { Choice } from "../../../../packages/view/src/index"
import { ALWAYS_RETURNS_FOCUS, Intake, IntakeChoice, IntakeField, IntakeLine, IntakeOneLine, IntakeText, useOverlayFocus } from "../kit/intake"
import { Press } from "../kit/primitives"

export type Spawned = { readonly kind: "started" } | { readonly kind: "refused"; readonly why: string }

export function SpawnTendyDialog({
  garden,
  roles,
  machines,
  machine,
  onStart,
  onCancel,
}: {
  readonly garden: string
  readonly roles: readonly Choice<RoleId>[]
  readonly machines: readonly Choice<string>[]
  readonly machine: string
  readonly onStart: (role: RoleId, name: string | null, brief: string, machine: string) => Promise<Spawned>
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
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, "textarea", ALWAYS_RETURNS_FOCUS)
  const purpose = brief.trim()
  const start = async () => {
    if (busy || role === null || purpose === "") return
    setBusy(true)
    setRefusal(null)
    const spawned = await onStart(role.value, name.trim() === "" ? null : name, purpose, on)
    if (spawned.kind === "started") return
    setRefusal(spawned.why)
    setBusy(false)
  }
  const cancel = () => {
    if (!busy) onCancel()
  }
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
          canSubmit={role !== null && purpose !== ""}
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
            <IntakeLine label="Runs on">
              <IntakeChoice value={place === null ? on : place.label} icon="machine" options={machines} onChoose={setOn} />
            </IntakeLine>
          ) : null}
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
