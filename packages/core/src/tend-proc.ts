// Process / git plumbing ported verbatim from the TEND extension wiring
// (agent/extensions/tend.ts, milestone M3). Spawning child processes and
// touching fs/fifos is legitimate Node-side domain behavior, so it belongs in
// core; only the pi-typed session orchestration stays in tend.ts.
//
// NOTE: runPrTools was NOT moved. It tokenizes the command via the extension's
// agent/extensions/lib/shell-tokenize module, and core must not import back into
// the extension tree (that would reverse the M3 decoupling). It stays in tend.ts.

import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync, statSync } from "node:fs";
import * as path from "node:path";
import { ensureDir, rpcPaths } from "./tend-store";
import type { SessionRecord } from "./tend-types";

export function runCommand(command: string, args: string[], cwd?: string): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, {
			cwd,
			shell: false,
			stdio: ["ignore", "pipe", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (data: { toString(): string }) => {
			stdout += data.toString();
		});
		child.stderr.on("data", (data: { toString(): string }) => {
			stderr += data.toString();
		});
		child.on("close", (code: number | null) => {
			if (code === 0) resolve({ stdout: stdout.trim(), stderr: stderr.trim() });
			else reject(new Error(stderr.trim() || stdout.trim() || `${command} exited with ${code}`));
		});
		child.on("error", reject);
	});
}

export async function gitText(args: string[], cwd: string): Promise<string> {
	const result = await runCommand("git", args, cwd);
	return result.stdout.trim();
}

export function getPiInvocation(args: string[]): { command: string; args: string[] } {
	// PI_TEND_PI overrides pi resolution (same env the Rust terminal path honors).
	// Needed by any harness whose argv[1] is NOT the pi CLI — e.g. the gemma4 QC
	// loop driver, where re-exec'ing argv[1] would relaunch the driver itself.
	const overridePi = process.env.PI_TEND_PI?.trim();
	if (overridePi) return { command: overridePi, args };
	const currentScript = process.argv[1];
	if (currentScript && existsSync(currentScript)) {
		return { command: process.execPath, args: [currentScript, ...args] };
	}

	const execName = path.basename(process.execPath).toLowerCase();
	const isGenericRuntime = /^(node|bun)(\.exe)?$/.test(execName);
	if (!isGenericRuntime) return { command: process.execPath, args };
	return { command: "pi", args };
}

export function shellQuote(value: string): string {
	return `'${String(value).replace(/'/g, "'\\''")}'`;
}

export function ensureFifo(fifoPath: string) {
	ensureDir(path.dirname(fifoPath));
	if (existsSync(fifoPath)) {
		const stat = statSync(fifoPath);
		if (stat.isFIFO()) return;
		rmSync(fifoPath, { force: true });
	}
	const result = spawnSync("mkfifo", [fifoPath], { stdio: ["ignore", "pipe", "pipe"] });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(result.stderr?.toString().trim() || `mkfifo exited with ${result.status}`);
}

export function sendDetachedRpcCommand(record: SessionRecord, command: Record<string, unknown>, timeout = 3000): boolean {
	const paths = record.rpc ?? rpcPaths(record.id);
	if (!paths.fifoPath || !existsSync(paths.fifoPath)) return false;
	const line = JSON.stringify(command);
	const script = `printf '%s\\n' ${shellQuote(line)} > ${shellQuote(paths.fifoPath)}`;
	const result = spawnSync("/bin/sh", ["-c", script], { timeout, stdio: ["ignore", "pipe", "pipe"] });
	return !result.error && result.status === 0;
}

export async function runJsonCommand<T>(command: string, args: string[], cwd?: string): Promise<T> {
	const result = await runCommand(command, args, cwd);
	return JSON.parse(result.stdout) as T;
}
