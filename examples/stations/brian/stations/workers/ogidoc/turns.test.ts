import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BRIDGE_SCRIPT } from "./turns";

const until = async (check: () => boolean | Promise<boolean>, what: string, waitMs = 5000): Promise<void> => {
	const started = performance.now();
	while (!(await check())) {
		if (performance.now() - started > waitMs) throw new Error(`Timed out waiting for ${what}.`);
		await Bun.sleep(20);
	}
};

const exitWithin = async (child: Bun.Subprocess, waitMs: number): Promise<number | "still running"> =>
	Promise.race([child.exited, Bun.sleep(waitMs).then(() => "still running" as const)]);

const children: Bun.Subprocess[] = [];
const dirs: string[] = [];
afterEach(async () => {
	for (const child of children.splice(0)) {
		child.kill("SIGKILL");
		await child.exited;
	}
	for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const bridge = async () => {
	const root = await mkdtemp(join(tmpdir(), "ogidoc-bridge-"));
	dirs.push(root);
	const script = join(root, "bridge.sh");
	await writeFile(script, BRIDGE_SCRIPT);
	const turns = join(root, "turns", "worker-1");
	const child = Bun.spawn(["sh", script, turns], { stdin: new TextEncoder().encode("Take turn 1."), stdout: "pipe", stderr: "pipe" });
	children.push(child);
	await until(() => Bun.file(join(turns, "turn-1.prompt")).exists(), "the bridge's prompt file");
	return { child, turns };
};

describe("the Ogidoc bridge", () => {
	test("a bridge whose turns folder is deleted exits by itself, since no reply can reach it", async () => {
		const { child, turns } = await bridge();
		await rm(turns, { recursive: true, force: true });
		expect(await exitWithin(child, 1500)).toBe(1);
	});

	test("a bridge whose reply arrives prints it and exits 0", async () => {
		const { child, turns } = await bridge();
		await writeFile(join(turns, "turn-1.reply"), "Trimmed the name.");
		expect(await exitWithin(child, 3000)).toBe(0);
		expect(await new Response(child.stdout as ReadableStream).text()).toBe("Trimmed the name.");
	});

	test("a withdrawn bridge exits 1", async () => {
		const { child, turns } = await bridge();
		await writeFile(join(turns, "turn-1.withdrawn"), "");
		expect(await exitWithin(child, 3000)).toBe(1);
	});
});
