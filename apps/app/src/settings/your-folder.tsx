import { useEffect, useState, type ReactNode } from "react"

import type { Client, Refused, Waits } from "../../../../packages/client/src/index"
import { SettingId, type Json, type YourFolder } from "../../../../packages/protocol/src/index"
import { yourFolderView, type YourFolderReading, type YourFolderView } from "../../../../packages/view/src/your-folder"
import { cx } from "../kit/icons"
import { useTimers } from "../kit/timers"
import { outcomeOf } from "../outcome"
import { Note } from "./note"
import { MARK } from "./row"

export const YOUR_FOLDER = SettingId.spelled("code.own")

export const YOUR_FOLDER_EVERY_MS = 1_000

export type YourFolderPlace = { readonly kind: "none" } | { readonly kind: "here"; readonly machine: string; readonly read: () => Promise<YourFolder | Refused | Waits> }

export const yourFolderOn = (client: Client, machine: string): YourFolderPlace => ({ kind: "here", machine, read: () => client.call("code.yours", { machine }) })

const useYourFolder = (read: () => Promise<YourFolder | Refused | Waits>, value: Json): YourFolderReading => {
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
      timer = timers.setTimeout(() => void ask(), YOUR_FOLDER_EVERY_MS)
    }
    void ask()
    return () => {
      live = false
      timers.clearTimeout(timer)
    }
  }, [read, timers, value])
  return reading
}

function Said({ view }: { readonly view: YourFolderView }) {
  if (view.words === null) return null
  if (view.tone === "quiet") return <p className="m-0 break-words pb-1 text-meta text-muted">{view.words}</p>
  return <Note notice={{ words: view.words, tone: view.tone === "refused" ? "error" : "info" }} />
}

export function YourFolderRows({ place, value, children }: { readonly place: Extract<YourFolderPlace, { kind: "here" }>; readonly value: Json; readonly children: ReactNode }) {
  const view = yourFolderView(useYourFolder(place.read, value))
  return (
    <div data-your-folder={place.machine} className="flex flex-col gap-1">
      {children}
      <Said view={view} />
      {view.lines.length === 0 ? null : (
        <dl className="m-0 pb-1">
          {view.lines.map((line) => (
            <div key={line.label} data-your-folder-line="" className="flex items-baseline gap-3 py-[2px] text-meta">
              <dt className="w-[220px] flex-none text-muted">{line.label}</dt>
              <dd className={cx("m-0 min-w-0 flex-1 break-words", MARK)}>{line.names}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
