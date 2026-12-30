import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { OFF_IN_PROGRAMS } from "../apps/daemon/src/mcp-proxy/programs";
import { loadRegistry, type Registry } from "../apps/daemon/src/registry/index";
import { forInspection } from "../apps/daemon/src/registry/provided";
import {
  PROCEDURES,
  RoleId,
  type ToolOf,
} from "../packages/protocol/src/index";
import { roleHeld } from "../packages/tend/src/holding";
import { CallName, callsNamed } from "../packages/tend/src/ids";
import { realWorld } from "../packages/world/src/real";

const ROOT = resolve(import.meta.dir, "..");

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [ROOT],
    forInspection(),
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return loaded.registry;
};

const shipped = (code: Registry, call: string): boolean => {
  const parsed = CallName.parse(call);
  if (parsed.kind === "refused") return false;
  return code.tool(parsed.id) !== null;
};

test("tools and skills name only tools in the shipped registry, and Tend's own settings", async () => {
  const code = await registry();
  const settings: readonly string[] = [OFF_IN_PROGRAMS];
  const says = code
    .toolkits()
    .flatMap((toolkit) =>
      Object.entries(toolkit.tools).map(
        ([name, tool]) => [`${toolkit.id}.${name}`, tool.says] as const,
      ),
    );
  const skills = code
    .roles()
    .flatMap((info) =>
      (code.role(info.id)?.skills ?? []).map(
        (skill) => [`${info.id}'s ${skill.name}`, skill.body] as const,
      ),
    );
  const shared = code
    .toolkits()
    .flatMap((kit) =>
      kit.skills.map(
        (skill) => [`${kit.id}'s ${skill.name}`, skill.body] as const,
      ),
    );
  const unknown = [...says, ...skills, ...shared].flatMap(([where, words]) =>
    callsNamed(words)
      .filter((call) => !shipped(code, call) && !settings.includes(call))
      .map((call) => `${where} names ${call}`),
  );
  expect(unknown).toEqual([]);
});

test("every call each shipped role picks is a tool in the shipped registry", async () => {
  const code = await registry();
  const unknown = code
    .roles()
    .flatMap((info) =>
      (code.role(info.id)?.tools ?? [])
        .filter((call) => !shipped(code, String(call)))
        .map((call) => `${info.id} picks ${call}`),
    );
  expect([code.roles().length > 0, unknown]).toEqual([true, []]);
});

const procedureTools = Object.values<{ readonly tool: ToolOf | null }>(
  PROCEDURES,
).flatMap((one) => (one.tool === null ? [] : [one.tool]));

test("a tool made from a procedure is meant to be called unasked exactly when its procedure says so", async () => {
  const code = await registry();
  expect(
    procedureTools.filter(
      (tool) =>
        code.tool(CallName.spelled(tool.call))?.calledUnasked !==
        tool.calledUnasked,
    ),
  ).toEqual([]);
});

test("each shipped role starts with every tool it holds that is meant to be called unasked, and searches for others, but for one that names its tools as only", async () => {
  const code = await registry();
  const listings = code.roles().map((info) => {
    const listed = code.listing(info.id);
    const unasked = listed.filter(
      (one) => code.tool(one.call)?.calledUnasked === true,
    );
    return {
      role: String(info.id),
      holdsUnasked: unasked.length > 0,
      missing: unasked.filter((one) => !one.upfront).map((one) => one.mcp),
      searches: listed.some((one) => !one.upfront),
    };
  });
  expect(listings).toEqual(
    code.roles().map((info) => {
      const holdsMore = code.role(info.id)!.baseTools === "all";
      return {
        role: String(info.id),
        holdsUnasked: holdsMore,
        missing: [],
        searches: holdsMore,
      };
    }),
  );
});

test("the Reader has one pair of reading tools and no assigner's receiver", async () => {
  const code = await registry();
  const calls = roleHeld(code, RoleId.spelled("reader")).tools.map((one) =>
    String(one.call),
  );
  expect(
    calls
      .filter(
        (call) => call.startsWith("reading.") || call === "reviewers.checked",
      )
      .sort(),
  ).toEqual(["reading.answer", "reading.waiting"]);
});

