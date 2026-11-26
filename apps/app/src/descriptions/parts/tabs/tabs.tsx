import { Tabs as BaseTabs } from "@base-ui/react/tabs"
import { useState, type ReactNode } from "react"

import { drawsAs, heldBy } from "../../../../../../packages/kit/src/check"
import { Tabs } from "../../../../../../packages/kit/src/parts/tabs/tabs"
import { cx } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"
import { drawn, Nothing } from "../drawing"

const nameOf = (tab: unknown): string => (tab as { readonly props: { readonly name: string } }).props.name

function Paned({ name, tabs, held }: { readonly name: string; readonly tabs: readonly unknown[]; readonly held: (children: readonly unknown[]) => ReactNode }) {
  const [open, setOpen] = useState(0)
  const shown = Math.min(open, tabs.length - 1)
  return (
    <BaseTabs.Root value={shown} onValueChange={(value) => setOpen(value as number)} className="flex min-w-0 flex-col gap-3">
      <BaseTabs.List aria-label={name} className="flex max-w-full flex-wrap gap-0.5 self-start rounded-pane bg-turn p-0.5">
        {tabs.map((tab, at) => (
          <BaseTabs.Tab
            key={at}
            value={at}
            className={cx("h-7 cursor-pointer whitespace-nowrap rounded-card border-0 bg-transparent px-3 text-ui font-semibold text-muted hover:text-ink data-active:bg-card data-active:text-ink data-active:shadow-card", FOCUS_RING)}
          >
            {nameOf(tab)}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      <BaseTabs.Panel value={shown} className="min-w-0 outline-none">
        {held([tabs[shown]])}
      </BaseTabs.Panel>
    </BaseTabs.Root>
  )
}

export const DrawnTabs = drawn(Tabs, ({ props, held }) => {
  const tabs = props.children.filter((child) => heldBy(Tabs.holds, child) && drawsAs(child))
  if (tabs.length === 0) return <Nothing />
  return <Paned name={props.name} tabs={tabs} held={held} />
})
