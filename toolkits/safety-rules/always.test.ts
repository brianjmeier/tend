import { expect, test } from "bun:test";

import {
  defineRole,
  doneAll,
  type Answer,
  type CheckId,
  type Gated,
  type GatedCall,
  type Json,
  type Tend,
} from "tend";
import { garden } from "tend/testing";

import { PERSON_ONLY, READS_AS_PATTERN } from "./always";
import { commands } from "./calls";
import type { Decision } from "./decisions";
import safetyRulesToolkit from "./index";
import { ruleOn } from "./rules";

const HOME = "/Users/person";

const planted = () => {
  const builder = defineRole({
    id: "builder",
    tools: ["safety-rules.alwaysAllow"],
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
  const g = garden({
    toolkits: [{ ...safetyRulesToolkit, supervises: null }],
    roles: [builder],
  });
  g.choose("safety-rules.rules", { bash: { deny: ["rm -r *"] } });
  g.world.env.set("HOME", HOME);
  const builderTend = g.wear("builder");
  return { g, builderTend, person: g.press(g.home) };
};

const recordOf = (tend: Tend, gated: Gated): string => {
  const call: GatedCall = {
    check: "check-4" as CheckId,
    caller: tend.caller,
    gated,
    at: "2026-01-05T09:00:00.000Z",
    madeBy: { kind: "caller" },
  };
  return JSON.stringify(call);
};

const command = (line: string): Gated => ({
  kind: "command",
  line,
  cwd: "/repo",
});

const always = (by: Tend, of: Tend, gated: Gated): Promise<Answer> =>
  by.call("safety-rules.alwaysAllow", { call: recordOf(of, gated) });

const refusedWith = (answer: Answer): readonly [string, string] =>
  answer.kind === "refused"
    ? [answer.refusal.kind.kind, answer.refusal.why]
    : [answer.kind, ""];

test("only the person may keep an Always allow: a Tendy asking for one is refused", async () => {
  const { builderTend } = planted();
  expect(
    refusedWith(
      await always(builderTend, builderTend, command("make deploy-docs")),
    ),
  ).toEqual(["denied", PERSON_ONLY]);
});

test("a call whose words would read as a pattern is refused, saying so, for each form a pattern takes", async () => {
  const { builderTend, person } = planted();
  const answers = await Promise.all(
    ["ls *", "cat {cwd}/notes", "~/bin/sync"].map((line) =>
      always(person, builderTend, command(line)),
    ),
  );
  expect(answers.map(refusedWith)).toEqual([
    ["invalid", READS_AS_PATTERN],
    ["invalid", READS_AS_PATTERN],
    ["invalid", READS_AS_PATTERN],
  ]);
});

test("a call a deny rule covers is refused, since a decision does not outweigh a deny", async () => {
  const { builderTend, person } = planted();
  expect(
    refusedWith(await always(person, builderTend, command("rm -r build"))),
  ).toEqual([
    "invalid",
    "A decision cannot let this exact call through (Matched rm -r *), so nothing was kept. Allow it once instead.",
  ]);
});

test("a plain call answers the decision that allows exactly it, for every role, and does not end", async () => {
  const { builderTend, person } = planted();
  const answer = await always(person, builderTend, command("make deploy-docs"));
  const decision: Json = {
    says: "Always allow make deploy-docs, as the person answered when Safety refused it",
    grants: { kind: "allow", on: "command", pattern: "make deploy-docs" },
    role: null,
    until: { kind: "never" },
  };
  expect(answer).toEqual(doneAll({ decision }));
});

test("a program's read of a file under the home folder keeps a decision on the file's whole path, and that decision lets the same read through", async () => {
  const { g, builderTend, person } = planted();
  g.world.env.set("HOME", "/home/alder");
  const read: Gated = {
    kind: "program",
    tool: "Read",
    input: { file_path: "/home/alder/notes/whole.md" },
    callKind: "read",
    subject: "/home/alder/notes/whole.md",
    cwd: "/home/alder/work",
  };
  const answer = await always(person, builderTend, read);
  const decision = (answer.kind === "done"
    ? answer.done.decision
    : null) as unknown as Decision;
  const call: GatedCall = {
    check: "check-5" as CheckId,
    caller: builderTend.caller,
    gated: read,
    at: "2026-01-05T09:00:00.000Z",
    madeBy: { kind: "caller" },
  };
  const judged = ruleOn(call, {
    rules: [commands([], [], [], [])],
    narrow: null,
    home: "/home/alder",
    decisions: [decision],
  });
  expect(decision.grants).toEqual({
    kind: "allow",
    on: "read",
    pattern: "/home/alder/notes/whole.md",
  });
  expect(judged.kind === "ruled" ? judged.ruling.kind : judged.kind).toBe(
    "allow",
  );
});

test("a tool call whose input holds free text is refused for Always allow so the text is never saved as a rule", async () => {
  const { builderTend, person } = planted();
  const answer = await always(person, builderTend, {
    kind: "tool",
    call: "messages.mail" as never,
    input: { to: "elm", body: "Hello there, please check this" },
    onlyReads: false,
  });
  expect(refusedWith(answer)).toEqual([
    "invalid",
    "This call's input holds free text, so Always allow would only match that exact text and keep it in Settings. Allow it once instead.",
  ]);
});
