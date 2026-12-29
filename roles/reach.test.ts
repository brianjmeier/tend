import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { RoleId } from "../packages/protocol/src/index";
import { loadRegistry } from "../apps/daemon/src/registry/index";
import { forInspection } from "../apps/daemon/src/registry/provided";
import { roleHeld, withinReach } from "../packages/tend/src/holding";
import { realWorld } from "../packages/world/src/real";

const ROOT = resolve(import.meta.dir, "..");

const loaded = await loadRegistry(
  realWorld().files,
  (path) => import(path),
  [ROOT],
  forInspection(),
);
if (loaded.kind === "refused") throw new Error(loaded.why);
const code = loaded.registry;

const LIMITED = ["agent", "safety-reviewer"].map(RoleId.spelled);

test("every tool that changes something and a Tendy started with limited reach could wear says whether it reaches other Tendies", () => {
  const undecided = LIMITED.flatMap((role) =>
    roleHeld(code, role).tools.flatMap(({ call, tool }) =>
      tool !== null && !tool.onlyReads && tool.reachesTendies === undefined
        ? [`${role} ${call}`]
        : [],
    ),
  );
  expect(undecided).toEqual([]);
});

test("every shipped role holds the garden's tools but the safety reviewer, which holds its verdict, no other tool, skill or listener's toolkit", () => {
  const holds = (role: RoleId): boolean =>
    roleHeld(code, role).tools.some(
      ({ call }) => String(call) === "garden.peers",
    );
  const roles = code.roles().map((one) => one.id);
  expect(roles.filter((role) => !holds(role)).map(String)).toEqual([
    "safety-reviewer",
  ]);
  const reviewer = roleHeld(code, RoleId.spelled("safety-reviewer"));
  expect([
    reviewer.tools.map((one): string => one.call),
    reviewer.toolkits.map(String),
    reviewer.skills,
  ]).toEqual([["safety-rules.verdict"], ["safety-rules"], []]);
});

test("an Agent with limited reach changes only its own board, its looks, its line, its result and the Slack places it watches", () => {
  const held = withinReach(roleHeld(code, RoleId.spelled("agent")), "limited");
  expect(
    held.tools
      .filter(({ tool }) => tool !== null && !tool.onlyReads)
      .map(({ call }): string => call)
      .sort(),
  ).toEqual(
    [
      "board.add",
      "board.describe",
      "board.draw",
      "board.erase",
      "board.export",
      "board.move",
      "board.note",
      "board.page",
      "board.reopen",
      "board.resolve",
      "board.reveal",
      "board.scripted",
      "board.show",
      "garden.leaveResult",
      "messages.show",
      "messages.withdraw",
      "slack.unwatch",
      "slack.watch",
      "tendy.standing",
    ].sort(),
  );
});
