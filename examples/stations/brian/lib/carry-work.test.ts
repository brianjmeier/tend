
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createWorkCarrier } from "./carry-work";
import type { ManagedCommandRunner } from "./managed-command";

const authored = { GIT_AUTHOR_NAME: "carrier", GIT_AUTHOR_EMAIL: "carrier@example.test", GIT_COMMITTER_NAME: "carrier", GIT_COMMITTER_EMAIL: "carrier@example.test" };

const shell = async (argv: readonly string[], cwd: string, env: Readonly<Record<string, string>> = {}): Promise<string> => {
	const child = Bun.spawn([...argv], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (exitCode !== 0) throw new Error(`${argv.join(" ")} failed: ${stderr}`);
	return stdout;
};

describe("carrying work between checkouts", () => {
	let scratch = "";
	let origin = "";
	let carrier: ReturnType<typeof createWorkCarrier>;

	const runner: ManagedCommandRunner = {
		run: async (argv, options = {}) => {
			const child = Bun.spawn([...argv], { cwd: options.cwd ?? scratch, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
			const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
			return { exitCode, stdout, stderr };
		},
	};

	beforeAll(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-carry-")));
		const seed = join(scratch, "seed");
		origin = join(scratch, "origin.git");
		await mkdir(seed);
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await writeFile(join(seed, "README.md"), "main\n");
		await writeFile(join(seed, ".gitignore"), "node_modules/\n.env.local\n");
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "main"], seed, authored);
		await shell(["git", "clone", "-q", "--bare", seed, origin], scratch);
		carrier = createWorkCarrier({ runner });
	});

	afterAll(async () => {
		await rm(scratch, { recursive: true, force: true });
	});

	let pairs = 0;
	const fresh = async (): Promise<{ from: string; to: string }> => {
		const dir = join(scratch, `pair-${++pairs}`);
		const from = join(dir, "from");
		const to = join(dir, "to");
		await shell(["git", "clone", "-q", origin, from], scratch);
		await shell(["git", "clone", "-q", origin, to], scratch);
		return { from, to };
	};

	test("a tracked edit and an added file come with the Worker; ignored files do not, and carried is true", async () => {
		const { from, to } = await fresh();
		await writeFile(join(from, "README.md"), "main\nedited\n");
		await writeFile(join(from, "added.txt"), "added bytes\n");
		await mkdir(join(from, "notes"), { recursive: true });
		await writeFile(join(from, "notes", "deep.md"), "deep\n");
		await writeFile(join(from, ".env.local"), "SECRET=1\n");
		await mkdir(join(from, "node_modules"), { recursive: true });
		await writeFile(join(from, "node_modules", "x"), "dependency\n");
		const { carried } = await carrier.into(from, to);
		expect(carried).toBe(true);
		expect(await readFile(join(to, "README.md"), "utf8")).toBe("main\nedited\n");
		expect(await readFile(join(to, "added.txt"), "utf8")).toBe("added bytes\n");
		expect(await readFile(join(to, "notes", "deep.md"), "utf8")).toBe("deep\n");
		expect(existsSync(join(to, ".env.local"))).toBe(false);
		expect(existsSync(join(to, "node_modules"))).toBe(false);
	});

	test("a second carry changes nothing and still answers carried", async () => {
		const { from, to } = await fresh();
		await writeFile(join(from, "README.md"), "main\nedited\n");
		expect((await carrier.into(from, to)).carried).toBe(true);
		const carried = await readFile(join(to, "README.md"), "utf8");
		expect((await carrier.into(from, to)).carried).toBe(true);
		expect(await readFile(join(to, "README.md"), "utf8")).toBe(carried);
	});

	test("a checkout with nothing uncommitted answers carried false and leaves the clone untouched", async () => {
		const { from, to } = await fresh();
		await writeFile(join(from, ".env.local"), "SECRET=1\n");
		const { carried } = await carrier.into(from, to);
		expect(carried).toBe(false);
		expect(await readFile(join(to, "README.md"), "utf8")).toBe("main\n");
		expect((await readdir(to)).sort()).toEqual([".git", ".gitignore", "README.md"]);
	});

	test("a patch that will not replay is the refusal sentence the Worker hears", async () => {
		const { from, to } = await fresh();
		await writeFile(join(from, "README.md"), "main\nedited\n");
		await writeFile(join(to, "README.md"), "an entirely different line\n");
		const error = await carrier.into(from, to).then(() => undefined, (caught: unknown) => caught as Error);
		expect(error!.message.startsWith(`The work ${from} had not committed would not replay into ${to}: `)).toBe(true);
		expect(error!.message.endsWith(" Commit or push it, then call database again.")).toBe(true);
	});
});
