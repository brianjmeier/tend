import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentProgram } from "tend";
import { codex, opencode, piTransport } from "tend/agents";

import { inShell, LITELLM_MODEL_DISCOVERY_SHA256, MODEL_DISCOVERY_FILE } from "./shell-agent";
import { createWorkflowProfile } from "./workflow-profile";

const programsIn = (shell: string): readonly AgentProgram[] => {
	const machine = createWorkflowProfile({ machine: "dev-example", repositories: [], agentShell: shell, gcloudAuth: false, tunnels: false }, stationIoFixture().io).execution.machine();
	return [machine.agent!, ...(machine.agents ?? [])];
};
const piIn = (shell: string): AgentProgram => programsIn(shell).find((program) => program.id === "pi")!;
const extensionAt = (directory: string): string => join(directory, `${LITELLM_MODEL_DISCOVERY_SHA256}-${MODEL_DISCOVERY_FILE}`);

const scratch = async (name: string, run: (directory: string) => Promise<void>): Promise<void> => {
	const directory = await mkdtemp(join(tmpdir(), name));
	try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
};

test("Brian's pi on a devbox loads model discovery and the tend workflow profile, and keeps its catalog cache", () => scratch("tend-shell-agent-", async (directory) => {
	await writeFile(join(directory, "pi"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
	await chmod(join(directory, "pi"), 0o700);
	const agent = piIn("/usr/bin/env");
	expect(agent.label).toBe("Pi");
	expect(agent.files?.[MODEL_DISCOVERY_FILE]).not.toContain("getApiKeyForProvider");
	expect(agent.files?.[MODEL_DISCOVERY_FILE]).not.toContain("fetch(");
	const command = agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory, files: { [MODEL_DISCOVERY_FILE]: extensionAt(directory) }, environment: { HOME: directory, XDG_STATE_HOME: directory } });
	expect(command.env?.TEND_LITELLM_CATALOG_CACHE).toBe(join(directory, "tend", "workers", "model-catalog", "catalog.json"));
	const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
	expect(result.status, result.stderr).toBe(0);
	expect(result.stdout.trim().split("\n")).toEqual(["--mode", "rpc", "--session", join(directory, "session.jsonl"), "--extension", extensionAt(directory), "--workflow-profile", "tend"]);
}));

test("a pinned old pi extension refuses before a child can launch", () => {
	const agent = piIn("nix develop --command");
	expect(() => agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/worker", files: { [MODEL_DISCOVERY_FILE]: "/prepared/old-litellm-models.js" } })).toThrow(/outdated/);
	expect(() => agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/worker" })).toThrow(/outdated/);
});

test("a session pinned on the previous, behaviour-identical extension still launches", () => {
	const agent = piIn("nix develop --command");
	const previous = `/state/worker/a8f84feebd4dc450f2b5977336c41283d15b903e5ad91167e3c7f5d751b43b1d-${MODEL_DISCOVERY_FILE}`;
	expect(() => agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/worker", files: { [MODEL_DISCOVERY_FILE]: previous }, environment: { HOME: "/home/x", XDG_STATE_HOME: "/state" } })).not.toThrow();
});

test("Pi inventory uses the launch's pinned model extension and public catalog cache", () => {
	const agent = piIn("/usr/bin/env");
	const environment = { HOME: "/home/fixture", XDG_STATE_HOME: "/state/fixture" };
	const files = { [MODEL_DISCOVERY_FILE]: extensionAt("/private/probe") };
	const discovery = agent.modelDiscovery!;
	const launch = discovery.command({ environment, files });
	expect(launch.env?.TEND_LITELLM_CATALOG_CACHE).toBe("/state/fixture/tend/workers/model-catalog/catalog.json");
	expect(launch.args).toContain("--no-session");
	expect(launch.args).not.toContain("--session");
	expect(() => discovery.command({ environment, files: { [MODEL_DISCOVERY_FILE]: "/private/old-models.js" } })).toThrow(/outdated/);
});

test("every program on a devbox runs through the one dev-shell launcher", () => {
	for (const program of programsIn("nix develop --command")) {
		const command = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/worker", files: Object.fromEntries(Object.keys(program.files ?? {}).map((name) => [name, `/prepared/${name === MODEL_DISCOVERY_FILE ? `${LITELLM_MODEL_DISCOVERY_SHA256}-` : ""}${name}`])), environment: { HOME: "/home/me" } });
		expect(command.executable, program.id).toBe("/bin/sh");
		expect(command.args[1], program.id).toContain('enter="nix develop --command"');
		expect(program.availabilityNote, program.id).toBe("Dev shell · executable unverified");
	}
});

test.each([
	["no flake in reach starts the program plainly", false, []],
	["a flake in reach starts the program inside the dev shell", true, ["entered the dev shell"]],
] as const)("%s", (_name, hasFlake, entered) => scratch("tend-shell-flake-", async (directory) => {
	const bin = join(directory, "bin");
	const checkout = join(directory, "checkout", "nested");
	await mkdir(bin);
	await mkdir(join(directory, "checkout", ".git"), { recursive: true });
	await mkdir(checkout);
	if (hasFlake) await writeFile(join(directory, "checkout", "flake.nix"), "{}\n");
	await writeFile(join(bin, "nix"), '#!/bin/sh\nshift 2\nprintf "entered the dev shell\\n"\nexec "$@"\n');
	await writeFile(join(bin, "agent"), '#!/bin/sh\nprintf "agent\\n"\n');
	await chmod(join(bin, "nix"), 0o700);
	await chmod(join(bin, "agent"), 0o700);
	const program = inShell({ id: "agent", effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "agent", args: [] }) }, "nix develop --command");
	const command = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory });
	const result = spawnSync(command.executable, command.args, { cwd: checkout, encoding: "utf8", env: { HOME: directory, PATH: `${bin}:/usr/bin:/bin`, TEND_PI_PARENT_PATH: "" } });
	expect(result.stderr).toBe("");
	expect(result.stdout.trim().split("\n")).toEqual([...entered, "agent"]);
}));

