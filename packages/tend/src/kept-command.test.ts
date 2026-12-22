import { describe, expect, test } from "bun:test";

import {
  SettingId,
  type CheckId,
  type Json,
  type TendyId,
} from "../../protocol/src/index";
import type { ToolkitId } from "./ids";
import {
  keptCommand,
  keptId,
  keptVerdicts,
  keptVerdictsCodec,
  type KeptCall,
  type KeptJudged,
  type KeptVerdict,
} from "./kept-command";
import type { Checked, GatedCall } from "./ports";
import { decodeWith } from "../../protocol/src/index";

const GARDEN = "t-home" as TendyId;

const LINE = "reach";

const KEPT = {
  setting: SettingId.spelled("keeper.script"),
  garden: GARDEN,
};

const ID = keptId(KEPT, LINE);

const caller: GatedCall["caller"] = {
  kind: "tendy",
  who: { kind: "tendy", tendy: "t-1" as TendyId },
  role: "builder" as never,
  garden: GARDEN,
};

const CALL: KeptCall = {
  check: "check-1" as CheckId,
  caller,
  ruledAs: caller,
  gated: { kind: "command", line: LINE, cwd: "/" },
  at: "2026-01-05T09:00:00.000Z" as never,
  madeBy: {
    kind: "kept",
    toolkit: "keeper" as ToolkitId,
    ...KEPT,
    label: "The script",
    why: null,
    adds: null,
    folder: "/",
    gardenName: "Home",
  },
};

const refusal = (reason: string, more: Json = {}): Checked =>
  ({
    kind: "refused",
    reason,
    by: null,
    stands: "until the person speaks",
    ...(more as object),
  }) as Checked;

const OPEN = refusal("", { unjudged: true, by: "judge" });

const NOBODY = refusal("no toolkit supervises here", { unjudged: true });

const ALLOWS: Checked = {
  kind: "allowed",
  allowed: [{ reason: "fine", by: "judge" as ToolkitId, words: null }],
};

const planted = (before: readonly KeptVerdict[] = []) => {
  const says = {
    rules: OPEN,
    reviewer: ALLOWS as Checked,
    during: (): void => {},
  };
  const seen = { reviews: 0, asked: 0, kept: before };
  const verdicts = keptVerdicts({
    before,
    keep: (kept) => {
      seen.kept = kept;
    },
    at: () => CALL.at,
    review: async (call) => {
      if ("rulesOnly" in call.madeBy) return says.rules;
      seen.reviews += 1;
      says.during();
      return says.reviewer;
    },
    ask: () => {
      seen.asked += 1;
      return true;
    },
    allowed: () => {},
  });
  const judged = async (): Promise<string> => (await verdicts.judge(CALL)).kind;
  return { says, seen, verdicts, judged };
};

// As a Tend from before rules spoke at every run kept them.
const older = (verdict: "allowed" | "refused", by: string): Json => ({
  ...KEPT,
  line: LINE,
  verdict,
  by,
  reason: "Matched reach",
  allowable: true,
  at: "2026-01-05T09:00:00.000Z",
});

const decoded = (kept: Json): readonly KeptVerdict[] => {
  const read = decodeWith(keptVerdictsCodec, [kept]);
  if (read.kind !== "decoded") throw new Error(read.why);
  return read.value;
};

describe("a value the person answered about", () => {
  test("allowed by them, runs under a rule their decision can lift, and not under one it cannot", async () => {
    const p = planted();
    p.says.rules = refusal("Matched reach");
    const before = await p.judged();
    p.verdicts.answer(ID, true);
    const lifted = await p.judged();
    p.says.rules = refusal("Matched absolute deny reach", { remember: false });
    expect([before, lifted, await p.judged(), p.seen]).toEqual([
      "refused",
      "allowed",
      "refused",
      expect.objectContaining({ reviews: 0, asked: 1 }),
    ]);
  });

  test("refused by them, stays refused under a rule that allows it, until the setting moves on", async () => {
    const p = planted();
    p.says.rules = refusal("Matched reach");
    await p.judged();
    p.verdicts.answer(ID, false);
    p.says.rules = ALLOWS;
    const under = await p.judged();
    p.verdicts.moved(ID);
    expect([under, await p.judged(), p.seen.reviews]).toEqual([
      "refused",
      "allowed",
      0,
    ]);
  });
});

