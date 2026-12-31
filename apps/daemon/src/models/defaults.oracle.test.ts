import { test, expect } from "bun:test";
import {
  ModelId,
  RoleId,
  ProgramName,
  Effort,
  type ModelDefault,
} from "../../../../packages/protocol/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import { resolveProviders, providerDecision } from "./providers";
import { ANYTHING } from "./routing";
import {
  CredentialName,
  WindowName,
} from "../../../../packages/programs/src/index";
import { stampOf } from "../../../../packages/world/src/index";
import { FAKE_START } from "../../../../packages/world/src/fake";

test("provider choices agree with role and garden precedence and strict effort, lock, ban and usage filters", () => {
  const role = RoleId.spelled("builder"),
    other = RoleId.spelled("reviewer");
  const releases = ["claude-opus-4-6", "claude-sonnet-4-6"].map((id) =>
    ModelId.spelled(id),
  );
  const high = Effort.spelled("high");
  const program = ProgramName.spelled("claude-code");
  const accounts = [
    { program, credential: { kind: "own" as const } },
    {
      program,
      credential: {
        kind: "home" as const,
        name: CredentialName.spelled("Work"),
      },
    },
    {
      program,
      credential: {
        kind: "tag" as const,
        name: CredentialName.spelled("api.eu"),
      },
    },
  ];
  const entries = accounts.map((account, i) => ({
    account,
    instance: null,
    billing: i === 2 ? ("key" as const) : ("subscription" as const),
    lockable: true,
    serves: () => true,
    catalog: releases.map((id) => ({
      ...UNSAID,
      id,
      name: id,
      efforts: i === 1 ? [] : [high],
      defaultEffort: null,
      preferred: false,
    })),
  }));
  const make = (
    index: number,
    who: typeof role | null = null,
  ): ModelDefault => ({
    role: who,
    model: releases[index]!,
    effort: null,
    lock: null,
  });
  const cases = [];
  for (let n = 0; n < 8192; n++) {
    const mine = !!(n & 1),
      preset = !!(n & 2),
      here = !!(n & 4),
      effort = n & 8 ? high : null;
    const locked = (n >> 4) & 3,
      ban = (n >> 6) & 7,
      spent = (n >> 9) & 7;
    const lock = locked
      ? {
          machine: n & 4096 ? "away" : "local",
          account: accounts[locked - 1]!,
          instance: null,
        }
      : null;
    const defaults = [
      ...(here ? [make(1)] : []),
      make(0),
      make(1, other),
      ...(preset ? [make(0, role)] : []),
      { role: null, model: null, effort: null, lock },
    ].map((row) => ({
      ...row,
      effort: "model" in row && row.model ? effort : null,
    }));
    const plan = resolveProviders({
      machine: "local",
      entries: [entries[2]!, entries[0]!, entries[1]!],
      defaults,
      personal: mine ? { ...make(1), effort } : null,
      matches: [],
      role,
      fence: ANYTHING,
      restriction: () => null,
      ban: (r) =>
        ban & (1 << accounts.findIndex((a) => a.credential === r.credential))
          ? { model: "*", on: { kind: "everywhere" } }
          : null,
    });
    const want = mine ? 1 : preset ? 0 : here ? 1 : 0;
    const expected =
      [2, 0, 1].find(
        (i) =>
          (!locked || (locked === i + 1 && !(n & 4096))) &&
          !(ban & (1 << i)) &&
          !(spent & (1 << i)) &&
          (!effort || i !== 1),
      ) ?? -1;
    const at = stampOf(FAKE_START);
    const marks = accounts
      .filter((_, i) => spent & (1 << i))
      .map((account) => ({
        account,
        window: WindowName.spelled("five_hour"),
        until: null,
        end: "known" as const,
        reason: null,
      }));
    const current = { ...accounts[2]!, model: releases[want]!, effort };
    const decision = providerDecision(
      plan,
      current,
      { kind: "wake" },
      { at, marks },
    );
    const to =
      decision.kind === "move"
        ? decision.to
        : decision.kind === "stay"
          ? current
          : null;
    if (
      to?.credential !== accounts[expected]?.credential ||
      (to && (to.model !== releases[want] || to.effort !== effort))
    )
      cases.push({ n, expected, to });
  }
  expect(cases.slice(0, 4)).toEqual([]);
});
