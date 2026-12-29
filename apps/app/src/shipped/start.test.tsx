import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { answered } from "../../../../packages/client/src/fake";
import { backyardsFixture, fixture } from "../../../../packages/view/src/fake";
import { PALETTE_TITLE } from "../../../../packages/view/src/palette";
import { openingOf } from "../shell/tabs";
import { fakeScroll } from "../../test-support/scroll";
import { bubbleOpened, glyphed, pageAt, pageOn } from "../../test-support/page";

afterEach(cleanup);

const page = () => within(document.body);
const startTendy = async (): Promise<void> => {
  await bubbleOpened();
  fireEvent.keyDown(document.body, { key: "n", metaKey: true });
};
const dialog = (): HTMLElement =>
  page().getByRole("region", { name: "New Tendy in Home" });

test("New Tendy opened with ⌘N reads what the role may run on, says what each line holds, and Start sends one tendies.start with every field, while Cancel sends nothing", async () => {
  const { callsTo } = pageOn(fixture(), {
    "tendies.start": () =>
      answered({ kind: "done", done: { started: "t-moss" } }),
  });
  await act(startTendy);
  const start = await within(dialog()).findByRole("button", {
    name: "Runs on: Use default",
  });
  const shown = within(dialog());
  expect({
    heading: dialog().querySelector("[data-composer]") !== null,
    lines: ["Role", "Runs on", "Name", "What it is for"].map(
      (line) => shown.getAllByText(line, { exact: true }).length,
    ),
    role: glyphed(shown.getByRole("button", { name: /Builder/ })),
    runsOn: start.textContent,
    boxes: [
      shown.getByRole("textbox", { name: "Name" }).getAttribute("placeholder"),
      shown
        .getByRole("textbox", { name: "What it is for" })
        .getAttribute("placeholder"),
    ],
    presses: [
      glyphed(shown.getByRole("button", { name: /^Start/ })),
      glyphed(shown.getByRole("button", { name: "Cancel" })),
    ],
    held:
      shown
        .getByRole("button", { name: /^Start/ })
        .getAttribute("aria-disabled") === "true",
    picks: callsTo("tendy.options").map(
      (value) => (value as { of: unknown }).of,
    ),
  }).toEqual({
    heading: true,
    lines: [1, 1, 1, 1],
    role: ["Builder", true],
    runsOn: "Use default",
    boxes: ["New Tendy", "What should this Tendy work on?"],
    presses: [
      ["Start", true],
      ["Cancel", true],
    ],
    held: true,
    picks: [
      { kind: "tendy", tendy: "t-juniper" },
      { kind: "start", parent: "t-juniper", role: "builder", machine: "local" },
    ],
  });

  await act(
    async () =>
      void fireEvent.click(shown.getByRole("button", { name: "Cancel" })),
  );
  expect([
    page().queryByRole("region", { name: "New Tendy in Home" }),
    callsTo("tendies.start"),
  ]).toEqual([null, []]);

  await act(startTendy);
  await within(dialog()).findByRole("button", {
    name: "Runs on: Use default",
  });
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "Name" }), {
    target: { value: "Thistle" },
  });
  fireEvent.input(
    within(dialog()).getByRole("textbox", { name: "What it is for" }),
    { target: { value: "Add the products test" } },
  );
  await act(
    async () =>
      void fireEvent.click(
        within(dialog()).getByRole("button", { name: /^Start/ }),
      ),
  );
  await waitFor(() =>
    expect(callsTo("tendies.start")).toEqual([
      {
        role: "builder",
        parent: "t-juniper",
        name: "Thistle",
        brief: "Add the products test",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      },
    ]),
  );
  expect([
    page().queryByRole("region", { name: "New Tendy in Home" }),
    page().getByText("Started Thistle in Home.").textContent,
  ]).toEqual([null, "Started Thistle in Home."]);
});

