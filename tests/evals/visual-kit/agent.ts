import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchGuidance } from "../../../apps/daemon/src/runs/index";
import { renderGuidance } from "../../../packages/programs/src/guidance";
import { loadRegistry } from "../../../apps/daemon/src/registry/index";
import { forInspection } from "../../../apps/daemon/src/registry/provided";
import { realWorld } from "../../../packages/world/src/real";
import { roleHeld } from "../../../packages/tend/src/holding";
import agent from "../../../roles/agent";

export const loadAgent = async () => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [resolve(import.meta.dir, "../../..")],
    forInspection(),
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  const { registry } = loaded;
  const held = roleHeld(registry, agent.id);
  return { skills: held.skills, tools: registry.listing(agent.id) };
};

export const installAgent = (
  dir: string,
  loaded: Awaited<ReturnType<typeof loadAgent>>,
  brief: string,
  pi: boolean,
  visual: boolean,
) => {
  const skills = loaded.skills.filter(
    (skill) => visual || skill.name !== "visual-kit",
  );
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
    launchGuidance({ skills, brief }, agent.programTools),
    "`mcp__tend__<tool>`",
  );
  return { folder, paths, guidance };
};
