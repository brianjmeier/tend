import { stationIoFixture } from "../testing/station-io";
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentProgram } from "tend";
import { codex, opencode, piTransport } from "tend/agents";

import { inAgentShell, inShell } from "./shell-agent";
import { createWorkflowProfile } from "./workflow-profile";

const STARTS_PROCESSES_MS = 30_000;

const programsIn = (shell: string): readonly AgentProgram[] => {
	const machine = createWorkflowProfile({ machine: "dev-example", repositories: [], agentShell: shell, gcloudAuth: false, tunnels: false }, stationIoFixture().io).execution.machine();
	return [machine.agent!, ...(machine.agents ?? [])];
};
const piIn = (shell: string): AgentProgram => programsIn(shell).find((program) => program.id === "pi")!;
const preparedFilesOf = (program: AgentProgram, directory: string): Record<string, string> =>
	Object.fromEntries(Object.keys(program.files ?? {}).map((name) => [name, join(directory, name)]));

const scratch = async (name: string, run: (directory: string) => Promise<void>): Promise<void> => {
	const directory = await mkdtemp(join(tmpdir(), name));
	try { await run(directory); } finally { await rm(directory, { recursive: true, force: true }); }
};

test("Brian's pi on a devbox loads the tend workflow profile and no Tend model extension", () => scratch("tend-shell-agent-", async (directory) => {
	await writeFile(join(directory, "pi"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
	await chmod(join(directory, "pi"), 0o700);
	const agent = piIn("/usr/bin/env");
	expect(agent.label).toBe("Pi");
	const files = preparedFilesOf(agent, directory);
	expect(Object.keys(files).filter((name) => name.endsWith(".js") || name.endsWith(".ts"))).toEqual([]);
	const command = agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory, files, environment: { HOME: directory, XDG_STATE_HOME: directory } });
	expect(command.env?.TEND_LITELLM_CATALOG_CACHE).toBeUndefined();
	const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
	expect(result.status, result.stderr).toBe(0);
	const presence = files["tend-pi.md"] === undefined ? [] : ["--append-system-prompt", files["tend-pi.md"]];
	expect(result.stdout.trim().split("\n")).toEqual(["--mode", "rpc", "--session", join(directory, "session.jsonl"), ...presence, "--workflow-profile", "tend"]);
}), STARTS_PROCESSES_MS);

test("a session pinned on the retired litellm extension revives without it", () => {
	const agent = piIn("nix develop --command");
	const command = agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/worker", files: { ...preparedFilesOf(agent, "/state/worker"), "litellm-models.js": "/state/worker/old-litellm-models.js" }, environment: { HOME: "/home/x" } });
	expect(command.args.join(" ")).not.toContain("litellm-models.js");
});

test("Pi's model list comes from Pi itself, which Tend's managed catalog then holds", () => {
	const agent = piIn("/usr/bin/env");
	expect(agent.modelCatalog).toBeUndefined();
	const launch = agent.modelDiscovery!.command({ environment: { HOME: "/home/fixture" }, files: {} });
	expect(launch.env?.TEND_LITELLM_CATALOG_CACHE).toBeUndefined();
	expect(launch.args).toContain("--no-session");
	expect(launch.args.join(" ")).not.toContain("--extension");
});

test("every program on a devbox runs through the one dev-shell launcher", () => {
	for (const program of programsIn("nix develop --command")) {
		const command = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: "/state/worker", files: Object.fromEntries(Object.keys(program.files ?? {}).map((name) => [name, `/prepared/${name}`])), environment: { HOME: "/home/me" } });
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
}), STARTS_PROCESSES_MS);

test("a machine without nix starts the program plainly", () => scratch("tend-shell-nonix-", async (directory) => {
	await writeFile(join(directory, "flake.nix"), "{}\n");
	await writeFile(join(directory, "agent"), '#!/bin/sh\nprintf "agent\\n"\n');
	await chmod(join(directory, "agent"), 0o700);
	const program = inShell({ id: "agent", effort: { kind: "none" }, transport: piTransport(), command: () => ({ executable: "agent", args: [] }) }, "nix develop --command");
	const command = program.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory });
	const result = spawnSync(command.executable, command.args, { cwd: directory, encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
	expect(result.status).toBe(0);
	expect(result.stdout.trim()).toBe("agent");
}), STARTS_PROCESSES_MS);

