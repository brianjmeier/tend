import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchGuidance } from "../../../apps/daemon/src/runs/index";
import { renderGuidance } from "../../../packages/programs/src/guidance";
import {
  listedOf,
  loadRegistry,
} from "../../../apps/daemon/src/registry/index";
import { forInspection } from "../../../apps/daemon/src/registry/provided";
import { realWorld } from "../../../packages/world/src/real";
import { roleHeld } from "../../../packages/tend/src/holding";
import { ToolkitId } from "../../../packages/tend/src/ids";
import type { Role } from "../../../packages/tend/src/role";
import { TendyId } from "../../../packages/protocol/src/index";

const GARDEN = TendyId.spelled("t-home");

// What a garden adds to a role under "Each role's toolkits here".
export const loadRole = async (role: Role, carries: readonly string[] = []) => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [resolve(import.meta.dir, "../../..")],
    forInspection(),
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  const { registry } = loaded;
  const added = carries.map(ToolkitId.spelled);
  const missing = added.find((id) => registry.toolkit(id) === null);
  if (missing !== undefined) throw new Error("No toolkit called " + missing);
  const held = roleHeld(
    registry,
    role.id,
    added.map((toolkit) => ({ role: role.id, toolkit, at: GARDEN })),
  );
  return { skills: held.skills, tools: listedOf(held) };
};

export const installRole = (
  role: Role,
  dir: string,
  loaded: Inventory,
  brief: string,
  pi: boolean,
) => {
  const { skills } = loaded;
  const folder = pi ? dir : join(dir, "claude-code");
  if (!pi) {
    mkdirSync(join(folder, ".claude-plugin"), { recursive: true });
    writeFileSync(
      join(folder, ".claude-plugin/plugin.json"),
      JSON.stringify({ name: "tend" }),
    );
  }
  const paths = skills.map((skill) => {
    const path = join(folder, "skills", skill.name);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "SKILL.md"), skill.body);
    return path;
  });
  const guidance = renderGuidance(
    launchGuidance({ skills, brief }, role.programTools),
    "`mcp__tend__<tool>`",
  );
  return { folder, paths, guidance };
};

export type Inventory = Awaited<ReturnType<typeof loadRole>>;