test("a machine without nix starts the program plainly", () => scratch("tend-shell-nonix-", async (directory) => {
	await writeFile(join(directory, "flake.nix"), "{}\n");
	await writeFile(join(directory, "agent"), '#!/bin/sh\nprintf "agent\\n"\n');
	await chmod(join(directory, "agent"), 0o700);
	const program = inShell({ id: "agent", effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "agent", args: [] }) }, "nix develop --command");
	const command = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory });
	const result = spawnSync(command.executable, command.args, { cwd: directory, encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
	expect(result.status).toBe(0);
	expect(result.stdout.trim()).toBe("agent");
}));

test("the conversation's skills reach pi through the dev shell", () => scratch("tend-shell-skills-", async (directory) => {
	await writeFile(join(directory, "pi"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
	await chmod(join(directory, "pi"), 0o700);
	const skills = { root: join(directory, "tend-skills"), names: ["day-assistant"] };
	const command = piIn("/usr/bin/env").command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory, files: { [MODEL_DISCOVERY_FILE]: extensionAt(directory) }, skills, environment: { HOME: directory } });
	const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
	expect(result.status, result.stderr).toBe(0);
	const args = result.stdout.trim().split("\n");
	expect(args[args.indexOf("--skill") + 1]).toBe(join(directory, "tend-skills", "skills", "day-assistant"));
}));

test("a program starts inside the dev shell with its arguments, environment and Tend bin intact", () => scratch("tend-shell-peer-", async (directory) => {
	const adapterBin = join(directory, "adapter");
	const devBin = join(directory, "dev");
	await mkdir(adapterBin);
	await mkdir(devBin);
	const shell = join(directory, "devshell");
	await writeFile(shell, '#!/bin/sh\nPATH="$FAKE_DEV_PATH"\nexport PATH\nexec "$@"\n');
	await chmod(shell, 0o700);
	const peer = join(devBin, "peer-cli");
	await writeFile(peer, '#!/bin/sh\nprintf "PATH=%s\\nAUTH_ROOT=%s\\n" "$PATH" "$AUTH_ROOT"\nprintf "ARG=%s\\n" "$@"\n');
	await chmod(peer, 0o700);
	const agent = inShell({ id: "peer", effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "peer-cli", args: ["--mode", "rpc"], env: { AUTH_ROOT: "/private/auth" } }) }, shell);
	const launch = agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory });
	expect(launch.env).toEqual({ AUTH_ROOT: "/private/auth" });
	const parent = "/usr/bin:/bin";
	const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: { HOME: directory, PATH: `${adapterBin}:${parent}`, TEND_PI_PARENT_PATH: parent, FAKE_DEV_PATH: devBin, ...launch.env } });
	expect(result.status).toBe(0);
	expect(result.stdout.trim().split("\n")).toEqual([`PATH=${adapterBin}:${devBin}`, "AUTH_ROOT=/private/auth", "ARG=--mode", "ARG=rpc"]);
}));