test("the conversation's skills reach pi through the dev shell", () => scratch("tend-shell-skills-", async (directory) => {
	await writeFile(join(directory, "pi"), "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
	await chmod(join(directory, "pi"), 0o700);
	const skills = { root: join(directory, "tend-skills"), names: ["day-assistant"] };
	const agent = piIn("/usr/bin/env");
	const command = agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory, files: preparedFilesOf(agent, directory), skills, environment: { HOME: directory } });
	const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
	expect(result.status, result.stderr).toBe(0);
	const args = result.stdout.trim().split("\n");
	expect(args[args.indexOf("--skill") + 1]).toBe(join(directory, "tend-skills", "skills", "day-assistant"));
}), STARTS_PROCESSES_MS);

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
}), STARTS_PROCESSES_MS);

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
}), STARTS_PROCESSES_MS);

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
	const agent = piIn(shell);
	const launch = agent.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir: directory, files: preparedFilesOf(agent, directory), environment: { HOME: directory } });
	const parent = `${front}:/usr/bin:/bin`;
	const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: { HOME: directory, PATH: `${adapterBin}:${parent}`, TEND_PI_PARENT_PATH: parent, TEND_PATH_FRONT: front, FAKE_DEV_PATH: devBin } });
	expect(result.status, result.stderr).toBe(0);
	expect(result.stdout.trim()).toStartWith(`PATH=${adapterBin}:${front}:${devBin}:`);
}), STARTS_PROCESSES_MS);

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
}), STARTS_PROCESSES_MS);

test.each([
	["Pi's model discovery", false],
	["a Pi session", true],
] as const)("%s outside any dev shell finds the pi the person's login shell puts on PATH", (_name, withAdapter) => scratch("tend-shell-login-", async (directory) => {
	const loginBin = join(directory, "npm-global");
	const adapterBin = join(directory, "adapter");
	const stateDir = join(directory, "station-state");
	for (const path of [loginBin, adapterBin, stateDir]) await mkdir(path);
	const login = join(directory, "bash");
	await writeFile(login, '#!/bin/sh\n[ "$1" = -lc ] || exit 64\nPATH="$FAKE_LOGIN_PATH:$PATH"\nexport PATH\nshift\nscript=$1\nshift\nexec /bin/sh -c "$script" "$@"\n');
	await chmod(login, 0o700);
	await writeFile(join(loginBin, "pi"), "#!/bin/sh\nprintf 'pi %s\\n' \"$1\"\n");
	await chmod(join(loginBin, "pi"), 0o700);
	await writeFile(join(adapterBin, "pi"), '#!/bin/sh\nPATH="$TEND_PI_PARENT_PATH"\nexec pi "$@"\n');
	await chmod(join(adapterBin, "pi"), 0o700);
	const pi = piIn("nix develop --command");
	const launch = withAdapter
		? pi.command({ newId: () => "11111111-1111-4111-8111-111111111111", stateDir, files: preparedFilesOf(pi, stateDir), environment: { HOME: directory } })
		: pi.modelDiscovery!.command({ environment: { HOME: directory }, files: {} });
	const parent = "/usr/bin:/bin";
	const result = spawnSync(launch.executable, launch.args, {
		cwd: stateDir, encoding: "utf8",
		env: { HOME: directory, SHELL: login, FAKE_LOGIN_PATH: loginBin, PATH: withAdapter ? `${adapterBin}:${parent}` : parent, TEND_PI_PARENT_PATH: withAdapter ? parent : "" },
	});
	expect(result.stderr).toBe("");
	expect(result.stdout.trim()).toBe("pi --mode");
}), STARTS_PROCESSES_MS);

test("a command wrapped without a dev shell finds a tool only the login shell's profile puts on PATH", () => scratch("tend-shell-login-", async (directory) => {
	const tools = join(directory, "tools");
	const login = join(directory, "zsh");
	await mkdir(tools);
	await writeFile(join(tools, "faketool"), '#!/bin/sh\nprintf "faketool %s\\n" "$*"\n');
	await chmod(join(tools, "faketool"), 0o700);
	await writeFile(login, `#!/bin/sh\nPATH="${tools}:$PATH"; export PATH\nexec /bin/sh "$@"\n`);
	await chmod(login, 0o700);
	const [executable, ...args] = inAgentShell(["faketool", "run", "db:seed"], null);
	const result = spawnSync(executable!, args, { cwd: directory, encoding: "utf8", env: { HOME: directory, PATH: "/usr/bin:/bin", SHELL: login } });
	expect(result.stderr).toBe("");
	expect(result.stdout.trim()).toBe("faketool run db:seed");
}), STARTS_PROCESSES_MS);
