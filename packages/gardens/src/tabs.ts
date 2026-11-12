import { useEffect, useState } from "react"

import { HOME_NAME } from "./garden"
import { tabKey, type OpenTab, type Tab } from "./views"

export type Tabs = {
  readonly open: readonly OpenTab[]
  readonly active: Tab
  readonly seen: ReadonlyMap<string, string>
  readonly labelOf: (tab: Tab) => string
}

export type Opening = Pick<Tabs, "open" | "active">

type HeldTabs = { readonly tabs: Tabs; readonly open: (tab: Tab) => void; readonly close: (tab: OpenTab) => void }

const NONE_SEEN: ReadonlyMap<string, string> = new Map()

const TAB_LABEL = { home: HOME_NAME, archive: "Archive" } as const

export const useTabs = (opening: Opening, nameOf: (garden: string) => string | undefined): HeldTabs => {
  const [open, setOpen] = useState<readonly OpenTab[]>(opening.open)
  const [active, setActive] = useState<Tab>(opening.active)
  const [seen, setSeen] = useState(NONE_SEEN)
  useEffect(() => {
    const named = open.flatMap((tab) => {
      if (tab.kind !== "tendy") return []
      const name = nameOf(tab.id)
      return name === undefined || seen.get(tab.id) === name ? [] : [[tab.id, name] as const]
    })
    if (named.length > 0) setSeen((held) => new Map([...held, ...named]))
  }, [open, nameOf, seen])
  const labelOf = (tab: Tab): string => {
    if (tab.kind !== "tendy") return TAB_LABEL[tab.kind]
    return nameOf(tab.id) ?? seen.get(tab.id) ?? tab.name
  }
  return {
    tabs: { open, active, seen, labelOf },
    open: (tab) => {
      if (tab.kind !== "home") setOpen((held) => (held.some((each) => tabKey(each) === tabKey(tab)) ? held : [...held, tab]))
      setActive(tab)
    },
    close: (tab) => {
      setOpen((held) => held.filter((each) => tabKey(each) !== tabKey(tab)))
      if (tabKey(tab) === tabKey(active)) setActive({ kind: "home" })
    },
  }
}
