import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { codex, opencode } from "tend/agents";

import { agentInShell, LITELLM_MODEL_DISCOVERY_SHA256, peerInShell } from "./shell-agent";

test("Brian's managed Pi launch loads model discovery before the session argument", async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-agent-"));
	try {
		const binary = join(directory, "pi");
		await writeFile(binary, "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
		await chmod(binary, 0o700);
		const extension = join(directory, `${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js`);
		const agent = agentInShell("/usr/bin/env");
		expect(agent.id).toBe("pi");
		expect(agent.label).toBe("Pi");
		expect(agent.transport).toMatchObject({ kind: "child", framing: "ndjson" });
		expect(agent.files?.["litellm-models.js"]).not.toContain("getApiKeyForProvider");
		expect(agent.files?.["litellm-models.js"]).not.toContain("fetch(");
		const command = agent.command({ stateDir: directory, files: { "litellm-models.js": extension }, environment: { HOME: directory, XDG_STATE_HOME: directory } } as Parameters<typeof agent.command>[0]);
		expect(command.env?.TEND_LITELLM_CATALOG_CACHE).toBe(join(directory, "tend", "workers", "model-catalog", "catalog.json"));
		const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
		expect(result.status).toBe(0);
		expect(result.stdout.trim().split("\n")).toEqual(["--extension", extension, "--workflow-profile", "tend", "--mode", "rpc", "--session", join(directory, "session.jsonl")]);
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test("the dev-shell Pi program keeps the same shell launcher and session-file arguments", () => {
	const agent = agentInShell("nix develop --command");
	const extension = `/prepared/${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js`;
	const command = agent.command({ stateDir: "/state/worker", files: { "litellm-models.js": extension } } as Parameters<typeof agent.command>[0]);
	expect(command.executable).toBe("/bin/sh");
	expect(command.args[0]).toBe("-c");
	expect(command.args[1]).toContain('enter="nix develop --command"');
	expect(command.args[1]).toContain('exec $enter "$pi_bin"');
	expect(command.args[1]).toContain('exec $enter /bin/bash -c');
	expect(command.args.slice(2)).toEqual(["tend-shell-pi", "/state/worker/session.jsonl", extension]);
});

test.each([
	["no flake in reach starts Pi plainly", false, []],
	["a flake in reach starts Pi inside the dev shell", true, ["entered the dev shell"]],
] as const)("%s", async (_name, hasFlake, entered) => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-flake-"));
	try {
		const bin = join(directory, "bin");
		const checkout = join(directory, "checkout", "nested");
		await mkdir(bin);
		await mkdir(join(directory, "checkout", ".git"), { recursive: true });
		await mkdir(checkout);
		if (hasFlake) await writeFile(join(directory, "checkout", "flake.nix"), "{}\n");
		await writeFile(join(bin, "nix"), '#!/bin/sh\nshift 2\nprintf "entered the dev shell\\n"\nexec "$@"\n');
		await writeFile(join(bin, "pi"), '#!/bin/sh\nprintf "pi\\n"\n');
		await chmod(join(bin, "nix"), 0o700);
		await chmod(join(bin, "pi"), 0o700);
		const agent = agentInShell("nix develop --command");
		const extension = join(directory, `${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js`);
		const command = agent.command({ stateDir: directory, files: { "litellm-models.js": extension } } as Parameters<typeof agent.command>[0]);
		const result = spawnSync(command.executable, command.args, { cwd: checkout, encoding: "utf8", env: { HOME: directory, PATH: `${bin}:/usr/bin:/bin`, TEND_PI_PARENT_PATH: "" } });
		expect(result.stderr).toBe("");
		expect(result.stdout.trim().split("\n")).toEqual([...entered, "pi"]);
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test("a machine without nix starts Pi plainly", async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-nonix-"));
	try {
		await writeFile(join(directory, "flake.nix"), "{}\n");
		await writeFile(join(directory, "pi"), '#!/bin/sh\nprintf "pi\\n"\n');
		await chmod(join(directory, "pi"), 0o700);
		const agent = agentInShell("nix develop --command");
		const extension = join(directory, `${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js`);
		const command = agent.command({ stateDir: directory, files: { "litellm-models.js": extension } } as Parameters<typeof agent.command>[0]);
		const result = spawnSync(command.executable, command.args, { cwd: directory, encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
		expect(result.status).toBe(0);
		expect(result.stdout.trim()).toBe("pi");
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test("the dev-shell Pi launch hands pi each of the conversation's skills", async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-skills-"));
	try {
		await writeFile(join(directory, "pi"), '#!/bin/sh\nprintf "%s\\n" "$@"\n');
		await chmod(join(directory, "pi"), 0o700);
		const agent = agentInShell("/usr/bin/env");
		const extension = join(directory, `${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js`);
		const skills = { root: join(directory, "tend-skills"), names: ["day-assistant"] };
		const command = agent.command({ stateDir: directory, files: { "litellm-models.js": extension }, skills } as Parameters<typeof agent.command>[0]);
		const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
		expect(result.status).toBe(0);
		expect(result.stdout.trim().split("\n")).toEqual(["--extension", extension, "--skill", join(directory, "tend-skills", "skills", "day-assistant"), "--workflow-profile", "tend", "--mode", "rpc", "--session", join(directory, "session.jsonl")]);
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test("a pinned old Pi extension refuses before a child can launch", () => {
	const agent = agentInShell("nix develop --command");
	expect(() => agent.command({ stateDir: "/state/worker", files: { "litellm-models.js": "/prepared/old-litellm-models.js" } } as Parameters<typeof agent.command>[0])).toThrow(/outdated/);
	expect(() => agent.command({ stateDir: "/state/worker" } as Parameters<typeof agent.command>[0])).toThrow(/outdated/);
});

test("a peer starts inside the dev shell with its arguments, environment and Tend bin intact", async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-peer-"));
	try {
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
		const agent = peerInShell({ id: "peer", transport: agentInShell("/usr/bin/env").transport, command: () => ({ executable: "peer-cli", args: ["--mode", "rpc"], env: { AUTH_ROOT: "/private/auth" } }) }, shell);
		const launch = agent.command({ stateDir: directory } as Parameters<typeof agent.command>[0]);
		expect(launch.env).toEqual({ AUTH_ROOT: "/private/auth" });
		const parent = "/usr/bin:/bin";
		const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: { HOME: directory, PATH: `${adapterBin}:${parent}`, TEND_PI_PARENT_PATH: parent, FAKE_DEV_PATH: devBin, ...launch.env } });
		expect(result.status).toBe(0);
		expect(result.stdout.trim().split("\n")).toEqual([`PATH=${adapterBin}:${devBin}`, "AUTH_ROOT=/private/auth", "ARG=--mode", "ARG=rpc"]);
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([
	["codex", codex(), ["app-server"]],
	["opencode", opencode(), ["--pure", "models"]],
] as const)("%s discovers models through the dev shell when its CLI is absent outside it", async (name, peer, args) => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-models-"));
	try {
		const devBin = join(directory, "dev");
		await mkdir(devBin);
		const shell = join(directory, "devshell");
		await writeFile(shell, '#!/bin/sh\nPATH="$FAKE_DEV_PATH"\nexport PATH\nexec "$@"\n');
		await chmod(shell, 0o700);
		const cli = join(devBin, name);
		await writeFile(cli, `#!/bin/sh\nprintf 'CLI=${name}\\n'\nprintf 'ARG=%s\\n' "$@"\n`);
		await chmod(cli, 0o700);
		const discovery = peerInShell(peer, shell).modelDiscovery;
		expect(discovery).toBeDefined();
		const launch = discovery!.command({ environment: {} });
		expect(launch.executable).toBe("/bin/sh");
		const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: {
			HOME: directory, PATH: "/usr/bin:/bin", FAKE_DEV_PATH: devBin,
		} });
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout.trim().split("\n")).toEqual([`CLI=${name}`, ...args.map(arg => `ARG=${arg}`)]);
	} finally { await rm(directory, { recursive: true, force: true }); }
});

test.each(["pi", "peer"] as const)("a %s launch naming TEND_PATH_FRONT keeps that directory first after the dev shell rewrites PATH", async (kind) => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-front-"));
	try {
		const adapterBin = join(directory, "adapter");
		const devBin = join(directory, "dev");
		const front = join(directory, "shim");
		for (const bin of [adapterBin, devBin, front]) await mkdir(bin);
		const shell = join(directory, "devshell");
		await writeFile(shell, '#!/bin/sh\nPATH="$FAKE_DEV_PATH:$PATH"\nexport PATH\nexec "$@"\n');
		await chmod(shell, 0o700);
		const printer = '#!/bin/sh\nprintf "PATH=%s\\nPARENT=%s\\n" "$PATH" "$TEND_PI_PARENT_PATH"\n';
		await writeFile(join(adapterBin, "pi"), printer);
		await writeFile(join(devBin, "peer-cli"), printer);
		await chmod(join(adapterBin, "pi"), 0o700);
		await chmod(join(devBin, "peer-cli"), 0o700);
		const extension = `/prepared/${LITELLM_MODEL_DISCOVERY_SHA256}-litellm-models.js`;
		const agent = kind === "pi"
			? agentInShell(shell)
			: peerInShell({ id: "peer", transport: agentInShell("/usr/bin/env").transport, command: () => ({ executable: "peer-cli", args: [] }) }, shell);
		const launch = agent.command({ stateDir: directory, files: { "litellm-models.js": extension } } as Parameters<typeof agent.command>[0]);
		const parent = `${front}:/usr/bin:/bin`;
		const result = spawnSync(launch.executable, launch.args, { encoding: "utf8", env: { HOME: directory, PATH: `${adapterBin}:${parent}`, TEND_PI_PARENT_PATH: parent, TEND_PATH_FRONT: front, FAKE_DEV_PATH: devBin } });
		expect(result.status, result.stderr).toBe(0);
		const [path] = result.stdout.trim().split("\n");
		expect(path).toStartWith(`PATH=${adapterBin}:${front}:${devBin}:`);
	} finally { await rm(directory, { recursive: true, force: true }); }
});