test("a new top-level garden can be written before routes load, moved inline, put aside and resumed without sending", async () => {
  const { client, callsTo } = pageOn(fixture(), {});
  const add = await page().findByRole("button", { name: "New Tendy" });
  expect(add.querySelector("kbd")?.textContent).toBe("⌘N");
  const release = client.holds();
  await act(async () => void fireEvent.click(add));
  expect(page().queryByRole("dialog", { name: /New Tendy/ })).toBeNull();
  const field = within(dialog()).getByRole("textbox", {
    name: "What it is for",
  });
  fireEvent.input(field, { target: { value: "Review invoices" } });
  fireEvent.input(within(dialog()).getByRole("textbox", { name: "Name" }), {
    target: { value: "Invoices" },
  });
  const location = within(dialog()).getByRole("button", {
    name: "Garden: Home",
  });
  await act(async () => void fireEvent.click(location));
  const list = await page().findByRole("menu");
  expect(within(list).getByRole("menuitem", { name: "Home" })).toBeDefined();
  await act(
    async () =>
      void fireEvent.click(
        within(list).getByRole("menuitem", { name: "Moss" }),
      ),
  );
  const moved = page().getByRole("region", { name: "New Tendy in Moss" });
  expect(
    (
      within(moved).getByRole("textbox", {
        name: "What it is for",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Review invoices");
  await act(
    async () =>
      void fireEvent.keyDown(
        within(moved).getByRole("textbox", { name: "What it is for" }),
        { key: "Escape" },
      ),
  );
  expect(
    page().queryByRole("region", { name: "New Tendy in Moss" }),
  ).toBeNull();
  await act(
    async () =>
      void fireEvent.click(
        page().getByRole("button", { name: "Resume Invoices" }),
      ),
  );
  await act(async () => release());
  const resumed = page().getByRole("region", { name: "New Tendy in Moss" });
  expect(
    (
      within(resumed).getByRole("textbox", {
        name: "What it is for",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Review invoices");
  expect(callsTo("tendies.start")).toEqual([]);
  expect(
    callsTo("tendy.options")
      .map((value) => (value as { of: unknown }).of)
      .at(-1),
  ).toMatchObject({ parent: "t-moss" });
});

test("when the selected garden disappears, Use Home keeps the current name and brief and reads fresh choices", async () => {
  const data = fixture();
  const { client, callsTo } = pageOn(data, {});
  fireEvent.click(await page().findByRole("button", { name: "New Tendy" }));
  fireEvent.click(
    within(dialog()).getByRole("button", { name: "Garden: Home" }),
  );
  fireEvent.click(await page().findByRole("menuitem", { name: "Moss" }));
  const draft = within(
    page().getByRole("region", { name: "New Tendy in Moss" }),
  );
  fireEvent.input(draft.getByRole("textbox", { name: "What it is for" }), {
    target: { value: "Double-check totals" },
  });
  fireEvent.input(draft.getByRole("textbox", { name: "Name" }), {
    target: { value: "Fig" },
  });
  await act(async () =>
    client.show({
      ...data,
      tendies: data.tendies.filter((t) => t.id !== "t-moss"),
    }),
  );
  fireEvent.click(page().getByRole("button", { name: "Use Home" }));
  await within(dialog()).findByRole("button", {
    name: "Runs on: Use default",
  });
  const box = (name: string) =>
    (within(dialog()).getByRole("textbox", { name }) as HTMLInputElement).value;
  expect([box("Name"), box("What it is for")]).toEqual([
    "Fig",
    "Double-check totals",
  ]);
  expect(
    callsTo("tendy.options")
      .map((value) => (value as { of: unknown }).of)
      .at(-1),
  ).toMatchObject({
    parent: "t-juniper",
  });
  expect(callsTo("tendies.start")).toEqual([]);
});

test("resuming after changing program settings rechecks the available models without losing the brief", async () => {
  let enabled = false;
  const { callsTo } = pageOn(fixture(), {
    "tendy.options": () =>
      providerReply({ entries: enabled ? [connectedProgram] : [] }),
  });
  fireEvent.click(await page().findByRole("button", { name: "New Tendy" }));
  await act(async () => {});
  fireEvent.input(
    within(dialog()).getByRole("textbox", { name: "What it is for" }),
    { target: { value: "Check invoices" } },
  );
  fireEvent.click(within(dialog()).getByRole("button", { name: "Back" }));
  enabled = true;
  await act(
    async () =>
      void fireEvent.click(page().getByRole("button", { name: /^Resume / })),
  );
  expect(
    callsTo("tendy.options")
      .map((value) => (value as { of: unknown }).of)
      .filter((item) => (item as { kind: string }).kind === "start"),
  ).toHaveLength(2);
  expect(
    (
      within(dialog()).getByRole("textbox", {
        name: "What it is for",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Check invoices");
  expect(
    within(dialog())
      .getByRole("button", { name: "Start" })
      .hasAttribute("aria-disabled"),
  ).toBe(false);
});

test("starting from a helper uses the same selectable parent that the composer shows", async () => {
  const data = backyardsFixture();
  const helper = data.tendies.find((t) => t.helping !== null)!;
  const tab = { kind: "tendy", tendy: helper.id } as const;
  const { callsTo } = pageAt(
    "panes",
    openingOf([tab], tab),
    data,
    fakeScroll(),
    {},
  );
  await page().findByRole("tabpanel");
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: "n", metaKey: true }),
  );
  expect(page().getByRole("button", { name: "Garden: Home" }).textContent).toBe(
    "Home",
  );
  expect(
    callsTo("tendy.options")
      .map((value) => (value as { of: unknown }).of)
      .at(-1),
  ).toMatchObject({
    parent: "t-juniper",
  });
});

test("opening Settings from the folder picker unmounts that dialog so Jump still works", async () => {
  const data = fixture();
  const repositories = data.repositories.map(
    (one) =>
      ({
        ...one,
        repository: "",
        from: { kind: "default" },
        above: { kind: "default" },
      }) as const,
  );
  pageOn({ ...data, repositories }, {});
  fireEvent.click(await page().findByRole("button", { name: "New Tendy" }));
  await act(
    async () =>
      void fireEvent.click(
        within(dialog()).getByRole("button", { name: "Choose a folder" }),
      ),
  );
  const picker = await page().findByRole("dialog");
  await act(
    async () => void fireEvent.keyDown(picker, { key: ",", metaKey: true }),
  );
  expect(document.querySelector("[data-folder-picker]")).toBeNull();
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: "k", metaKey: true }),
  );
  expect(page().getByRole("combobox", { name: PALETTE_TITLE })).toBeDefined();
});
