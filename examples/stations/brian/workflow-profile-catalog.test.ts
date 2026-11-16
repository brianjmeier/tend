import { stationIoFixture } from "./testing/station-io";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { agentProgramsFor } from "../../../packages/tend/src/agents";
import { programAvailability } from "../../../apps/daemon/src/conversations/program-availability";
import { launchSkillsOf } from "../../../apps/daemon/src/conversations/conversation-skills";

import { createWorkersProfile, createWorkflowExecution, createWorkflowProfile } from "./lib/workflow-profile";
import { shippedTmuxAuthoring } from "./lib/workflow-machine-authoring";
import { createShellsStation } from "./stations/shells/station";
import { createWorkersStation } from "./stations/workers/station";
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings";

test.each(["pi", "claude-code", "codex", "opencode"])("a remote %s profile offers all four programs through its authored dev shell", (selected) => {
  const profile = createWorkflowProfile({ machine: "dev-brian", agentShell: "nix develop --command", program: selected, repositories: [], gcloudAuth: false, tunnels: false }, stationIoFixture().io);
  const machine = profile.execution.machine();
  expect(machine.agent?.id).toBe(selected);
  const catalog = agentProgramsFor(machine);
  expect(catalog.map(program => program.id)).toEqual(["pi", "claude-code", "codex", "opencode"]);
  for (const program of catalog) {
    const files = Object.fromEntries(Object.entries(program.files ?? {}).map(([name, source]) => [name, `/prepared/${createHash("sha256").update(source).digest("hex")}-${name}`]));
    const launch = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/session", files, environment: { HOME: "/home/me", PATH: "/usr/bin" } });
    expect(launch.executable).toBe("/bin/sh");
    expect(launch.args[1]).toContain("nix develop --command");
  }
});

test("Google Cloud tools belong only to Workers' composition, never shared Day or PRs programs", () => {
  expect(EXAMPLE_WORKFLOW_SETTINGS.gcloudAuth).toBe(true);
  const shared = agentProgramsFor(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io).execution.machine());
  for (const program of shared) expect(Object.keys(program.files ?? {})).not.toContain("worker-gcloud-auth.ts");
  expect(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io).providers.gcloudAuth).toBe(false);
  expect(createWorkersProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io).providers.gcloudAuth).toBe(true);
  const olderTend = agentProgramsFor(createWorkersProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture({ stationAsks: false }).io).execution.machine());
  expect(Object.keys(olderTend.find((program) => program.id === "pi")?.files ?? {})).toContain("worker-gcloud-auth.ts");
  for (const program of olderTend.filter((program) => program.id !== "pi")) expect(Object.keys(program.files ?? {})).not.toContain("worker-gcloud-auth.ts");
});

test("replacing the one authoring value gives Workers, generated nodes and Shells the same configured terminal", () => {
  const io = stationIoFixture().io;
  const original = createWorkersProfile({ machine: "local", repositories: [], gcloudAuth: false, tunnels: false }, io);
  const authoring = shippedTmuxAuthoring({ host: "local", agent: original.execution.authoring.machine(true).agent!, agents: [], environmentDirectory: "/isolated/workflow-wrappers", runner: null });
  const profile = { ...original, execution: createWorkflowExecution(authoring, original.execution) };
  expect(createWorkersStation(profile, io).machine.terminal.id).toBe("tmux");
  expect(createShellsStation(profile).machine.terminal.id).toBe("tmux");
  expect(profile.execution.machine().agent?.id).toBe("pi");
  expect(profile.execution.authoring.materializeNodeMachine("/isolated/node").expression).toContain('tmux({ environmentDirectory: "/isolated/workflow-wrappers" })');
});

test("the remote provider chooser judges the same shell executable each program launches", async () => {
  const profile = createWorkflowProfile({ machine: "dev-brian", agentShell: "nix develop --command", repositories: [], gcloudAuth: false, tunnels: false }, stationIoFixture().io);
  const programs = agentProgramsFor(profile.execution.machine());
  const rows = await programAvailability({ newId: () => "catalog-launch",
    root: "/state/conversations", sessionId: "sess-123", programs, currentProgram: "pi", stateDir: "/state/conversations/sess-123",
    cwd: "/workspace", launchEnvironment: { HOME: "/home/me", PATH: "/usr/bin:/bin" },
    skillsFor: (program) => launchSkillsOf("/state/conversations/sess-123", Object.keys(program.skills ?? {}), undefined),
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