describe("a value the person refused, once the setting moved on", () => {
  const former: KeptCall = {
    ...CALL,
    caller: {
      kind: "toolkit",
      who: { kind: "tend" },
      garden: GARDEN,
    } as never,
  };

  test("does not run to end what it once started, also under a rule that allows it, until a Tendy needs it as the setting's value again", async () => {
    const p = planted();
    p.says.reviewer = refusal("the reviewer is down", { unjudged: true });
    await p.judged();
    p.verdicts.answer(ID, false);
    p.verdicts.moved(ID);
    const ends = async () => (await p.verdicts.judge(former)).kind;
    const kinds: string[] = [await ends()];
    p.says.rules = ALLOWS;
    kinds.push(await ends(), await p.judged(), await ends());
    expect(kinds).toEqual(["unjudged", "unjudged", "allowed", "allowed"]);
  });
});

describe("the rules around a verdict", () => {
  test("nothing runs on a kept answer while no supervisor looks at it", async () => {
    const p = planted();
    const before = await p.judged();
    p.says.rules = NOBODY;
    expect([before, await p.judged(), p.seen.asked]).toEqual([
      "allowed",
      "unjudged",
      0,
    ]);
  });

  test("a rule added during a review stops the call that waited for it", async () => {
    const p = planted();
    p.says.during = () => {
      p.says.rules = refusal("Matched absolute deny", { remember: false });
    };
    expect(await p.judged()).toBe("refused");
  });
});

describe("rules that cannot be read", () => {
  test("refuse this run without asking or keeping anything", async () => {
    const p = planted();
    p.says.rules = refusal("the rules cannot be read", { remember: false });
    const under = await p.judged();
    const kept = [p.seen.asked, p.seen.kept.length];
    p.says.rules = OPEN;
    expect([under, kept, await p.judged()]).toEqual([
      "refused",
      [0, 0],
      "allowed",
    ]);
  });
});

describe("a verdict an earlier Tend kept", () => {
  test("holds where it allowed the value or the person gave it, and is judged again where Safety refused it", async () => {
    const after = async (kept: Json) => {
      const p = planted(decoded(kept));
      return [await p.judged(), p.seen.reviews];
    };
    expect([
      await after(older("allowed", "safety")),
      await after(older("refused", "person")),
      await after(older("refused", "safety")),
    ]).toEqual([
      ["allowed", 0],
      ["refused", 0],
      ["allowed", 1],
    ]);
  });
});

describe("a command started before, whose setting several gardens hold", () => {
  test("is not started again where the person refused it in one of them, whatever another allows", async () => {
    const at = (garden: string) => ({
      ...KEPT,
      garden: garden as TendyId,
      label: "The script",
      why: null,
      gardenName: garden,
    });
    const again = (answers: Readonly<Record<string, KeptJudged>>) =>
      keptCommand(
        {
          stopped: new AbortController().signal,
          mint: () => "1",
          at: () => CALL.at,
          entry: () => null,
          chosen: () => ({ at: null, way: [at("t-sub"), at("t-home")] }),
          judged: async (call) => answers[call.madeBy.garden]!,
        },
        {
          caller,
          madeBy: { kind: "caller" },
          signal: new AbortController().signal,
        } as never,
        "keeper" as ToolkitId,
        { setting: KEPT.setting, line: LINE, cwd: "/", former: true },
      );
    const refused: KeptJudged = {
      kind: "refused",
      by: "person",
      reason: "no",
      asked: false,
    };
    const kinds = [
      await again({ "t-sub": { kind: "allowed" }, "t-home": refused }),
      await again({ "t-sub": refused, "t-home": { kind: "allowed" } }),
      await again({
        "t-sub": { kind: "unreviewed" },
        "t-home": { kind: "allowed" },
      }),
    ].map((one) => one.kind);
    expect(kinds).toEqual(["refused", "refused", "done"]);
  });
});
