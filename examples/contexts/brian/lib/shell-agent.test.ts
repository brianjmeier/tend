import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agentInShell } from "./shell-agent";

test("Brian's managed Pi launch loads model discovery before the session argument", async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-shell-agent-"));
	try {
		const binary = join(directory, "pi");
		await writeFile(binary, "#!/bin/sh\nprintf '%s\\n' \"$@\"\n");
		await chmod(binary, 0o700);
		const extension = join(directory, "litellm-models.js");
		const agent = agentInShell("/usr/bin/env");
		expect(agent.files?.["litellm-models.js"]).toContain("/model/info");
		const command = agent.command({ stateDir: directory, files: { "litellm-models.js": extension } } as Parameters<typeof agent.command>[0]);
		const result = spawnSync(command.executable, command.args, { encoding: "utf8", env: { HOME: directory, PATH: directory, TEND_PI_PARENT_PATH: "" } });
		expect(result.status).toBe(0);
		expect(result.stdout.trim().split("\n")).toEqual(["--extension", extension, "--workflow-profile", "tend", "--mode", "rpc", "--session", join(directory, "session.jsonl")]);
	} finally { await rm(directory, { recursive: true, force: true }); }
});
