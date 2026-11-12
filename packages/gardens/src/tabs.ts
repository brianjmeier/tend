import { useEffect, useState } from "react"

import { tabKey, type OpenTab, type Tab } from "./views"

export type Opening = { readonly tabs: readonly OpenTab[]; readonly active: Tab }

export type Tabs = { readonly open: readonly OpenTab[]; readonly active: Tab; readonly seen: ReadonlyMap<string, string> }

export type HeldTabs = { readonly tabs: Tabs; readonly open: (tab: Tab) => void; readonly close: (tab: OpenTab) => void }

const NONE_SEEN: ReadonlyMap<string, string> = new Map()

export const useTabs = (opening: Opening, nameOf: (garden: string) => string | undefined): HeldTabs => {
  const [open, setOpen] = useState<readonly OpenTab[]>(opening.tabs)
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
  return {
    tabs: { open, active, seen },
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
