import { describe, expect, test } from "bun:test";

import type {
  Answer,
  Json,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { doneAll } from "../../../../packages/tend/src/answers";
import { defineRole } from "../../../../packages/tend/src/role";
import type { Tend } from "../../../../packages/tend/src/tend";
import safetyRules from "../../../../toolkits/safety-rules/index";
import { safetyDaemon } from "../runtime/test-support/bench";

const BUILDER = defineRole({
  id: "builder",
  tools: ["safety-rules.classify"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const RULES = "safety-rules.rules";

const CLASSIFIES = {
  kind: "tool",
  tier: "allow",
  pattern: "safety-rules.classify *",
};

const row = (tier: string, pattern: string): Json => ({
  kind: "command",
  tier,
  pattern,
});

const keptWhole = (bash: Json): Json => ({
  bash,
  tend: { tend: { allow: ["safety-rules.classify *"] } },
});

const planted = async (home: readonly Json[]) => {
  const b = await safetyDaemon([safetyRules], [BUILDER]);
  b.env.set("HOME", "/Users/person");
  const outer = await b.wear("builder");
  if (outer.caller.who.kind !== "tendy")
    throw new Error("the bench wore no Tendy");
  const garden: TendyId = outer.caller.who.tendy;
  const inner = await b.wearUnder(garden, "builder");
  const written = await b.write(b.home, RULES, [...home, CLASSIFIES]);
  if (written.kind !== "done") throw new Error(JSON.stringify(written));
  return { b, garden, inner };
};

const judged = async (tend: Tend, line: string): Promise<string> => {
  const answer: Answer = await tend.call("safety-rules.classify", {
    command: line,
    cwd: "/work",
  });
  return answer.kind === "done"
    ? String(answer.done.answer)
    : JSON.stringify(answer);
};

describe("a garden's rules kept as one object, as before rows, replace Home's in that garden until they are saved again; its rows add to Home's", () => {
  test("Home allows git: a garden's kept object that allows only ls sends git push to the reviewer, and the same rule as a row lets Home's allow stand", async () => {
    const kept = await planted([row("allow", "git *")]);
    await kept.b.keptAsBefore(kept.garden, RULES, keptWhole({ allow: ["ls"] }));
    const asObject = [
      await judged(kept.inner, "git push"),
      await judged(kept.inner, "ls"),
    ];
    const rows = await planted([row("allow", "git *")]);
    await rows.b.write(rows.garden, RULES, [row("allow", "ls")]);
    const asRows = [
      await judged(rows.inner, "git push"),
      await judged(rows.inner, "ls"),
    ];
    expect([asObject, asRows]).toEqual([
      ["review", "allow"],
      ["allow", "allow"],
    ]);
  });

  test("saving a garden's kept object unchanged, as the rows it means, lets Home's allow stand there from then on, and the answer to the save says so", async () => {
    const kept = await planted([row("allow", "git *")]);
    await kept.b.keptAsBefore(kept.garden, RULES, keptWhole({ allow: ["ls"] }));
    const before = await judged(kept.inner, "git push");
    const saved = await kept.b.write(kept.garden, RULES, [
      row("allow", "ls"),
      CLASSIFIES,
    ]);
    expect([before, await judged(kept.inner, "git push"), saved]).toEqual([
      "review",
      "allow",
      doneAll({
        written: RULES,
        replaced:
          "These rules replaced the ones from Home here until now. Now that they are saved, the ones from Home apply here too.",
      }),
    ]);
  });

  test("an empty object kept on a garden replaces Home's with nothing, as before: every call there goes to the reviewer, the call that asks Safety too, and what Home refuses with it", async () => {
    const empty = await planted([row("deny", "git *")]);
    await empty.b.keptAsBefore(empty.garden, RULES, {});
    const asking = await judged(empty.inner, "git push");
    const bare = await planted([row("deny", "git *")]);
    await bare.b.keptAsBefore(bare.garden, RULES, keptWhole({}));
    expect([
      asking.includes(
        "safety-rules refused safety-rules.classify: No reviewer could be started",
      ),
      await judged(bare.inner, "git push"),
    ]).toEqual([true, "review"]);
  });

  test("Home refuses git: a garden's kept object that allows git push exactly allows it there, as before, and the same rule as a row cannot loosen Home's refusal", async () => {
    const kept = await planted([row("deny", "git *")]);
    await kept.b.keptAsBefore(
      kept.garden,
      RULES,
      keptWhole({ allow: ["git push"] }),
    );
    const asObject = await judged(kept.inner, "git push");
    const rows = await planted([row("deny", "git *")]);
    await rows.b.write(rows.garden, RULES, [row("allow", "git push")]);
    const asRows = await judged(rows.inner, "git push");
    expect([
      asObject,
      asRows,
      await judged(kept.inner, "git status"),
      await judged(rows.inner, "git status"),
    ]).toEqual(["allow", "refuse", "review", "refuse"]);
  });

  test("Home's own rules kept as one object judge as before, in Home's garden and in a garden under it", async () => {
    const b = await safetyDaemon([safetyRules], [BUILDER]);
    b.env.set("HOME", "/Users/person");
    const outer = await b.wear("builder");
    if (outer.caller.who.kind !== "tendy")
      throw new Error("the bench wore no Tendy");
    const inner = await b.wearUnder(outer.caller.who.tendy, "builder");
    await b.keptAsBefore(
      b.home,
      RULES,
      keptWhole({ allow: ["ls"], deny: ["git push*"] }),
    );
    expect([
      await judged(outer, "ls"),
      await judged(outer, "git push"),
      await judged(inner, "ls"),
      await judged(inner, "make"),
    ]).toEqual(["allow", "refuse", "allow", "review"]);
  });
});