test("every role a person talks to holds every board tool, so anything the person can do on a board it can do too. Safety's reviewer holds none", async () => {
  const code = await registry();
  const board = code.toolkits().find((toolkit) => toolkit.id === "board")!;
  const every = Object.keys(board.tools)
    .map((tool) => `board.${tool}`)
    .sort();
  const boardHeld = (id: string): readonly string[] =>
    [
      ...new Set(
        roleHeld(code, id as never)
          .tools.map((one) => String(one.call))
          .filter((call) => call.startsWith("board.")),
      ),
    ].sort();
  expect([
    every.includes("board.page"),
    every.includes("board.reveal"),
  ]).toEqual([true, true]);
  expect(
    [
      "agent",
      "builder",
      "fixer",
      "gardener",
      "reader",
      "reviewer",
      "safety-reviewer",
      "settings-keeper",
      "swarm-garden",
    ].map((id) => [id, boardHeld(id)]),
  ).toEqual([
    ["agent", every],
    ["builder", every],
    ["fixer", every],
    ["gardener", every],
    ["reader", every],
    ["reviewer", every],
    ["safety-reviewer", []],
    ["settings-keeper", every],
    ["swarm-garden", every],
  ]);
});

test("every shipped role that holds board.note receives the visual-kit skill via holding", async () => {
  const code = await registry();
  const checked = code.roles().map((info) => {
    const held = roleHeld(code, info.id);
    const hasNote = held.tools.some((one) => one.call === "board.note");
    const hasSkill = held.skills.some(
      (one) => String(one.name) === "visual-kit",
    );
    return [String(info.id), hasNote, hasSkill] as const;
  });
  expect(
    checked.filter(([, hasNote, hasSkill]) => hasNote && !hasSkill),
  ).toEqual([]);
  expect(checked.some(([, hasNote, hasSkill]) => hasNote && hasSkill)).toBe(
    true,
  );
});

test("every shipped role that holds files.give also holds board.note, so files.give's word to draw on the board instead is a thing that role can do", async () => {
  const code = await registry();
  const giving = code.roles().flatMap((info) => {
    const calls = roleHeld(code, info.id).tools.map((one) => String(one.call));
    return calls.includes("files.give")
      ? [[info.id, calls.includes("board.note")] as const]
      : [];
  });
  expect([
    giving.length > 0,
    giving.filter(([, notes]) => !notes).map(([id]) => id),
  ]).toEqual([true, []]);
});

test("every shipped role that holds a board tool whose words say to read board.sources also holds board.sources, so those words name a thing that role can do", async () => {
  const code = await registry();
  const pointing = code
    .toolkits()
    .flatMap((toolkit) =>
      Object.entries(toolkit.tools).flatMap(([name, tool]) =>
        tool.says.includes("board.sources") && name !== "sources"
          ? [`${toolkit.id}.${name}`]
          : [],
      ),
    );
  const told = code.roles().flatMap((info) => {
    const calls = roleHeld(code, info.id).tools.map((one) => String(one.call));
    return calls.some((call) => pointing.includes(call))
      ? [[info.id, calls.includes("board.sources")] as const]
      : [];
  });
  expect([
    pointing.length > 0,
    told.length > 0,
    told.filter(([, reads]) => !reads).map(([id]) => id),
  ]).toEqual([true, true, []]);
});

test("every shipped role that mails a Tendy can also tell it an fyi, and take that fyi back", async () => {
  const code = await registry();
  const mailing = code.roles().flatMap((info) => {
    const role = code.role(info.id);
    return role !== null &&
      role.tools.includes(CallName.spelled("messages.mail"))
      ? [role]
      : [];
  });
  expect(mailing.length).toBeGreaterThan(0);
  expect(
    mailing
      .filter(
        (role) =>
          !role.tools.includes(CallName.spelled("messages.fyi")) ||
          !role.tools.includes(CallName.spelled("messages.unfyi")),
      )
      .map((role) => role.id),
  ).toEqual([]);
});
