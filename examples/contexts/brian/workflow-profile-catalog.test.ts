import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { agentProgramsFor } from "../../../packages/tend/src/agents";
import { programAvailability } from "../../../apps/daemon/src/conversations/program-availability";

import { createWorkflowProfile } from "./lib/workflow-profile";

test.each(["pi", "claude-code", "codex", "opencode"])("a remote %s profile offers all four programs through its authored dev shell", (selected) => {
  const profile = createWorkflowProfile({ machine: "dev-brian", agentShell: "nix develop --command", program: selected, repositories: [], gcloudAuth: false, tunnels: false });
  const machine = profile.execution.machine();
  expect(machine.agent?.id).toBe(selected);
  const catalog = agentProgramsFor(machine);
  expect(catalog.map(program => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"]);
  for (const program of catalog) {
    const files = Object.fromEntries(Object.entries(program.files ?? {}).map(([name, source]) => [name, `/prepared/${createHash("sha256").update(source).digest("hex")}-${name}`]));
    const launch = program.command({ stateDir: "/state/session", files, environment: { HOME: "/home/me", PATH: "/usr/bin" } });
    expect(launch.executable).toBe("/bin/sh");
    expect(launch.args[1]).toContain("nix develop --command");
  }
});

test("the remote provider chooser judges the same shell executable each program launches", async () => {
  const profile = createWorkflowProfile({ machine: "dev-brian", agentShell: "nix develop --command", repositories: [], gcloudAuth: false, tunnels: false });
  const programs = agentProgramsFor(profile.execution.machine());
  const rows = await programAvailability({
    root: "/state/conversations", sessionId: "sess-123", programs, currentProgram: "pi", stateDir: "/state/conversations/sess-123",
    cwd: "/workspace", launchEnvironment: { HOME: "/home/me", PATH: "/usr/bin:/bin" },
    environmentFor: () => ({ PATH: "/adapter:/usr/bin:/bin", TEND_PI_PARENT_PATH: "/usr/bin:/bin" }),
    pathFor: () => "/usr/bin:/bin",
  });
  expect(rows.map(row => [row.id, row.state, row.available, row.reason])).toEqual([
    ["pi", "installed", true, "Dev shell · executable unverified"],
    ["claude-code", "installed", true, "Dev shell · executable unverified"],
    ["codex", "installed", true, "Dev shell · executable unverified"],
    ["opencode", "installed", true, "Dev shell · executable unverified"],
  ]);
});
