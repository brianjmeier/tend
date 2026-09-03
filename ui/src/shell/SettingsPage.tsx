/**
 * The Settings page (h6): Appearance · Contexts directory · Phone ·
 * Machines · Keyboard shortcuts; changes apply instantly, no Cancel/Done.
 * The phone and path pieces are today's (PhoneSettings, PathField) until
 * slice 3 ports them; not drawn (ledger).
 */

import { useState } from "react"

import { Banner, cx, FOCUS_RING, Kbd, Plate, Press } from "../kit"
import type { TendBoardMachinePin, TendClientPort, TendSettings } from "../client"
import type { DirectorySuggestionsPort } from "../directory-suggestions"
import { PathField } from "../PathField"
import { PhoneSettings } from "../PhoneSettings"

const SHORTCUTS: ReadonlyArray<readonly [string, string]> = [
  ["⌘K", "Jump to…"],
  ["⌘B", "Collapse the sidebar"],
  ["⌘\\", "Split right"],
  ["⌘⇧\\", "Split down"],
  ["⌘W", "Close tab"],
  ["⌘1…9", "Focus pane"],
  ["⌘⇧] / ⌘⇧[", "Next / previous tab"],
  ["⌘⇧B", "Board"],
  ["⌘E", "Archive the session"],
  ["⌘,", "Settings"],
  ["⌘⇧R", "Reload contexts"],
  ["R", "Rename the session"],
  ["B", "Board"],
]

export function SettingsPage({
  client,
  settings,
  pins,
  releasing,
  onRelease,
  directorySuggestions,
}: {
  readonly client: TendClientPort
  readonly settings: TendSettings | undefined
  readonly pins: readonly TendBoardMachinePin[]
  readonly releasing: ReadonlySet<string>
  readonly onRelease: (contextId: string) => void
  readonly directorySuggestions?: DirectorySuggestionsPort
}) {
  const [failure, setFailure] = useState<string | null>(null)
  const save = (next: TendSettings) => {
    setFailure(null)
    void client.updateSettings(next).catch((error: unknown) =>
      setFailure(error instanceof Error ? error.message : "Tend could not save these settings."),
    )
  }
  const machines = [...new Set(pins.map((pin) => pin.pinned))]
  return (
    <>
      <div className="flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-tauri-drag-region="">
        <div className="text-pane-title font-semibold text-ink">Settings</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {failure === null ? null : <Banner tone="lost">{failure}</Banner>}
        {settings === undefined ? null : (
          <form
            className="contents"
            onSubmit={(event) => event.preventDefault()}
            onBlur={(event) => {
              const form = event.currentTarget
              const data = new FormData(form)
              save({
                appearance: data.get("appearance") === "dark" ? "dark" : "light",
                contextsDirectory: String(data.get("contextsDirectory") ?? settings.contextsDirectory),
              })
            }}
          >
            <Plate label="Appearance" />
            <div className="flex gap-1 px-[10px] py-1" role="radiogroup" aria-label="Appearance">
              {(["light", "dark"] as const).map((appearance) => (
                <label
                  key={appearance}
                  className={cx(
                    "inline-flex h-7 cursor-pointer items-center rounded-press border px-[10px] text-ui font-medium capitalize",
                    settings.appearance === appearance
                      ? "border-line-strong bg-surface text-ink shadow-card"
                      : "border-transparent text-muted hover:bg-hover",
                    FOCUS_RING,
                  )}
                >
                  <input
                    type="radio"
                    name="appearance"
                    value={appearance}
                    className="sr-only"
                    checked={settings.appearance === appearance}
                    onChange={() => save({ ...settings, appearance })}
                  />
                  {appearance}
                </label>
              ))}
            </div>
            <Plate label="Contexts directory" />
            <div className="settings-column px-[10px] py-1">
              <PathField
                label="Contexts directory"
                name="contextsDirectory"
                defaultValue={settings.contextsDirectory}
                disabled={false}
                suggest={directorySuggestions}
              />
            </div>
          </form>
        )}
        <Plate label="Phone" />
        <div className="px-[10px] py-1">
          <PhoneSettings gateway={client.gateway} />
        </div>
        <Plate label="Machines" count={machines.length} />
        <div id="machines" className="px-[10px] py-1">
          {pins.length === 0 ? (
            <div className="text-row-title text-muted">No machines yet</div>
          ) : (
            pins.map((pin) => {
              const adrift = pin.declared !== null && pin.declared !== pin.pinned
              return (
                <div key={pin.contextId} className="flex h-[34px] items-center gap-3 border-b border-line text-ui text-ink">
                  <span className="min-w-0 flex-1 truncate">{pin.contextId}</span>
                  <span className="font-mono text-fact text-muted">{pin.pinned}</span>
                  {adrift ? (
                    <Press
                      kind="quiet"
                      size="sm"
                      disabled={releasing.has(pin.contextId)}
                      title={`Move to ${pin.declared}`}
                      onClick={() => onRelease(pin.contextId)}
                    >
                      Release
                    </Press>
                  ) : null}
                </div>
              )
            })
          )}
        </div>
        <Plate label="Keyboard shortcuts" />
        <div className="px-[10px] py-1">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys} className="flex h-7 items-center gap-3 text-ui text-ink">
              <span className="w-[120px]">
                <Kbd>{keys}</Kbd>
              </span>
              <span className="text-muted">{what}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
