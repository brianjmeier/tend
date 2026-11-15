import { useState } from "react"

import { Segmented, type SegmentedOption } from "../kit/segmented"
import type { Appearance, Appearances } from "./appearance"
import { SECTION_BODY } from "./row"

const APPEARANCE_OPTIONS: readonly SegmentedOption<Appearance>[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
]

export function AppearanceSection({ appearance }: { readonly appearance: Appearances }) {
  const [chosen, setChosen] = useState<Appearance>(() => appearance.chosen())
  return (
    <div className={`flex ${SECTION_BODY}`}>
      <Segmented
        label="Appearance"
        value={chosen}
        options={APPEARANCE_OPTIONS}
        onChange={(next) => {
          appearance.choose(next)
          setChosen(next)
        }}
      />
    </div>
  )
}
