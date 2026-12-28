import "../../test-support/dom";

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
  failed,
  waiting,
  type Frame,
} from "../../../../packages/client/src/fake";
import {
  TendyId,
  tendJobListed,
} from "../../../../packages/protocol/src/index";
import { toolkitHelp } from "../../../../packages/protocol/src/toolkit-help";
import {
  body,
  callsTo,
  clicked,
  mounted,
  NO_TRANSCRIPT,
  selected,
} from "../../test-support/garden-app-harness";
import { HOME_RUNS } from "../../test-support/home-runs";
import { settingsData } from "../../test-support/settings-page";

afterEach(cleanup);

const root = TendyId.spelled("t-cedar");
const loaded = {
  kind: "current",
  from: "here",
  folder: "/examples/personal",
  notes: [],
  refused: [],
  plugins: [],
  roles: [],
  toolkits: ["Grove"],
};
const listed = {
  setting: {
    id: "code.own",
    path: [],
    label: "Your folder",
    control: { kind: "text", trims: false },
    value: loaded.folder,
  },
  heading: "Tend",
  job: tendJobListed("gardens"),
  chosen: true,
  from: { kind: "machine" },
  above: { kind: "default" },
  critical: null,
  passes: null,
  aboveValue: null,
  default: "",
  items: null,
};

const app = (said: () => Frame) =>
  mounted({
    stream: [settingsData(root, [], "local", [])],
    script: {
      ...NO_TRANSCRIPT,
      "settings.list": () => answered(HOME_RUNS),
      "settings.listHere": () => answered([listed]),
      "settings.listOn": () => answered([]),
      "accounts.list": () => answered([]),
      "code.yours": () => answered(loaded),
      "tendies.say": said,
    },
  });

const ask = async () => {
  await act(
    async () =>
      void fireEvent.keyDown(document.body, { key: ",", ctrlKey: true }),
  );
  const settings = await body().findByRole("tabpanel", { name: "Settings" });
  await clicked(
    within(settings).getByRole("button", { name: "Roles and toolkits" }),
  );
  await clicked(
    await within(settings).findByRole("button", { name: "Ask Home" }),
  );
  return body().getByRole("alertdialog");
};

test("after consent Home opens with the person's saved draft intact and only the previewed question is sent", async () => {
  const { client } = app(() =>
    answered({ kind: "done", done: { delivered: true } }),
  );
  const opener = await waitFor(() => {
    const button = document.querySelector<HTMLElement>(
      '[data-tendy-press][aria-expanded="false"]',
    );
    if (!button) throw new Error("Home is not open yet");
    return button;
  });
  await clicked(opener);
  const draft = "Keep my unfinished thought";
  fireEvent.change(await body().findByRole("textbox", { name: "Message" }), {
    target: { value: draft },
  });
  await clicked(
    document.querySelector<HTMLElement>(
      '[data-tendy-press][aria-expanded="true"]',
    )!,
  );
  const dialog = await ask();
  const words = toolkitHelp({
    kind: "personal",
    name: "Grove",
    reason: "",
    source: "",
  });
  expect(dialog.textContent).toContain(words);
  expect(dialog.textContent).not.toContain(draft);
  expect(callsTo(client, "tendies.say")).toEqual([]);
  await clicked(within(dialog).getByRole("button", { name: "Send to Home" }));
  await waitFor(() => expect(selected()).toBe("Home"));
  const box = (await body().findByRole("textbox", {
    name: "Message",
  })) as HTMLTextAreaElement;
  expect(box.value).toBe(draft);
  expect(callsTo(client, "tendies.say")).toEqual([
    {
      tendy: root,
      id: expect.any(String),
      words,
      files: [],
      pointed: [],
      goes: "after",
    },
  ]);
  expect([
    ...callsTo(client, "plugins.look"),
    ...callsTo(client, "plugins.press"),
  ]).toEqual([]);
});

test("a refused request stays in Settings and retry uses the same id", async () => {
  const { client } = app(() =>
    failed(503, "unreachable", "The connection ended"),
  );
  await body().findByRole("tabpanel", { name: "Home" });
  const sheet = await ask();
  const send = () =>
    clicked(within(sheet).getByRole("button", { name: "Send to Home" }));
  await send();
  expect(within(sheet).getByRole("alert").textContent).toContain(
    "The connection ended",
  );
  await send();
  const calls = callsTo(client, "tendies.say");
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual(calls[1]);
  expect(selected()).toBe("Settings");
});

test("a queued request tells the person what it waits for and cannot be submitted twice", async () => {
  const { client } = app(() => waiting("call-1", "loft"));
  await body().findByRole("tabpanel", { name: "Home" });
  const sheet = await ask();
  await clicked(within(sheet).getByRole("button", { name: "Send to Home" }));
  expect(body().queryByRole("alertdialog")).toBeNull();
  expect(body().queryByRole("button", { name: "Ask Home" })).toBeNull();
  expect(body().getByText(/Waiting for .*loft/)).toBeDefined();
  expect(callsTo(client, "tendies.say")).toHaveLength(1);
});
