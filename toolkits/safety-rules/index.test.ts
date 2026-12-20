import { expect, test } from "bun:test";

import {
  defineRole,
  doneAll,
  type Answer,
  type CheckId,
  type GatedCall,
  type Json,
  type Tend,
} from "tend";
import { garden, type Garden } from "tend/testing";

import safetyRulesToolkit, { safetyRules } from "./index";

const CALLS = ["safety-rules.classify", "safety-rules.decisions"];
const HOME = "/Users/person";

const planted = () => {
  const builder = defineRole({
    id: "builder",
    tools: CALLS,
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
  return { g };
};

const homed = (g: Garden, home: string): void => g.world.env.set("HOME", home);

const write = (tend: Tend, path: string, value: Json | string): Promise<void> =>
  tend.world.files.writeAtomic(
    path,
    new TextEncoder().encode(
      typeof value === "string" ? value : JSON.stringify(value),
    ),
  );

const ready = (g: Garden, tend: Tend, rules: Json): void => {
  g.choose("safety-rules.rules", rules);
  homed(g, HOME);
};

const READ_ONLY_GIT = {
  says: "Read-only git is fine for everyone this month.",
  grants: { kind: "readOnlyGit" },
  role: null,
  until: { kind: "at", at: "2026-02-01T00:00:00.000Z" },
};

const LAST_YEAR = { kind: "at", at: "2025-01-01T00:00:00.000Z" };

const fieldOf = (answer: Answer | null, field: string): Json => {
  if (answer === null || answer.kind !== "done")
    throw new Error(`no done answer: ${JSON.stringify(answer)}`);
  return answer.done[field] ?? null;
};

const STARTS = {
  says: "",
  grants: { kind: "allow", on: "command", pattern: "" },
  role: null,
  until: { kind: "at", at: "" },
};

const declaredAs = (id: string) => {
  const declared = safetyRulesToolkit.settings.find(
    (setting) => String(setting.id) === id,
  );
  if (declared === undefined) throw new Error(`the tool declares no ${id}`);
  return declared;
};

test("the decisions are a list setting the person chooses on a garden, titled by what each says, empty until chosen, and a new one starts as a decision with nothing filled in", () => {
  const declared = declaredAs("safety-rules.decisions");
  expect([
    declared.default,
    declared.control.kind === "list"
      ? [declared.control.titledBy, declared.control.starts]
      : null,
  ]).toEqual([[], ["says", STARTS]]);
});

test("a decision's fields say what they are: its words and its pattern are typed, what it grants and on what are chosen, its role is a role or every role, it ends at a moment or never, and a row names which", () => {
  const { control } = declaredAs("safety-rules.decisions");
  const fields = control.kind === "list" ? control.fields : [];
  expect(
    fields.map((field) => [
      field.path.join("."),
      field.label,
      field.control.kind,
    ]),
  ).toEqual([
    ["says", "Says", "text"],
    ["grants.kind", "Grants", "select"],
    ["grants.on", "On", "select"],
    ["grants.pattern", "Pattern", "text"],
    ["role", "Role", "role"],
    ["until.kind", "Ends", "select"],
    ["until.at", "Until", "moment"],
  ]);
  expect(fields.find((field) => field.path[0] === "role")?.control).toEqual({
    kind: "role",
    none: "Every role",
  });
  expect(
    fields.find((field) => field.path.join(".") === "until.kind")?.control,
  ).toEqual({
    kind: "select",
    options: [
      { value: "at", words: "Ends at a set time" },
      { value: "never", words: "Does not end, until you remove it" },
    ],
  });
  expect(control.kind === "list" ? control.shows : null).toEqual([
    ["until", "kind"],
    ["until", "at"],
  ]);
});

test("what a decision is on and its pattern apply only where it allows or refuses, for read-only git needs neither", () => {
  const { control } = declaredAs("safety-rules.decisions");
  const fields = control.kind === "list" ? control.fields : [];
  expect(fields.map((field) => [field.path.join("."), field.when])).toEqual([
    ["says", null],
    ["grants.kind", null],
    ["grants.on", { path: ["grants", "kind"], is: ["allow", "refuse"] }],
    ["grants.pattern", { path: ["grants", "kind"], is: ["allow", "refuse"] }],
    ["role", null],
    ["until.kind", null],
    ["until.at", { path: ["until", "kind"], is: ["at"] }],
  ]);
});

test("a decision kept before its fields were declared is written back as it is, and one whose role is not a role's id is refused by its field, naming it", () => {
  const { g } = planted();
  const kept = [
    READ_ONLY_GIT,
    { ...READ_ONLY_GIT, says: "Fixers may read git.", role: "fixer" },
  ];
  g.choose("safety-rules.decisions", kept);
  expect(() =>
    g.choose("safety-rules.decisions", [
      ...kept,
      { ...READ_ONLY_GIT, role: "Night Owl" },
    ]),
  ).toThrow(
    "the setting safety-rules.decisions is edited with a list field, which cannot write",
  );
});

test("a new decision whose until names no zone is refused when written, in the words its Until field uses, and one with its zone is written", () => {
  const { g } = planted();
  const declared = declaredAs("safety-rules.decisions");
  const whole = {
    id: declared.id,
    path: [],
    label: declared.label,
    value: [],
    control: declared.control,
  };
  const unzoned = {
    ...READ_ONLY_GIT,
    says: "Zoneless.",
    until: { kind: "at", at: "2099-01-31T17:00:00" },
  };
  expect(() => g.write(whole, [READ_ONLY_GIT, unzoned])).toThrow(
    `item 2's Until: a moment is a date and a time with its zone, like 2027-01-31T17:00:00Z, and "2099-01-31T17:00:00" is not one`,
  );
  g.write(whole, [
    READ_ONLY_GIT,
    { ...unzoned, until: { kind: "at", at: "2099-01-31T17:00:00+01:00" } },
    { ...unzoned, says: "Endless.", until: { kind: "never" } },
  ]);
});

test("the decisions accept a list in which every item is a decision, one whose time has passed too", () => {
  const { refuses } = declaredAs("safety-rules.decisions");
  const passed = {
    ...READ_ONLY_GIT,
    says: "Git was fine last year.",
    until: LAST_YEAR,
  };
  expect([
    refuses([]),
    refuses([READ_ONLY_GIT, passed, { ...READ_ONLY_GIT, role: "fixer" }]),
  ]).toEqual([null, null]);
});

test("the decisions refuse a list with an item that is not a decision, naming the first by its title, or by its place where it has none, in the words a skipped item is named by", () => {
  const { refuses } = declaredAs("safety-rules.decisions");
  const undated = { ...READ_ONLY_GIT, says: "Undated.", until: "soon" };
  expect(refuses([READ_ONLY_GIT, undated, "not a decision"])).toBe(
    '"Undated." (item 2) is not a decision: choose the time it ends, or that it does not end until you remove it',
  );
  expect(refuses([READ_ONLY_GIT, "not a decision", undated])).toBe(
    "item 2 is not a decision: it is not an object",
  );
  expect(refuses([STARTS])).toBe("item 1 is not a decision: says needs words");
  expect(refuses([{ ...STARTS, says: "make is fine" }])).toBe(
    '"make is fine" (item 1) is not a decision: choose the time it ends, or that it does not end until you remove it',
  );
  expect(
    refuses([{ ...STARTS, says: "make is fine", until: READ_ONLY_GIT.until }]),
  ).toBe(
    '"make is fine" (item 1) is not a decision: grants.pattern needs a pattern',
  );
});

test("a decision kept with a bare time, opened in Settings and given Ends at a set time with no time yet, is refused in words that say what to choose", () => {
  const { refuses } = declaredAs("safety-rules.decisions");
  const kept = {
    ...READ_ONLY_GIT,
    says: "git was fine",
    until: "2027-01-31T17:00:00.000Z",
  };
  expect([
    refuses([kept]),
    refuses([{ ...kept, until: { kind: "at" } }]),
    refuses([{ ...kept, until: {} }]),
  ]).toEqual([
    null,
    '"git was fine" (item 1) is not a decision: choose the time it ends, or that it does not end until you remove it',
    '"git was fine" (item 1) is not a decision: choose when it ends: at a set time, or not until you remove it',
  ]);
});

test("the decisions call lists those in force for the caller's garden, and names each item that is not a decision", async () => {
  const { g } = planted();
  const reader = g.wear("builder");
  expect(await reader.call("safety-rules.decisions", {})).toEqual(
    doneAll({ decisions: [], skipped: [] }),
  );
  const ended = {
    ...READ_ONLY_GIT,
    says: "Git was fine last year.",
    until: LAST_YEAR,
  };
  const forFixers = {
    ...READ_ONLY_GIT,
    says: "Fixers may read git.",
    role: "fixer",
  };
  g.choose("safety-rules.decisions", [
    READ_ONLY_GIT,
    ended,
    forFixers,
    { says: "No grants." },
  ]);
  expect(await reader.call("safety-rules.decisions", {})).toEqual(
    doneAll({
      decisions: [READ_ONLY_GIT, forFixers],
      skipped: [
        '"No grants." (item 4) is skipped: choose the time it ends, or that it does not end until you remove it',
      ],
    }),
  );
});

test("classify judges a command by the shared rules, the repository's own, and the decisions in force", async () => {
  const { g } = planted();
  const tend = g.wear("builder");
  ready(g, tend, {
    bash: { allow: ["make *"], denyAbsolute: ["~/.config/tend/*"] },
  });
  await write(tend, "/repo/.pi/permissions.json", {
    bash: { deny: ["make deploy*"] },
  });
  await write(tend, "/garbled/.pi/permissions.json", "{ not json");
  const classify = async (command: string, cwd: string) =>
    tend.call("safety-rules.classify", { command, cwd });
  expect(await classify("make deploy", "/repo")).toEqual(
    doneAll({ answer: "refuse", reason: "Matched make deploy*" }),
  );
  expect(await classify("make deploy", "/elsewhere")).toEqual(
    doneAll({ answer: "allow", reason: "Matched make *" }),
  );
  expect(await classify("make deploy", "/garbled")).toEqual(
    doneAll({ answer: "allow", reason: "Matched make *" }),
  );
  expect(await classify(`${HOME}/.config/tend/x.sh`, "/repo")).toEqual(
    doneAll({
      answer: "refuse",
      reason: "Matched absolute deny ~/.config/tend/*",
    }),
  );
  expect(await classify("git log -1", "/repo")).toEqual(
    doneAll({
      answer: "review",
      reason: "No allow, deny or check rule matched.",
    }),
  );
  g.choose("safety-rules.decisions", [
    { ...READ_ONLY_GIT, until: LAST_YEAR },
    { ...READ_ONLY_GIT, role: "fixer" },
    "not a decision",
  ]);
  expect(await classify("git log -1", "/repo")).toEqual(
    doneAll({
      answer: "review",
      reason: "No allow, deny or check rule matched.",
    }),
  );
  g.choose("safety-rules.decisions", [READ_ONLY_GIT]);
  expect(await classify("git log -1", "/repo")).toEqual(
    doneAll({
      answer: "allow",
      reason: `Decision "${READ_ONLY_GIT.says}": read-only git`,
    }),
  );
});

test("the rules accept what the rules decoder reads, rows and the object they were once kept as, and refuse in its words what it does not", () => {
  const { refuses } = declaredAs("safety-rules.rules");
  expect([
    refuses(declaredAs("safety-rules.rules").default),
    refuses([{ kind: "command", tier: "allow", pattern: "ls" }]),
    refuses([{ bash: { allow: ["ls"] } }]),
  ]).toEqual([null, null, null]);
  expect([
    refuses([{ bash: { allow: "ls" } }]),
    refuses(["ls"]),
    refuses([{ kind: "files", tier: "allow", pattern: "ls" }]),
  ]).toEqual([
    "bash.allow must be a list of patterns",
    'rule 1 is the text "ls", and a rule is an object of kind, tier and pattern',
    "rule 1's kind is none of command, tool, edit, read, mcp, web, other",
  ]);
});

test("the rules are a list of rows, each the calls it covers, what then happens and a pattern, titled by its pattern and empty until chosen", () => {
  const { control, default: fallen } = declaredAs("safety-rules.rules");
  const fields = control.kind === "list" ? control.fields : [];
  expect([
    fallen,
    control.kind === "list"
      ? [control.titledBy, control.shows, control.starts]
      : null,
  ]).toEqual([
    [],
    [
      "pattern",
      [["kind"], ["tier"]],
      { kind: "command", tier: "allow", pattern: "" },
    ],
  ]);
  expect(
    fields.map((field) => [
      field.path.join("."),
      field.label,
      field.control.kind,
    ]),
  ).toEqual([
    ["kind", "Calls", "select"],
    ["tier", "Then", "select"],
    ["pattern", "Pattern", "text"],
  ]);
  expect(
    safetyRulesToolkit.settings.map((setting) => String(setting.id)),
  ).toEqual([
    "safety-rules.rules",
    "safety-rules.decisions",
    "safety-rules.policy",
  ]);
});

test("with nothing chosen the empty rules allow and deny nothing, so a command goes to review; without HOME, or with a value that is not rules, classify refuses rather than judge", async () => {
  const { g } = planted();
  const tend = g.wear("builder");
  const classified = async () =>
    tend.call("safety-rules.classify", { command: "ls", cwd: "/repo" });
  expect(fieldOf(await classified(), "reason")).toBe(
    "Safety needs HOME to expand ~/ in its rules.",
  );
  homed(g, HOME);
  expect(await classified()).toEqual(
    doneAll({
      answer: "review",
      reason: "No allow, deny or check rule matched.",
    }),
  );
  g.choose("safety-rules.rules", { bash: { allow: "ls" } });
  expect(await classified()).toEqual(
    doneAll({
      answer: "refuse",
      reason:
        "safety-rules.rules is not rules (bash.allow must be a list of patterns), so Safety judges nothing: choose it again in settings",
    }),
  );
  g.choose("safety-rules.rules", ["ls"]);
  expect(fieldOf(await classified(), "reason")).toBe(
    'safety-rules.rules is not rules (rule 1 is the text "ls", and a rule is an object of kind, tier and pattern), so Safety judges nothing: choose it again in settings',
  );
  g.choose("safety-rules.rules", "shred *");
  expect(fieldOf(await classified(), "reason")).toBe(
    'safety-rules.rules is not rules (rule 1 is the text "shred *", and a rule is an object of kind, tier and pattern), so Safety judges nothing: choose it again in settings',
  );
});

test("the Safety tool's rule answers a gated call with safetyRules.rule, over the decisions chosen for the caller's garden", async () => {
  const { g } = planted();
  const role = g.wear("builder");
  ready(g, role, { bash: { allow: ["ls*"] } });
  g.choose("safety-rules.decisions", [
    {
      says: "make is fine for Builders.",
      grants: { kind: "allow", on: "command", pattern: "make *" },
      role: "builder",
      until: "2026-02-01T00:00:00.000Z",
    },
  ]);
  const call = (line: string): GatedCall => ({
    check: "check-9" as CheckId,
    caller: role.caller,
    gated: { kind: "command", line, cwd: "/repo" },
    at: "2026-01-05T09:00:00.000Z",
    madeBy: { kind: "caller" },
  });
  expect(await safetyRules.rule(role, call("ls -la"))).toEqual({
    kind: "ruled",
    ruling: { kind: "allow", reason: "Matched ls*", words: null },
  });
  expect(await safetyRules.rule(role, call("make test"))).toEqual({
    kind: "ruled",
    ruling: {
      kind: "allow",
      reason: 'Decision "make is fine for Builders.": Matched make *',
      words: null,
    },
  });
  expect(await safetyRules.rule(role, call("rm -r x"))).toEqual({
    kind: "review",
    reason: "No allow, deny or check rule matched.",
  });
  g.choose("safety-rules.rules", null);
  expect(await safetyRules.rule(role, call("ls -la"))).toEqual({
    kind: "review",
    reason: "No allow, deny or check rule matched.",
  });
});
