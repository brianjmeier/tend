import { useState } from "react"

import type { Picked } from "../../../../packages/protocol/src/index"
import { NOTHING_PICKED } from "../../../../packages/view/src/safety-setup"
import { fromPress } from "./dropdown"
import { entriesOf, NOT_STARTED, OPENS_ON_ROUTE, pickedWords, PickerPress, RoutePicker, type PickerHost, type Picks } from "./route-picker"

export function ReviewerPick({ picks, host, chosen, onChoose }: { readonly picks: Picks; readonly host: PickerHost; readonly chosen: Picked | null; readonly onChoose: (picked: Picked) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-reviewer-pick="" className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 text-row-title text-ink">{chosen === null ? NOTHING_PICKED : pickedWords(chosen, entriesOf(picks))}</span>
      <RoutePicker
          title="What the reviewer runs on"
          titleRow="said by its press"
          from={fromPress(
            <PickerPress kind="quiet" icon="program">
              {chosen === null ? "Choose what the reviewer runs on" : "Change what the reviewer runs on"}
            </PickerPress>,
          )}
          open={open}
          onOpenChange={setOpen}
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
        />
    </div>
  )
}
