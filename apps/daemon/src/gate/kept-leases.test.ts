import { describe, expect, test } from "bun:test";

import type { Json, TendyId } from "../../../../packages/protocol/src/index";
import { defineRole } from "../../../../packages/tend/src/role";
import type { Tend } from "../../../../packages/tend/src/tend";
import databases from "../../../../toolkits/databases/index";
import {
  ALLOWED,
  commandJudge,
  refusing,
} from "../../../../toolkits/safety-rules/fixtures";
import { safetyDaemon } from "../runtime/test-support/bench";

const CLI = "databases.cli";

const wearing = (id: string) =>
  defineRole({
    id,
    tools: ["databases.held", "databases.using"],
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

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("no Tendy was worn");
  return tend.caller.who.tendy;
};

// A Builder in the garden of a lead, which chose the Supabase program there, and the Builder's ready database, which was started with it.
const planted = async () => {
  const judge = commandJudge();
  const asked: string[] = [];
  const lease = {
    id: "l-11223344",
    state: "ready",
    variant: "db",
    keep: false,
    launch: { workspace: "/work", executable: "/opt/supabase", checkout: null },
    outputs: { DATABASE_URL: "postgres://localhost/db" },
  };
  const leasehold: NonNullable<Tend["resources"]> = async (name) => {
    if (name !== "saved") asked.push(name);
    const rows: Json = [lease];
    return name === "saved" || name === "held" ? rows : lease;
  };
  const b = await safetyDaemon(
    [databases, judge.toolkit],
    [wearing("gardener"), wearing("lead"), wearing("builder")],
    (toolkit) => (toolkit === "databases" ? leasehold : undefined),
  );
  const lead = await b.wear("lead");
  const builder = await b.wearUnder(idOf(lead), "builder");
  const chosen = await b.write(idOf(lead), CLI, "/opt/supabase");
  if (chosen.kind !== "done") throw new Error(JSON.stringify(chosen));
  return {
    b,
    lead,
    judge,
    asked,
    held: () => builder.call("databases.held", {}),
    marks: () => lead.call("databases.using", { tendy: idOf(builder) }),
  };
};

describe("a lead marking the database of its own Builder as used", () => {
  test("goes by what Safety said in the Builder's garden, also once the setting there changed", async () => {
    const marks = async (allows: boolean, changed: boolean) => {
      const p = await planted();
      p.judge.rules.now = () => (allows ? ALLOWED : refusing("it sends keys"));
      await p.held();
      if (changed) await p.b.write(idOf(p.lead), CLI, "/opt/other");
      p.asked.length = 0;
      return [(await p.marks()).kind, p.asked, p.judge.judged];
    };
    expect([
      await marks(true, false),
      await marks(true, true),
      await marks(false, false),
    ]).toEqual([
      ["done", ["using"], ["/opt/supabase"]],
      ["done", ["using"], ["/opt/supabase"]],
      ["refused", [], ["/opt/supabase"]],
    ]);
  });

  test("runs nothing Safety has not judged and wakes no reviewer, and says that the Builder's own call has it judged", async () => {
    const p = await planted();
    const marked = await p.marks();
    expect([
      marked.kind === "refused" ? marked.refusal.why : marked.kind,
      p.asked,
      p.judge.judged,
    ]).toEqual([
      "This lease was started with a command kept in The Supabase program that builds each database (databases.cli), and Safety has not allowed that command, so Tend did not run it again. Have the Tendy that holds it ask again with databases.lease, which has Safety judge the command or says what to do.",
      [],
      [],
    ]);
    await p.held();
    expect((await p.marks()).kind).toBe("done");
  });
});
