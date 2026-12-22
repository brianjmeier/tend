import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import {
  GATE_WORDS,
  TendyId,
  type ListedSetting,
  type SettingChange,
} from "../../../../packages/protocol/src/index";
import { settingsFixture } from "../../../../packages/view/src/fake";
import type { Edit } from "./edits";
import type { AskedChange, SureChange } from "./asked-change";
import { KEPT_UNDER_SECRETS, settingsStore, useHeld } from "./readers";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const gate = (value: string, above: string): ListedSetting => {
  const listed = settingsFixture("home").find(
    (one) => one.setting.id === "gate.safety",
  )!;
  return {
    ...listed,
    aboveValue: above,
    setting: { ...listed.setting, value },
  };
};

type Asked = {
  readonly how: "always" | "where a critical press asks";
  readonly change: AskedChange | SureChange;
};

const pressed = async (
  listed: readonly ListedSetting[],
  on: ListedSetting,
  edit: Edit,
) => {
  const asked: Asked[] = [];
  const sent: SettingChange[] = [];
  const store = settingsStore();
  const source = {
    key: MOSS,
    name: "Moss",
    read: async () => ({ kind: "read", listed }) as const,
    change: async (change: SettingChange) => {
      sent.push(change);
      return { kind: "done" } as const;
    },
  };
  const { result } = renderHook(() =>
    useHeld(store, source, null, KEPT_UNDER_SECRETS, async (change) => {
      asked.push(
        typeof change === "function"
          ? { how: "where a critical press asks", change: await change() }
          : { how: "always", change },
      );
      return true;
    }),
  );
  await act(async () => {});
  await act(async () => void (await result.current.write(on.setting, edit)));
  return { asked, sent };
};

test("taking what the garden above holds asks for the typed words where that lets every call through, and for nothing where it reviews each call", async () => {
  const opens = gate("reviewing", "yolo");
  const closes = gate("yolo", "reviewing");
  const none = { kind: "default" } as const;
  const [opened, closed] = [
    await pressed([opens], opens, none),
    await pressed([closes], closes, none),
  ];
  expect([
    opened.asked.map(({ how, change }) => [
      how,
      change.title,
      "types" in change ? change.types : null,
    ]),
    opened.sent.map((one) => ("typed" in one ? one.typed : null)),
    closed.asked.map((one) => one.change.why),
    closed.sent.map((one) => "typed" in one),
  ]).toEqual([
    [["always", "Let every call through in Moss?", GATE_WORDS]],
    [GATE_WORDS],
    [null],
    [false],
  ]);
});

test("a setting this page could not read is asked about before it is written", async () => {
  const listed = settingsFixture("home")[1]!;
  const { asked } = await pressed([], listed, { kind: "value", value: true });
  expect(asked.map((one) => one.change.why)).toEqual([
    "what it does could not be read here, so check it before you save",
  ]);
});
