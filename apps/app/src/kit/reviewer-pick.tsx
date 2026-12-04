import { useRef, useState } from "react"

import type { Picked } from "../../../../packages/protocol/src/index"
import { NOTHING_PICKED } from "../../../../packages/view/src/safety-setup"
import { fromPress, NOT_STARTED, OPENS_ON_ROUTE, pickedWords, PickerPress, RoutePicker, type PickerHost, type Picks } from "./route-picker"

export function ReviewerPick({ picks, host, chosen, onChoose }: { readonly picks: Picks; readonly host: PickerHost; readonly chosen: Picked | null; readonly onChoose: (picked: Picked) => void }) {
  const [open, setOpen] = useState(false)
  const press = useRef<HTMLButtonElement | null>(null)
  return (
    <div data-reviewer-pick="" className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 text-ui text-ink">{chosen === null ? NOTHING_PICKED : pickedWords(chosen, picks.kind === "read" ? picks.pickable.entries : [])}</span>
      <PickerPress kind="quiet" icon="program" open={open} press={press} onPress={() => setOpen((was) => !was)}>
        {chosen === null ? "Choose what the reviewer runs on" : "Change what the reviewer runs on"}
      </PickerPress>
      {open ? (
        <RoutePicker
          title="What the reviewer runs on"
          titleRow="said by its press"
          anchor={fromPress(press)}
          picks={picks}
          chosen={chosen === null ? null : { kind: "picked", picked: chosen }}
          ladders="none"
          opens={OPENS_ON_ROUTE}
          host={host}
          now={NOT_STARTED}
          onModel={null}
          onChoose={(choice) => {
            if (choice.kind === "picked") onChoose(choice.picked)
            setOpen(false)
          }}
          onSettings={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  )
}
