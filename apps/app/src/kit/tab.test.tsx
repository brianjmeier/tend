import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { Timed } from "../../test-support/descriptions/seen";
import { PaneTab } from "./tab";

afterEach(cleanup);

test("a tab's close press says Close and the tab's name in the app's tip on keyboard focus, with no browser title, and closes only its tab", async () => {
  const closed: string[] = [];
  const selected: string[] = [];
  const view = render(
    <PaneTab
      label="Settings"
      icon="settings"
      active={true}
      tabId="settings"
      onSelect={() => selected.push("settings")}
      onClose={() => closed.push("settings")}
      menu={[]}
    />,
    { wrapper: Timed },
  );
  const close = view.getByRole("button", { name: "Close Settings" });
  fireEvent.focus(close);
  const tip = (await view.findByRole("tooltip")).textContent;
  fireEvent.click(close);
  expect([tip, close.hasAttribute("title"), closed, selected]).toEqual([
    "Close Settings",
    false,
    ["settings"],
    [],
  ]);
});
