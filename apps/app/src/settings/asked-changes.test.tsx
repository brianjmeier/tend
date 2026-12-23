import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import {
  GATE_WORDS,
  TendyId,
  type Json,
  type ListedSetting,
  type SettingChange,
} from "../../../../packages/protocol/src/index";
import {
  fallbacksFixture,
  settingsFixture,
} from "../../../../packages/view/src/fake";
import { editOf, type Edit } from "./edits";
import type { AskedChange, SureChange } from "./asked-change";
import { KEPT_UNDER_SECRETS, settingsStore, useHeld } from "./readers";

afterEach(cleanup);

const HOME = TendyId.spelled("t-juniper");
const MOSS = TendyId.spelled("t-moss");

const ACCOUNT = { program: "pi", credential: { kind: "own" } };

const pool = (name: string, applies: Json): Json => ({
  kind: "fallbacks",
  name,
  applies,
  accounts: [ACCOUNT],
  models: [],
});

const REVIEWERS = pool("Reviewer", {
  kind: "roles",
  roles: ["safety-reviewer"],
});

const BUILDERS = pool("Builders", { kind: "roles", roles: ["builder"] });

const EVERYTHING = pool("Everything", { kind: "everything" });

const HERE = { kind: "chosen", at: MOSS } as const;

const ABOVE = { kind: "chosen", at: HOME } as const;

const fallbacks = (
  own: readonly Json[],
  above: readonly Json[],
): ListedSetting => ({
  ...fallbacksFixture([...own, ...above]),
  chosen: true,
  from: HERE,
  above: ABOVE,
  passes: null,
  aboveValue: [...above],
  items: [
    ...own.map((value) => ({ value, from: HERE })),
    ...above.map((value) => ({ value, from: ABOVE })),
  ],
});

const gate = (value: string, above: string): ListedSetting => {
  const listed = settingsFixture("home").find(
    (one) => one.setting.id === "gate.safety",
  )!;
  return {
    ...listed,
    passes: null,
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
    around: [MOSS, HOME],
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

const GONE =
  "it spends your seats and names your accounts. Safety turns off in Moss, and in any garden inside it that takes this from it, because no account is left for its reviewer to run on";

test("a change of Fallbacks that leaves the reviewer no account is asked about on every screen and says Safety turns off there, with nothing to type", async () => {
  const maps = fallbacks([REVIEWERS, BUILDERS], []);
  const { asked, sent } = await pressed(
    [gate("reviewing", "reviewing"), maps],
    maps,
    { kind: "value", value: [BUILDERS] },
  );
  expect([asked, sent.length]).toEqual([
    [
      {
        how: "always",
        change: {
          title: "Change Fallbacks in Moss?",
          why: GONE,
          types: null,
        },
      },
    ],
    1,
  ]);
});

test("a change of Fallbacks says nothing of Safety where the garden above still serves the reviewer, where nothing served it before, or where Safety lets every call through already", async () => {
  const kept = fallbacks([REVIEWERS], [EVERYTHING]);
  const never = fallbacks([BUILDERS], []);
  const only = fallbacks([REVIEWERS], []);
  const reviewing = gate("reviewing", "reviewing");
  const none = { kind: "default" } as const;
  const each = [
    await pressed([reviewing, kept], kept, none),
    await pressed([reviewing, never], never, none),
    await pressed([gate("yolo", "reviewing"), only], only, none),
  ];
  expect(each.map((one) => one.asked)).toEqual(
    each.map(() => [
      {
        how: "where a critical press asks",
        change: {
          title: "Change Fallbacks in Moss?",
          why: "it spends your seats and names your accounts",
        },
      },
    ]),
  );
});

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

test("where the garden above is not heard from, taking its gate asks for the typed words and says what it holds is not known, and picking Reviews each call writes that here with nothing asked", async () => {
  const unheard: ListedSetting = {
    ...gate("yolo", "reviewing"),
    chosen: true,
    from: HERE,
    above: { kind: "unheard", at: HOME },
  };
  const taken = await pressed([unheard], unheard, { kind: "default" });
  const picked = await pressed(
    [unheard],
    unheard,
    editOf(unheard, "reviewing", HERE),
  );
  expect([
    taken.asked,
    taken.sent.map((one) => [one.value, "typed" in one ? one.typed : null]),
    picked.asked.map((one) => one.change.why),
    picked.sent.map((one) => [one.value, "typed" in one]),
  ]).toEqual([
    [
      {
        how: "always",
        change: {
          title: "Let every call through in Moss?",
          why: "What the garden above holds could not be read here, and it may let every call through. If it does, Safety stops checking calls in Moss. Every command, file change and other call a Tendy makes there runs at once, and neither your rules nor the reviewer can refuse it. A garden inside it that takes this setting from it stops being checked too",
          types: GATE_WORDS,
        },
      },
    ],
    [[null, GATE_WORDS]],
    [null],
    [["reviewing", false]],
  ]);
});

test("taking a switch from a garden above not heard from is asked about as a value not known, never as Off", async () => {
  const listed = settingsFixture("home").find(
    (one) => one.setting.control.kind === "toggle",
  )!;
  const unheard: ListedSetting = {
    ...listed,
    chosen: true,
    from: HERE,
    above: { kind: "unheard", at: HOME },
    passes: null,
    aboveValue: false,
    setting: { ...listed.setting, value: true },
  };
  const { asked } = await pressed([unheard], unheard, { kind: "default" });
  expect(asked.map((one) => one.change.title)).toEqual([
    `Change ${listed.setting.label} in Moss to what the garden above holds, which could not be read here?`,
  ]);
});

test("a setting this page could not read is asked about before it is written", async () => {
  const listed = settingsFixture("home")[1]!;
  const { asked } = await pressed([], listed, { kind: "value", value: true });
  expect(asked.map((one) => one.change.why)).toEqual([
    "what it does could not be read here, so check it before you save",
  ]);
});