test.each([
	["codex", codex(), ["app-server"]],
	["opencode", opencode(), ["--pure", "models"]],
] as const)("%s discovers models through the dev shell when its CLI is absent outside it", (name, peer, args) => scratch("tend-shell-models-", async (directory) => {
	const devBin = join(directory, "dev");
	await mkdir(devBin);
	const shell = join(directory, "devshell");
	await writeFile(shell, '#!/bin/sh\nPATH="$FAKE_DEV_PATH"\nexport PATH\nexec "$@"\n');
	await chmod(shell, 0o700);
	const cli = join(devBin, name);
	await writeFile(cli, `#!/bin/sh\nprintf 'CLI=${name}\\n'\nprintf 'ARG=%s\\n' "$@"\n`);
	await chmod(cli, 0o700);
	const discovery = inShell(peer, shell).modelDiscovery;
	expect(discovery).toBeDefined();
	const launch = discovery!.command({ environment: {}, files: {} });
	expect(launch.executable).toBe("/bin/sh");
	const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: { HOME: directory, PATH: "/usr/bin:/bin", FAKE_DEV_PATH: devBin } });
	expect(result.status, result.stderr).toBe(0);
	expect(result.stdout.trim().split("\n")).toEqual([`CLI=${name}`, ...args.map(arg => `ARG=${arg}`)]);
}));

test("a launch naming TEND_PATH_FRONT keeps that directory first after the dev shell rewrites PATH", () => scratch("tend-shell-front-", async (directory) => {
	const adapterBin = join(directory, "adapter");
	const devBin = join(directory, "dev");
	const front = join(directory, "shim");
	for (const bin of [adapterBin, devBin, front]) await mkdir(bin);
	const shell = join(directory, "devshell");
	await writeFile(shell, '#!/bin/sh\nPATH="$FAKE_DEV_PATH:$PATH"\nexport PATH\nexec "$@"\n');
	await chmod(shell, 0o700);
	await writeFile(join(adapterBin, "pi"), '#!/bin/sh\nprintf "PATH=%s\\n" "$PATH"\n');
	await chmod(join(adapterBin, "pi"), 0o700);
	const launch = piIn(shell).command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory, files: { [MODEL_DISCOVERY_FILE]: extensionAt(directory) }, environment: { HOME: directory } });
	const parent = `${front}:/usr/bin:/bin`;
	const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: { HOME: directory, PATH: `${adapterBin}:${parent}`, TEND_PI_PARENT_PATH: parent, TEND_PATH_FRONT: front, FAKE_DEV_PATH: devBin } });
	expect(result.status, result.stderr).toBe(0);
	expect(result.stdout.trim()).toStartWith(`PATH=${adapterBin}:${front}:${devBin}:`);
}));

test("Claude Code leaves a Vertex-exporting dev shell without its Vertex environment", () => scratch("tend-shell-vertex-", async (directory) => {
	const adapterBin = join(directory, "adapter");
	const devBin = join(directory, "dev");
	await mkdir(adapterBin);
	await mkdir(devBin);
	const shell = join(directory, "devshell");
	await writeFile(shell, '#!/bin/sh\nexport CLAUDE_CODE_USE_VERTEX=1 ANTHROPIC_VERTEX_PROJECT_ID=project CLOUD_ML_REGION=region GOOGLE_CLOUD_PROJECT=project VERTEX_LOCATION=region\nPATH="$FAKE_DEV_PATH:/usr/bin:/bin"\nexport PATH\nexec "$@"\n');
	await chmod(shell, 0o700);
	const peer = join(devBin, "peer-cli");
	await writeFile(peer, '#!/bin/sh\nprintf "%s\\n" "${CLAUDE_CODE_USE_VERTEX-unset}" "${ANTHROPIC_VERTEX_PROJECT_ID-unset}" "${CLOUD_ML_REGION-unset}" "${GOOGLE_CLOUD_PROJECT-unset}" "${VERTEX_LOCATION-unset}"\n');
	await chmod(peer, 0o700);
	const run = (id: string, withAdapter: boolean) => {
		const agent = inShell({ id, effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "peer-cli", args: [] }) } as AgentProgram, shell);
		const launch = agent.command({ stateDir: directory } as Parameters<typeof agent.command>[0]);
		return spawnSync(launch.executable, launch.args, {
			encoding: "utf8",
			env: { HOME: directory, PATH: withAdapter ? `${adapterBin}:/usr/bin:/bin` : "/usr/bin:/bin", TEND_PI_PARENT_PATH: withAdapter ? "/usr/bin:/bin" : "", FAKE_DEV_PATH: devBin },
		});
	};
	for (const withAdapter of [false, true]) {
		const claude = run("claude-code", withAdapter);
		expect(claude.status).toBe(0);
		expect(claude.stdout.trim().split("\n")).toEqual(["unset", "unset", "unset", "unset", "unset"]);
	}
	const other = run("other", true);
	expect(other.status).toBe(0);
	expect(other.stdout.trim().split("\n")).toEqual(["1", "project", "region", "project", "region"]);
}));
