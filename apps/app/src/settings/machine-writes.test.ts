import { expect, test } from "bun:test";

import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  SettingId,
  type Json,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";
import { settingsFixture } from "../../../../packages/view/src/fake";
import { machineWrites } from "./machine-writes";

const ID = SettingId.spelled("mcpProxy.servers");

const holding = (value: Json): ListedSetting => ({
  ...settingsFixture("home")[0]!,
  chosen: true,
  items: null,
  setting: { ...settingsFixture("home")[0]!.setting, id: ID, value },
});

const DONE = answered({ kind: "done", done: { written: ID } });

const calling = (script: Script) =>
  fakeClient({ live: [], reachable: true, stream: [], script });

test("a machine's setting is changed over what was read of it", async () => {
  const client = calling({
    "settings.changeHere": () => DONE,
    "settings.changeOn": () => DONE,
  });
  const { here, on } = machineWrites(client.call);
  const change = { id: ID, value: ["one"], was: ["one", "two"] };
  await here(change);
  await on("devbox")(change);
  expect(client.calls.map(({ name, input }) => [name, input])).toEqual([
    ["settings.changeHere", { id: ID, value: ["one"], was: ["one", "two"] }],
    [
      "settings.changeOn",
      { machine: "devbox", id: ID, value: ["one"], was: ["one", "two"] },
    ],
  ]);
});

test.each([
  [
    "linked",
    answered({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: [] },
        why: "devbox runs an older Tend, which serves no settings.changeOn: update Tend there",
      },
    }),
  ],
  [
    "answering itself",
    failed(404, "unknown", "no procedure is called settings.changeOn"),
  ],
])(
  "a machine on an older Tend, %s, is read again: a setting that moved is refused in words, and one that did not is written as that Tend takes it",
  async (_name, unknown) => {
    let held: Json = ["one", "two"];
    const client = calling({
      "settings.changeOn": () => unknown,
      "settings.listOn": () => answered([holding(held)]),
      "settings.writeOn": ({ value }) => {
        held = value;
        return DONE;
      },
    });
    const write = machineWrites(client.call).on("devbox");
    const was = ["one", "two"];
    const first = await write({ id: ID, value: ["one"], was });
    const stale = await write({ id: ID, value: ["one", "two", "five"], was });
    expect([first, stale, held]).toEqual([
      { kind: "done", done: { written: ID } },
      expect.objectContaining({
        why: "Safety changed since it was read, so nothing was changed",
      }),
      ["one"],
    ]);
  },
);
