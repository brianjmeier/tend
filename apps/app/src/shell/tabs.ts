import { useEffect, useRef, useState } from "react"

import type { Subject, TendyId } from "../../../../packages/protocol/src/index"
import type { Layout } from "../screen/screen"
import { closedEverywhere, focusedLeaf, HOME, opened, pruned, tabsOf, workspaceOf, workspaceRead, workspaceText, type Workspace } from "./layout"
import { startedIn } from "./shown"

export { tabKey } from "./layout"

export type OpenTab = Exclude<Subject, { readonly kind: "home" }>

export const HOME_NAME = "Home"

export type Place = { readonly read: () => string | null; readonly write: (text: string) => void }

export type BoardWindows = { readonly open: (tab: Subject, title: string) => Promise<string | null> }

export type Opening = {
  readonly start: Workspace
  readonly place: Place
  readonly windows: BoardWindows
  readonly reload: () => void
}

export const NOWHERE: Place = { read: () => null, write: () => {} }

export const NO_WINDOWS: BoardWindows = { open: async () => "This page cannot open a window of its own." }

export const openingOf = (open: readonly OpenTab[], active: Subject): Opening => ({ start: workspaceOf([HOME, ...open], active), place: NOWHERE, windows: NO_WINDOWS, reload: () => {} })

export type Tabs = {
  readonly workspace: Workspace
  readonly active: Subject
  readonly seen: ReadonlyMap<TendyId, string>
  readonly labelOf: (tab: Subject) => string
}

export type HeldTabs = {
  readonly tabs: Tabs
  readonly change: (edit: (workspace: Workspace) => Workspace) => void
  readonly open: (tab: Subject) => void
  readonly openNamed: (tendy: TendyId, name: string) => void
  readonly close: (tab: Subject) => void
}

const NONE_SEEN: ReadonlyMap<TendyId, string> = new Map()

const TAB_LABEL = { home: HOME_NAME, settings: "Settings", archive: "Archive", health: "Health" } as const

type Kept = { readonly workspace: Workspace; readonly read: boolean }

const keptOf = (opening: Opening, layout: Layout): Kept => {
  const text = opening.place.read()
  const read = text === null ? null : workspaceRead(text)
  return read === null ? { workspace: startedIn(opening.start, layout), read: false } : { workspace: startedIn(read, layout), read: true }
}

export const useTabs = (opening: Opening, nameOf: (tendy: TendyId) => string | null, home: TendyId | null, known: boolean, layout: Layout): HeldTabs => {
  const [kept] = useState(() => keptOf(opening, layout))
  const [workspace, setWorkspace] = useState<Workspace>(kept.workspace)
  const [seen, setSeen] = useState(NONE_SEEN)
  const [given, setGiven] = useState(NONE_SEEN)
  const prune = useRef(kept.read)
  const { place } = opening
  useEffect(() => {
    if (!known || !prune.current) return
    prune.current = false
    setWorkspace((held) => pruned(held, (tab) => (tab.kind !== "tendy" && tab.kind !== "terminal") || nameOf(tab.tendy) !== null))
  }, [known, nameOf])
  useEffect(() => place.write(workspaceText(workspace)), [place, workspace])
  useEffect(() => {
    const fresh = tabsOf(workspace).flatMap((tab) => {
      if (tab.kind !== "tendy" && tab.kind !== "terminal") return []
      const name = nameOf(tab.tendy)
      return name === null || seen.get(tab.tendy) === name ? [] : [[tab.tendy, name] as const]
    })
    if (fresh.length > 0) setSeen((held) => new Map([...held, ...fresh]))
  }, [workspace, nameOf, seen])
  const nameFor = (tendy: TendyId): string => nameOf(tendy) ?? seen.get(tendy) ?? given.get(tendy) ?? tendy
  const labelOf = (tab: Subject): string => {
    if (tab.kind === "tendy") return nameFor(tab.tendy)
    if (tab.kind === "terminal") return `Terminal · ${tab.tendy === home ? HOME_NAME : nameFor(tab.tendy)}`
    return TAB_LABEL[tab.kind]
  }
  const change = (edit: (workspace: Workspace) => Workspace): void => setWorkspace(edit)
  const open = (tab: Subject): void => change((held) => opened(held, tab))
  return {
    tabs: { workspace, active: focusedLeaf(workspace).active, seen, labelOf },
    change,
    open,
    openNamed: (tendy, name) => {
      setGiven((held) => new Map(held).set(tendy, name))
      open({ kind: "tendy", tendy })
    },
    close: (tab) => change((held) => closedEverywhere(held, tab)),
  }
}
