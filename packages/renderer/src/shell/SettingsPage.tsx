/**
 * The Settings page (h6; page 5 G9/G10, G15 A, G16): five sections —
 * Appearance · Contexts directory · Phone · Machines · Keyboard shortcuts —
 * behind a navigation (ledger 174): on a pane a 200px section column at
 * the left and ONE panel (G15 A, the lean); on the phone the index list
 * (44px rows: name · mono fact · chevron) with each section one screen
 * deep (G16). Changes apply instantly, no Cancel/Done. The phone and path
 * pieces are today's (PhoneSettings, PathField).
 */

import { useState } from "react"

import { Banner, cx, FOCUS_RING, Icon, Kbd, PageHeader, Plate, Press, type IconName, type PaneNav } from "../../../kit/src/index"
import type { TendBoardMachinePin, TendClientPort, TendSettings } from "../../../protocol/src/client"
import type { DirectorySuggestionsPort } from "../platform/directory-suggestions"
import { PathField } from "./PathField"
import { PhoneSettings } from "./PhoneSettings"

export type SettingsSection = "appearance" | "contexts" | "phone" | "machines" | "keyboard"

const SECTIONS: ReadonlyArray<readonly [SettingsSection, string, IconName]> = [
  ["appearance", "Appearance", "settings"],
  ["contexts", "Contexts", "file"],
  ["phone", "Connections", "kbd"],
  ["machines", "Machines", "bolt"],
  ["keyboard", "Keyboard", "command"],
]

/** The tab's label for a section id (ledger 252); the id itself when the
 *  trail holds a section this build does not know. */
export const settingsSectionLabel = (section: string): string =>
  SECTIONS.find(([id]) => id === section)?.[1] ?? section

/** The Keyboard page (page 5 G10): plates Shell · Session · Sheet ·
 *  Composer, kbd chips (two chips for '⌘Z · ⌘⇧Z'). */
export const KEYS: ReadonlyArray<readonly [string, ReadonlyArray<readonly [string, string]>]> = [
  [
    "Shell",
    [
      ["⌘K", "Jump to…"],
      ["⌘B", "Sidebar"],
      ["⌘\\", "Split right"],
      ["⌘⇧\\", "Split down"],
      ["⌘W", "Close tab"],
      ["⌘1…9", "Focus pane"],
      ["⌘⇧]", "Next tab"],
      ["⌘⇧[", "Previous tab"],
      ["⌘[", "Back"],
      ["⌘]", "Forward"],
      ["⌘↵", "Open beside"],
      ["⌘E", "Archive"],
      ["⌘,", "Settings"],
      ["⌘⇧R", "Reload contexts"],
    ],
  ],
  [
    "Session",
    [
      ["R", "Rename"],
      ["B", "Board"],
      ["⌘⇧B", "Board, from anywhere"],
      ["↑ ↓", "Move between option cards"],
      ["↵", "Answer the card"],
      ["A B C", "Jump to a card"],
      ["Esc", "Abort the run · close a menu"],
    ],
  ],
  [
    "Sheet",
    [
      ["V", "Select"],
      ["H", "Hand"],
      ["S", "Smart draw"],
      ["R", "Rectangle"],
      ["D", "Diamond"],
      ["O", "Ellipse"],
      ["A", "Arrow"],
      ["L", "Line"],
      ["P", "Pencil"],
      ["T", "Text"],
      ["E", "Eraser"],
      ["C", "Colour"],
      ["Esc", "Clear the selection"],
      ["⌘A", "Select all"],
      ["⌫", "Delete"],
      ["⌘D", "Duplicate"],
      ["⌘Z · ⌘⇧Z", "Undo · redo"],
      ["Space + drag", "Pan"],
      ["⌘ + wheel", "Zoom"],
    ],
  ],
  [
    "Composer",
    [
      ["↵", "Send"],
      ["⇧↵", "New line"],
      ["⌘↵", "Follow-up"],
      ["Tab", "Queue while a run is live"],
      ["⌥↑ ⌥↓", "Thinking level"],
      ["⌘S", "Stash"],
      ["Esc", "Abort"],
      ["/", "Commands"],
    ],
  ],
]

const keyCount = KEYS.reduce((sum, [, rows]) => sum + rows.length, 0)

