import { useEffect, useState, type ReactNode } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { SettingId, type Json, type YourFolder } from "../../../../packages/protocol/src/index"
import { yourFolderView, yourPluginsView, type YourFolderReading, type YourFolderView } from "../../../../packages/view/src/your-folder"
import { cx } from "../kit/icons"
import { useTimers } from "../kit/timers"
import { outcomeOf } from "../outcome"
import { Note } from "./note"
import { Plugins, type PluginCalls } from "./plugins"
import { MARK, ROW } from "./row"

export const YOUR_FOLDER = SettingId.spelled("code.own")

export const YOUR_FOLDER_EVERY_MS = 1_000

export type YourFolderPlace = { readonly kind: "none" } | { readonly kind: "here"; readonly machine: string; readonly read: () => Promise<YourFolder | Refused | Waits>; readonly plugins: PluginCalls }

export const yourFolderOn = (client: Client, machine: string): YourFolderPlace => ({
  kind: "here",
  machine,
  read: () => client.call("code.yours", { machine }),
  plugins: { look: (asking) => client.call("plugins.look", asking), press: (pressing) => client.call("plugins.press", pressing) },
})

const NEVER_SETTLED = (): boolean => false

const NAMED_HERE = (folder: YourFolder): boolean => folder.from === "here"

const useYourFolder = (read: () => Promise<YourFolder | Refused | Waits>, value: Json, settled: (folder: YourFolder) => boolean): YourFolderReading => {
  const timers = useTimers()
  const [reading, setReading] = useState<YourFolderReading>({ kind: "reading" })
  useEffect(() => {
    let live = true
    let timer: unknown = null
    const ask = async (): Promise<void> => {
      const outcome = outcomeOf(await read())
      if (!live) return
      const heard: YourFolderReading = outcome.kind === "answer" ? { kind: "read", folder: outcome.answer } : { kind: "refused", why: outcome.why }
      setReading(heard)
      if (heard.kind === "read" && settled(heard.folder)) return
      timer = timers.setTimeout(() => void ask(), YOUR_FOLDER_EVERY_MS)
    }
    void ask()
    return () => {
      live = false
      timers.clearTimeout(timer)
    }
  }, [read, timers, value, settled])
  return reading
}

const takesPlugins = (reading: YourFolderReading): boolean => reading.kind === "read" && reading.folder.from === "here" && (reading.folder.kind === "current" || reading.folder.kind === "refused")

function Said({ view }: { readonly view: YourFolderView }) {
  if (view.words === null) return null
  if (view.tone === "quiet") return <p className="m-0 break-words pb-1 text-meta text-muted">{view.words}</p>
  return <Note notice={{ words: view.words, tone: view.tone === "refused" ? "error" : "info" }} />
}

function Lines({ view }: { readonly view: YourFolderView }) {
  if (view.lines.length === 0) return null
  return (
    <dl className="m-0 pb-1">
      {view.lines.map((line) => (
        <div key={line.label} data-your-folder-line="" className="flex items-baseline gap-3 py-[2px] text-meta">
          <dt className="w-[220px] flex-none break-words text-muted">{line.label}</dt>
          <dd className={cx("m-0 min-w-0 flex-1 break-words", MARK)}>{line.names}</dd>
        </div>
      ))}
    </dl>
  )
}

export function YourFolderRows({ place, value, children }: { readonly place: Extract<YourFolderPlace, { kind: "here" }>; readonly value: Json; readonly children: ReactNode }) {
  const reading = useYourFolder(place.read, value, NEVER_SETTLED)
  const view = yourFolderView(reading)
  return (
    <div data-your-folder={place.machine} className="flex flex-col gap-1">
      {children}
      <Said view={view} />
      <Lines view={view} />
      {takesPlugins(reading) ? <Plugins calls={place.plugins} rows={yourPluginsView(reading)} /> : null}
    </div>
  )
}

export function HandedFolder({ place }: { readonly place: YourFolderPlace }) {
  if (place.kind === "none") return null
  return <HandedRows place={place} />
}

function HandedRows({ place }: { readonly place: Extract<YourFolderPlace, { kind: "here" }> }) {
  const reading = useYourFolder(place.read, null, NAMED_HERE)
  if (reading.kind === "reading" || (reading.kind === "read" && reading.folder.from === "here")) return null
  const view = yourFolderView(reading)
  return (
    <section aria-label="Your folder" data-your-folder={place.machine} className="flex flex-col gap-1 py-2">
      <div className={ROW}>
        <span className="font-medium">Your folder</span>
      </div>
      <Said view={view} />
      <Lines view={view} />
    </section>
  )
}
