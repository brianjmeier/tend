import { useEffect, useState } from "react"

import type { Subject, TendyId } from "../../../../packages/protocol/src/index"

export type OpenTab = Exclude<Subject, { readonly kind: "home" }>

export const HOME_NAME = "Home"

export const tabKey = (tab: Subject): string => (tab.kind === "tendy" ? `tendy:${tab.tendy}` : tab.kind)

export type Tabs = {
  readonly open: readonly OpenTab[]
  readonly active: Subject
  readonly seen: ReadonlyMap<TendyId, string>
  readonly labelOf: (tab: Subject) => string
}

export type Opening = Pick<Tabs, "open" | "active">

export type HeldTabs = {
  readonly tabs: Tabs
  readonly open: (tab: Subject) => void
  readonly openNamed: (tendy: TendyId, name: string) => void
  readonly close: (tab: Subject) => void
}

const NONE_SEEN: ReadonlyMap<TendyId, string> = new Map()

const TAB_LABEL = { home: HOME_NAME, settings: "Settings", archive: "Archive" } as const

export const useTabs = (opening: Opening, nameOf: (tendy: TendyId) => string | null): HeldTabs => {
  const [open, setOpen] = useState<readonly OpenTab[]>(opening.open)
  const [active, setActive] = useState<Subject>(opening.active)
  const [seen, setSeen] = useState(NONE_SEEN)
  const [given, setGiven] = useState(NONE_SEEN)
  useEffect(() => {
    const named = open.flatMap((tab) => {
      if (tab.kind !== "tendy") return []
      const name = nameOf(tab.tendy)
      return name === null || seen.get(tab.tendy) === name ? [] : [[tab.tendy, name] as const]
    })
    if (named.length > 0) setSeen((held) => new Map([...held, ...named]))
  }, [open, nameOf, seen])
  const labelOf = (tab: Subject): string => {
    if (tab.kind !== "tendy") return TAB_LABEL[tab.kind]
    return nameOf(tab.tendy) ?? seen.get(tab.tendy) ?? given.get(tab.tendy) ?? tab.tendy
  }
  const openTab = (tab: Subject): void => {
    if (tab.kind !== "home") setOpen((held) => (held.some((each) => tabKey(each) === tabKey(tab)) ? held : [...held, tab]))
    setActive(tab)
  }
  return {
    tabs: { open, active, seen, labelOf },
    open: openTab,
    openNamed: (tendy, name) => {
      setGiven((held) => new Map(held).set(tendy, name))
      openTab({ kind: "tendy", tendy })
    },
    close: (tab) => {
      setOpen((held) => held.filter((each) => tabKey(each) !== tabKey(tab)))
      if (tabKey(tab) === tabKey(active)) setActive({ kind: "home" })
    },
  }
}
