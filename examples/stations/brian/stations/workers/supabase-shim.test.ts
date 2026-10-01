/**
 * Workers keep off `supabase start`: the `supabase` every Worker program
 * finds first refuses the verbs that make or read a local stack, in one
 * sentence naming the database tool, and runs the real CLI — with itself off
 * the PATH — for everything else. A script that calls `supabase start`
 * (`bun run db:start`) inherits the same PATH and meets the same refusal.
 */

import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { installSupabaseShim, SUPABASE_SHIM } from "./supabase-shim";

let directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const machine = async () => {
	const root = await mkdtemp(join(tmpdir(), "tend-supabase-shim-"));
	directories.push(root);
	const shim = await installSupabaseShim(join(root, "state", "tend", "workers", "bin"));
	const real = join(root, "nix-store-bin");
	await mkdir(real);
	await writeFile(join(real, "supabase"), '#!/bin/sh\nprintf "REAL %s\\n" "$*"\nprintf "PATH=%s\\n" "$PATH"\n');
	await chmod(join(real, "supabase"), 0o755);
	const run = (script: string) => spawnSync("/bin/sh", ["-c", script], { encoding: "utf8", env: { PATH: `${shim}:${real}:/usr/bin:/bin`, HOME: root } });
	return { shim, real, run };
};

test("start, stop, status and db reset are refused with the one sentence, however they are spelled", async () => {
	const { run } = await machine();
	for (const command of ["supabase start", "supabase stop --no-backup", "supabase status -o json", "supabase db reset", "supabase --workdir /tmp/x start", "supabase --debug db reset --linked"]) {
		const result = run(command);
		expect(result.status, command).toBe(1);
		expect(result.stdout).toBe("");
		expect(result.stderr).toContain("is the Pantry station's job here: call the database tool (actions.workers.database)");
	}
	expect(run('bun_run_db_start() { supabase start && echo env-written; }; bun_run_db_start').stdout).toBe("");
});

test("everything else runs the real CLI with its arguments, and the shim is off the PATH it runs with", async () => {
	const { run, shim, real } = await machine();
	for (const command of ["supabase migration new start", "supabase gen types typescript --db-url postgresql://x", "supabase db diff -f change"]) {
		const result = run(command);
		expect(result.status, result.stderr).toBe(0);
		expect(result.stdout.split("\n")[0]).toBe(`REAL ${command.slice("supabase ".length)}`);
		expect(result.stdout).toContain(`PATH=${real}:/usr/bin:/bin`);
		expect(result.stdout).not.toContain(shim);
	}
});

test("installing again leaves the shim as written, executable", async () => {
	const { shim } = await machine();
	await installSupabaseShim(shim);
	expect((await stat(join(shim, "supabase"))).mode & 0o777).toBe(0o755);
	expect(await Bun.file(join(shim, "supabase")).text()).toBe(SUPABASE_SHIM);
});
