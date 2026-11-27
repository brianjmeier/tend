import { Tabs as BaseTabs } from "@base-ui/react/tabs"
import { useState } from "react"

import { Tab } from "../../../../../../packages/kit/src/parts/tab/tab"
import { Tabs } from "../../../../../../packages/kit/src/parts/tabs/tabs"
import { cx } from "../../../kit/icons"
import { FOCUS_RING } from "../../../kit/primitives"
import { ON_TRACK, RAISED_WHEN_ACTIVE, TRACK } from "../../../kit/track"
import { drawn, Nothing, type Kept } from "../drawing"

function Paned({ name, tabs }: { readonly name: string; readonly tabs: readonly Kept<typeof Tab>[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const named = tabs.findIndex((tab) => tab.props.name === open)
  const shown = named === -1 ? 0 : named
  return (
    <BaseTabs.Root value={shown} onValueChange={(value) => setOpen(tabs[value as number]?.props.name ?? null)} className="flex min-w-0 flex-col gap-3">
      <BaseTabs.List aria-label={name} className={TRACK}>
        {tabs.map((tab, at) => (
          <BaseTabs.Tab
            key={at}
            value={at}
            className={cx(ON_TRACK, RAISED_WHEN_ACTIVE, FOCUS_RING)}
          >
            {tab.props.name}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      <BaseTabs.Panel value={shown} className="min-w-0 outline-none">
        {tabs[shown]?.drawn}
      </BaseTabs.Panel>
    </BaseTabs.Root>
  )
}

export const DrawnTabs = drawn(Tabs, ({ props, kept }) => {
  const tabs = kept(props.children, Tab)
  if (tabs.length === 0) return <Nothing />
  return <Paned name={props.name} tabs={tabs} />
})
