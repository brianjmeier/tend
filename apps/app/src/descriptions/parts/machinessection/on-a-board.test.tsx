import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  SettingId,
  TendyId,
  type Control,
  type Json,
  type ListedSetting,
  tendJobListed,
} from "../../../../../../packages/protocol/src/index";
import { RESTING_APPEARANCE } from "../../../../test-support/appearance";
import { drawnOnBoard } from "../../../../test-support/descriptions/seen-live";
import {
  boardOf,
  drawnSettings,
  settingsData,
} from "../../../../test-support/settings-page";
import { atJob } from "../../../../test-support/settings-page";
import { YOUR_FOLDER_EVERY_MS } from "../../../settings/your-folder";

afterEach(cleanup);

const HOME = TendyId.spelled("t-home");
const FOLDER_LABEL = "Your folder of toolkits/ and roles/";
const FOLDER = "/Users/you/tend-code";
const RELAY = "https://relay.example";

const listedOf = (
  id: string,
  label: string,
  control: Control,
  value: Json,
  critical: string,
): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, control, value },
  heading: "Tend",
  job: tendJobListed("gardens"),
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  critical: { why: critical, runs: "never" },
  passes: null,
  aboveValue: null,
  default: value,
  items: null,
});

const daemon = (more: readonly ListedSetting[] = []) =>
  fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "settings.list": () => answered([]),
      "settings.listHere": () =>
        answered([
          listedOf(
            "code.own",
            FOLDER_LABEL,
            { kind: "text", trims: false },
            "",
            "it decides what code Tend loads and runs",
          ),
          ...more,
        ]),
      "settings.listOn": () =>
        answered([
          listedOf(
            "phone.relay",
            "The relay's address",
            { kind: "text", trims: true },
            "",
            "it decides where the phone's messages pass",
          ),
        ]),
      "accounts.list": () => answered([]),
      "settings.changeHere": (choice) =>
        answered({ kind: "done", done: { written: choice.id } }),
      "settings.changeOn": (choice) =>
        answered({ kind: "done", done: { written: choice.id } }),
      "code.yours": () => answered({ kind: "unnamed", from: "here" }),
      "phone.state": () =>
        answered({
          on: false,
          relay: "",
          line: { kind: "off" },
          devices: [],
          pairing: null,
          ended: null,
          ask: null,
          relayHere: { kind: "off" },
        }),
    },
  });

type Client = ReturnType<typeof daemon>;

const asked = (client: Client, name: string) =>
  client.calls.filter((call) => call.name === name).map((call) => call.input);

const onBoard = (client: Client, text: string) =>
  act(async () =>
    drawnOnBoard(
      text,
      settingsData(HOME, [], "mac", []),
      HOME,
      client.call,
      boardOf(client.call, HOME, RESTING_APPEARANCE, null),
    ),
  );

const namedFolder = async (container: HTMLElement): Promise<void> => {
  const field = await waitFor(() =>
    within(container).getByRole("textbox", { name: FOLDER_LABEL }),
  );
  await act(
    async () => void fireEvent.change(field, { target: { value: FOLDER } }),
  );
  await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
};

test("on a board, naming your folder asks first in words naming the setting, this machine and the folder, and writes it only once Change is pressed", async () => {
  const client = daemon();
  const { view } = await onBoard(
    client,
    'root = Stack("stack", [MachinesSection()])',
  );
  await namedFolder(view.container);
  const asking = await waitFor(() => view.getByRole("alertdialog"));
  const before = asked(client, "settings.changeHere");
  await act(
    async () =>
      void fireEvent.click(
        within(asking).getByRole("button", { name: "Change" }),
      ),
  );
  await waitFor(() =>
    expect(asked(client, "settings.changeHere")).toEqual([
      { id: "code.own", value: FOLDER, was: null },
    ]),
  );
  expect([
    asking.getAttribute("aria-label"),
    asking.textContent?.includes("It decides what code Tend loads and runs."),
    before,
    view.queryByRole("alertdialog"),
  ]).toEqual([
    `Change ${FOLDER_LABEL} on this computer to ${FOLDER}?`,
    true,
    [],
    null,
  ]);
});

test("on the Settings page, naming your folder writes it at once, with no ask", async () => {
  const client = daemon();
  const { view } = await act(async () =>
    drawnSettings(settingsData(HOME, [], "mac", []), {
      call: client.call,
      opensOn: atJob("machines"),
      appearance: RESTING_APPEARANCE,
      updates: null,
      onShown: () => {},
    }),
  );
  await namedFolder(view.container);
  await waitFor(() =>
    expect(asked(client, "settings.changeHere")).toEqual([
      { id: "code.own", value: FOLDER, was: null },
    ]),
  );
  expect(view.queryByRole("alertdialog")).toBeNull();
});

test("on a board, saving the phone's relay asks first naming the relay, this machine and the new address, and Cancel writes nothing", async () => {
  const client = daemon();
  const { view } = await onBoard(
    client,
    'root = Stack("stack", [JobSection("machines")])',
  );
  const field = await waitFor(() =>
    view.getByRole("textbox", { name: "The relay's address" }),
  );
  await act(
    async () => void fireEvent.change(field, { target: { value: RELAY } }),
  );
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Save" })),
  );
  const asking = await waitFor(() => view.getByRole("alertdialog"));
  const title = asking.getAttribute("aria-label");
  await act(
    async () =>
      void fireEvent.click(
        within(asking).getByRole("button", { name: "Cancel" }),
      ),
  );
  expect([
    title,
    view.queryByRole("alertdialog"),
    asked(client, "settings.changeOn"),
  ]).toEqual([
    `Change The relay's address in this machine to ${RELAY}?`,
    null,
    [],
  ]);
});

test("your folder's box, while off screen, asks its machine once and no more, and asks on every beat from when it shows", async () => {
  const client = daemon();
  const drawn = await act(async () => {
    const made = drawnOnBoard(
      'root = Stack("stack", [MachinesSection()])',
      settingsData(HOME, [], "mac", []),
      HOME,
      client.call,
      boardOf(client.call, HOME, RESTING_APPEARANCE, null),
    );
    made.visibility.hideBoxes();
    return made;
  });
  await waitFor(() =>
    expect(
      drawn.view.container.querySelector('[data-your-folder="mac"]'),
    ).not.toBeNull(),
  );
  const first = asked(client, "code.yours").length;
  await act(async () => drawn.clock.advance(YOUR_FOLDER_EVERY_MS * 3));
  const hidden = asked(client, "code.yours").length;
  await act(async () => drawn.visibility.showBoxes());
  await act(async () => drawn.clock.advance(YOUR_FOLDER_EVERY_MS));
  await act(async () => drawn.clock.advance(YOUR_FOLDER_EVERY_MS));
  expect([hidden - first, asked(client, "code.yours").length - hidden]).toEqual(
    [0, 2],
  );
});

test("on a board, a machine's limits stand under the heading Resources in its block, after its own settings", async () => {
  const queue: ListedSetting = {
    ...listedOf(
      "resources.queue",
      "Heavy commands wait in line",
      { kind: "toggle" },
      false,
      "",
    ),
    heading: "Resources",
    critical: null,
  };
  const { view } = await onBoard(
    daemon([queue]),
    'root = Stack("stack", [MachinesSection()])',
  );
  const words = await waitFor(() => {
    const block = view.getByRole("region", { name: "This machine" });
    expect(block.textContent).toContain(queue.setting.label);
    return block.textContent!;
  });
  expect(words).toMatch(
    new RegExp(`${FOLDER_LABEL}.*Resources${queue.setting.label}`, "s"),
  );
});