export function SettingsPage({
  client,
  settings,
  pins,
  releasing,
  onRelease,
  directorySuggestions,
  nav,
  phone,
  inset,
  initialSection,
  section: controlledSection,
  onSection,
}: {
  readonly client: TendClientPort
  readonly settings: TendSettings | undefined
  readonly pins: readonly TendBoardMachinePin[]
  readonly releasing: ReadonlySet<string>
  readonly onRelease: (contextId: string) => void
  readonly directorySuggestions?: DirectorySuggestionsPort
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  /** The section the page opens on (the sidebar's machines press). */
  readonly initialSection?: SettingsSection
  /** The section as the tab names it (ledger 252): the shell owns the step
   *  and ‹ walks the trail; absent, the page keeps its own. */
  readonly section?: string | null
  readonly onSection?: (section: SettingsSection | null) => void
}) {
  const [failure, setFailure] = useState<string | null>(null)
  /* The phone starts on the index (null); a pane on the first section. */
  const [ownSection, setOwnSection] = useState<SettingsSection | null>(initialSection ?? (phone ? null : "appearance"))
  const section = onSection === undefined ? ownSection : (controlledSection as SettingsSection | null | undefined) ?? null
  const setSection = onSection ?? setOwnSection
  const save = (next: TendSettings) => {
    setFailure(null)
    void client.updateSettings(next).catch((error: unknown) =>
      setFailure(error instanceof Error ? error.message : "Tend could not save these settings."),
    )
  }
  const machines = [...new Set(pins.map((pin) => pin.pinned))]
  const facts: Readonly<Record<SettingsSection, string>> = {
    appearance: settings?.appearance ?? "",
    contexts: settings?.contextsDirectory.replace(/^\/Users\/[^/]+/, "~") ?? "",
    phone: "",
    machines: String(machines.length),
    keyboard: String(keyCount),
  }
  const shown = SECTIONS.filter(([id]) => !(phone && id === "keyboard"))
  const current = shown.find(([id]) => id === section)
  const panel = (id: SettingsSection) => {
    switch (id) {
      case "appearance":
        return settings === undefined ? null : (
          <div className={cx("flex gap-1", phone ? "h-[52px] items-center gap-[6px] px-4" : "px-[10px] py-1")} role="radiogroup" aria-label="Appearance">
            {(["light", "dark"] as const).map((appearance) => (
              <label
                key={appearance}
                className={cx(
                  "inline-flex cursor-pointer items-center border font-medium capitalize",
                  phone ? "h-9 rounded-card px-[14px] text-[14px]" : "h-7 rounded-press px-[10px] text-ui",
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
        )
      case "contexts":
        return settings === undefined ? null : (
          <form
            className={cx("grid content-start gap-[18px]", phone ? "px-4 py-2" : "px-[10px] py-1")}
            onSubmit={(event) => event.preventDefault()}
            onBlur={(event) => {
              const data = new FormData(event.currentTarget)
              save({ ...settings, contextsDirectory: String(data.get("contextsDirectory") ?? settings.contextsDirectory) })
            }}
          >
            <PathField
              label="Contexts directory"
              name="contextsDirectory"
              defaultValue={settings.contextsDirectory}
              disabled={false}
              suggest={directorySuggestions}
            />
          </form>
        )
      case "phone":
        return (
          <div className={phone ? "px-4 py-2" : "px-[10px] py-1"}>
            <PhoneSettings gateway={client.gateway} />
          </div>
        )
      case "machines":
        return (
          <div id="machines" className={phone ? "" : "px-[10px] py-1"}>
            {pins.length === 0 ? (
              <div className={cx("text-muted", phone ? "px-4 py-3 text-[15px]" : "text-row-title")}>No machines yet</div>
            ) : (
              pins.map((pin) => {
                const adrift = pin.declared !== null && pin.declared !== pin.pinned
                return (
                  <div key={pin.contextId} className={cx("flex items-center gap-3 border-b border-line text-ink", phone ? "h-11 px-4 text-[15px]" : "h-[34px] text-ui")}>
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
        )
      case "keyboard":
        return (
          <div>
            {KEYS.map(([group, rows]) => (
              <div key={group}>
                <Plate label={group} count={rows.length} />
                <div className="grid grid-cols-2 gap-x-6 pb-1">
                  {rows.map(([keys, what]) => (
                    <div key={keys} className="flex h-7 items-center gap-3 px-[10px] text-ui text-ink">
                      <span className="inline-flex w-[150px] flex-none gap-1">
                        {keys.split(" · ").map((part) => (
                          <Kbd key={part}>{part}</Kbd>
                        ))}
                      </span>
                      <span className="text-muted">{what}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
    }
  }
  /* The phone: the index, or one section a screen deep with its own bar. */
  if (phone) {
    if (current === undefined) {
      return (
        <>
          <PageHeader title="Settings" phone nav={nav} />
          <div className="min-h-0 flex-1 overflow-y-auto pt-[6px]" data-settings-index="">
            {shown.map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={cx("flex h-11 w-full cursor-pointer items-center gap-[10px] border-0 bg-transparent px-4 text-left text-[15px] text-ink active:bg-hover", FOCUS_RING)}
                onClick={() => setSection(id)}
              >
                <span className="flex-1">{label}</span>
                <span className="max-w-[170px] truncate font-mono text-[12px] text-faint">{facts[id]}</span>
                <span className="text-faint">
                  <Icon name="chevron_r" size={14} />
                </span>
              </button>
            ))}
          </div>
        </>
      )
    }
    const [id, label] = current
    return (
      <>
        <PageHeader
          title={label}
          sub="Settings"
          phone
          nav={onSection === undefined || nav === undefined ? { back: "Settings", forward: null, onBack: () => setSection(null), onForward: () => {} } : nav}
        />
        <div className="min-h-0 flex-1 overflow-y-auto pt-[6px]" data-settings-section={id}>
          {failure === null ? null : <Banner tone="lost">{failure}</Banner>}
          {panel(id)}
        </div>
      </>
    )
  }
  return (
    <>
      <PageHeader title="Settings" sub={current?.[1]} nav={nav} inset={inset} />
      <div className="grid min-h-0 flex-1 grid-cols-[200px_1fr]">
        <nav aria-label="Settings sections" className="border-r border-line bg-paper p-2">
          {shown.map(([id, label]) => (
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
              {label}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-y-auto px-2 py-3" data-settings-section={section ?? undefined}>
          {failure === null ? null : <Banner tone="lost">{failure}</Banner>}
          {section === null ? null : panel(section)}
        </div>
      </div>
    </>
  )
}
