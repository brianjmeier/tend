import { expect, test } from "bun:test";

import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import safetyRulesToolkit from "./index";
import gardenToolkit from "../garden/index";
import tendyToolkit from "../tendy/index";
import boardToolkit from "../board/index";
import reviewer from "../../roles/safety-reviewer/index";

const MINUTE = 60_000;

const builder = defineRole({
  id: "builder",
  tools: [],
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

const planted = (): Garden => {
  const g = garden({
    toolkits: [safetyRulesToolkit, gardenToolkit, tendyToolkit, boardToolkit],
    roles: [reviewer, builder],
  });
  g.choose("safety-rules.rules", {
    bash: { deny: ["make deploy*", "rm -r *"] },
  });
  g.world.env.set("HOME", "/Users/person");
  return g;
};

const idOf = (tend: Tend): TendyId =>
  tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : ("" as TendyId);

type Row = {
  readonly title: string;
  readonly word: string | null;
  readonly tone: string;
  readonly address: string | null;
  readonly end: string;
  readonly opens: string | null;
  readonly press: unknown;
};

const listed = (g: Garden, tendy: TendyId): Json | null => {
  const read = g.reading(tendy, "safety-rules.refused", {});
  return read === null || read.kind !== "read" ? null : read.value;
};

const rowsOn = (g: Garden, tendy: TendyId): readonly Row[] =>
  (
    (listed(g, tendy) as { readonly items: readonly Row[] } | null)?.items ?? []
  ).map(({ title, word, tone, address, end, opens, press }) => ({
    title,
    word,
    tone,
    address,
    end,
    opens,
    press,
  }));

test("the refused calls are listed newest first, each by its Tendy's name, opening it, with the reason, the call and how long ago, and no press", async () => {
  const g = planted();
  const [first, second] = [g.wear("builder"), g.wear("builder")];
  await g.own(idOf(first), {
    kind: "command",
    line: "make deploy",
    cwd: "/repo",
  });
  await g.advance(3 * MINUTE);
  await g.own(idOf(second), {
    kind: "command",
    line: "rm -r build",
    cwd: "/repo",
  });
  await g.advance(MINUTE);
  const name = (tend: Tend): string =>
    g.roster.roster().entries.find((one) => one.id === idOf(tend))!.name;
  expect(rowsOn(g, g.home)).toEqual([
    {
      title: name(second),
      word: "Matched rm -r *",
      tone: "warn",
      address: "rm -r build",
      end: "1 min ago",
      opens: idOf(second),
      press: null,
    },
    {
      title: name(first),
      word: "Matched make deploy*",
      tone: "warn",
      address: "make deploy",
      end: "4 min ago",
      opens: idOf(first),
      press: null,
    },
  ]);
});

test("the list is named Safety, and with nothing refused it is an empty list, so the region shows its heading and an empty line", async () => {
  const g = planted();
  await g.advance(MINUTE);
  expect(listed(g, g.home)).toEqual({
    from: "Safety",
    groups: [{ name: "Safety", waits: false }],
    items: [],
  });
});

test("a garden lists only the refusals of the Tendies in its own tree and none where nothing in it was refused, and Home lists them all", async () => {
  const g = planted();
  const [lead, apart, quiet] = [
    g.wear("builder"),
    g.wear("builder"),
    g.wear("builder"),
  ];
  await g.own(idOf(lead), {
    kind: "command",
    line: "make deploy",
    cwd: "/repo",
  });
  await g.own(idOf(apart), {
    kind: "command",
    line: "make deploy now",
    cwd: "/repo",
  });
  for (const tend of [lead, apart, quiet]) {
    await tend.propose({
      kind: "add",
      region: {
        id: "safety",
        title: "Safety",
        component: "bound-list",
        source: { name: "safety-rules.refused", params: {} },
      },
    });
    g.lock(idOf(tend));
  }
  await g.advance(MINUTE);
  const calls = (tendy: TendyId): readonly (string | null)[] =>
    rowsOn(g, tendy).map((row) => row.address);
  expect([
    calls(g.home),
    calls(idOf(lead)),
    calls(idOf(apart)),
    listed(g, idOf(quiet)),
  ]).toEqual([
    ["make deploy now", "make deploy"],
    ["make deploy"],
    ["make deploy now"],
    { from: "Safety", kind: "not here" },
  ]);
});
