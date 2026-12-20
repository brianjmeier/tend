import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { useState, type ReactNode } from "react";

import { Tab } from "../../../../../../packages/kit/src/parts/tab/tab";
import { Tabs } from "../../../../../../packages/kit/src/parts/tabs/tabs";
import { cx } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import { ON_TRACK, RAISED_WHEN_ACTIVE, TRACK } from "../../../kit/track";
import { drawn, Nothing, type Kept } from "../drawing";

export type Pane = { readonly name: string; readonly drawn: ReactNode };

export function TabsFace({
  name,
  panes,
  open,
  onOpen,
}: {
  readonly name: string;
  readonly panes: readonly Pane[];
  readonly open: number;
  readonly onOpen: (at: number) => void;
}) {
  return (
    <BaseTabs.Root
      value={open}
      onValueChange={(value) => onOpen(value as number)}
      className="flex w-full min-w-0 flex-col gap-3"
    >
      <BaseTabs.List aria-label={name} className={TRACK}>
        {panes.map((pane, at) => (
          <BaseTabs.Tab
            key={at}
            value={at}
            className={cx(ON_TRACK, RAISED_WHEN_ACTIVE, FOCUS_RING)}
          >
            {pane.name}
          </BaseTabs.Tab>
        ))}
      </BaseTabs.List>
      <BaseTabs.Panel value={open} className={cx("min-w-0", FOCUS_RING)}>
        {panes[open]?.drawn}
      </BaseTabs.Panel>
    </BaseTabs.Root>
  );
}

function Paned({
  name,
  tabs,
}: {
  readonly name: string;
  readonly tabs: readonly Kept<typeof Tab>[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const named = tabs.findIndex((tab) => tab.props.name === open);
  return (
    <TabsFace
      name={name}
      panes={tabs.map((tab) => ({ name: tab.props.name, drawn: tab.drawn }))}
      open={named === -1 ? 0 : named}
      onOpen={(at) => setOpen(tabs[at]?.props.name ?? null)}
    />
  );
}

export const DrawnTabs = drawn(Tabs, ({ props, kept }) => {
  const tabs = kept(props.children, Tab);
  if (tabs.length === 0) return <Nothing />;
  return <Paned name={props.name} tabs={tabs} />;
});
