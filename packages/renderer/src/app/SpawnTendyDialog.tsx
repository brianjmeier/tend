import { useRef, useState } from "react"

import { Intake, IntakeChoice, IntakeField, IntakeText, Press, refusalOf, useOverlayFocus } from "../../../kit/src/index"
import type { Choice } from "../../../gardens/src/index"

export function SpawnTendyDialog({
  garden,
  roles,
  onStart,
  onCancel,
}: {
  readonly garden: string
  readonly roles: readonly Choice[]
  readonly onStart: (role: string, name: string) => Promise<void>
  readonly onCancel: () => void
}) {
  const [chosen, setChosen] = useState<string | null>(roles[0]?.value ?? null)
  const role = roles.find((each) => each.value === chosen) ?? roles[0] ?? null
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, { into: "textarea" })
  const purpose = name.trim()
  const start = () => {
    if (busy || role === null || purpose === "") return
    setBusy(true)
    setRefusal(null)
    onStart(role.value, purpose).catch((error: unknown) => {
      setRefusal(refusalOf(error))
      setBusy(false)
    })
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
          {...(refusal === null ? {} : { refusal })}
          onSubmit={start}
          foot={
            <Press kind="ghost" size="sm" icon="x" onClick={cancel}>
              Cancel
            </Press>
          }
        >
          <IntakeField label="Role">
            {role === null ? (
              <span className="text-meta text-muted">{garden} offers no role a Tendy can be started in.</span>
            ) : (
              <IntakeChoice value={role.label} icon="users" options={roles} onChoose={setChosen} />
            )}
          </IntakeField>
          <IntakeField label="What it is for">
            <IntakeText value={name} placeholder="Add the missing test on the products endpoint" onInput={setName} />
          </IntakeField>
        </Intake>
      </div>
    </div>
  )
}
