import { expect, test } from "bun:test";
import { resolve } from "node:path";

import { loadRegistry } from "../apps/daemon/src/registry/index";
import { launchGuidance } from "../apps/daemon/src/runs/index";
import { forInspection } from "../apps/daemon/src/registry/provided";
import { roleHeld } from "../packages/tend/src/holding";
import { realWorld } from "../packages/world/src/real";

const ROOT = resolve(import.meta.dir, "..");

const SHIPPED = [
  "agent",
  "builder",
  "fixer",
  "gardener",
  "reader",
  "reviewer",
  "safety-reviewer",
  "settings-keeper",
  "swarm-garden",
];

test("prints, for each shipped role, the tools it holds and the characters a Tendy wearing it always reads: its tools' descriptions and its first words", async () => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [ROOT],
    forInspection(),
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  const code = loaded.registry;
  const rows = code.roles().flatMap((info) => {
    const role = code.role(info.id);
    if (role === null) return [];
    const listed = code.listing(info.id);
    const says = listed.reduce((sum, tool) => sum + tool.says.length, 0);
    const guidance = launchGuidance(
      { skills: roleHeld(code, info.id).skills, brief: "" },
      role.programTools,
    ).items.join("\n\n").length;
    return [
      {
        role: String(info.id),
        tools: listed.length,
        says,
        guidance,
        total: says + guidance,
      },
    ];
  });
  console.table(rows);
  expect(rows.map((row) => row.role).sort()).toEqual(SHIPPED);
});
