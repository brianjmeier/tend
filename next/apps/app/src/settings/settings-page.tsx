import { useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import { HOME_NAME } from "../../../../packages/view/src/fill"
import { cx } from "../kit/icons"
import { FOCUS_RING } from "../kit/primitives"
import type { Appearances } from "./appearance"
import { AppearanceSection } from "./appearance-section"
import { HomeSettings, useHomeSettings } from "./declared"

type Section = "appearance" | "home"

const SECTIONS: readonly (readonly [Section, string])[] = [
  ["appearance", "Appearance"],
  ["home", HOME_NAME],
]

const SETTINGS_MEASURE_PX = 560

export function SettingsPage({ client, home, appearance }: { readonly client: Client; readonly home: TendyId; readonly appearance: Appearances }) {
  const [section, setSection] = useState<Section>("appearance")
  const homeSettings = useHomeSettings(client, home)
  const label = SECTIONS.find(([id]) => id === section)![1]
  return (
    <>
      <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-page-header="">
        <div className="min-w-0">
          <div data-page-title="" className="truncate text-pane-title font-semibold text-ink">
            Settings
          </div>
          <div className="flex items-center gap-[6px] truncate text-meta text-muted">
            <span className="truncate">{label}</span>
          </div>
        </div>
        <span className="flex-1" />
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[200px_1fr]">
        <nav aria-label="Settings sections" className="border-r border-line bg-paper p-2">
          {SECTIONS.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              className={cx(
                "flex h-7 w-full cursor-pointer items-center rounded-press border-0 px-[10px] text-left text-ui",
                section === id ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
                FOCUS_RING,
              )}
              onClick={() => setSection(id)}
            >
              {name}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-y-auto px-2 py-3" data-settings-section={section}>
          <div className="w-full" style={{ maxWidth: SETTINGS_MEASURE_PX }} data-settings-measure="">
            {section === "appearance" ? <AppearanceSection appearance={appearance} /> : null}
            {section === "home" ? <HomeSettings settings={homeSettings} /> : null}
          </div>
        </div>
      </div>
    </>
  )
}
