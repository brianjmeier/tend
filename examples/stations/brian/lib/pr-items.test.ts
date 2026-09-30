/**
 * What PRs publishes of its pull requests for other stations to read: one
 * durable file its tick writes, bounded, stamped with when GitHub was read —
 * so a reader tells a missing file from a stale one from today's picture,
 * and a file that does not read as one is missing, never half-read.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { decodePrItems, encodePrItems, PR_ITEMS_AT_MOST, PR_ITEMS_STALE_MS, prItemsPath, publishPrItems, readPrItems, type PrItem, type PrItems } from "./pr-items";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const fileIn = (): string => {
	const directory = mkdtempSync(join(tmpdir(), "tend-pr-items-"));
	garbage.push(directory);
	return join(directory, "pr-items.json");
};

const AT = Date.parse("2026-09-30T12:00:00Z");
const item = (over: Partial<PrItem> = {}): PrItem => ({
	number: 12, repository: "acme/repo", title: "Split the ledger", url: "https://github.com/acme/repo/pull/12",
	reason: "Merge · auto merge on", stack: { root: 11, position: 1, parent: 11 },
	isDraft: false, isAutoMergeOn: true, isMine: true, landing: "Waiting · after #11", updatedAt: AT - 60_000, ...over,
});
const items = (over: Partial<PrItems> = {}): PrItems => ({ repository: "acme/repo", publishedAt: AT, items: [item()], ...over });

describe("published pull requests", () => {
	test("read back as written, and fresh while GitHub's read is recent", async () => {
		const path = fileIn();
		await publishPrItems(path, items());
		expect(await readPrItems(path, AT + 60_000)).toEqual({ ...items(), status: "fresh" });
	});

	test("a read older than a quarter hour, or from the future, is stale; the items still come with it", async () => {
		const path = fileIn();
		await publishPrItems(path, items());
		expect((await readPrItems(path, AT + PR_ITEMS_STALE_MS + 1)).status).toBe("stale");
		expect((await readPrItems(path, AT - 60_000)).status).toBe("stale");
		expect((await readPrItems(path, AT + PR_ITEMS_STALE_MS + 1)).items).toHaveLength(1);
	});

	test("nothing written, or a file that does not read as published pull requests, is missing", async () => {
		const path = fileIn();
		expect(await readPrItems(path, AT)).toEqual({ repository: "", publishedAt: 0, items: [], status: "missing" });
		writeFileSync(path, JSON.stringify({ ...encodePrItems(items()), items: [{ number: "twelve" }] }));
		expect((await readPrItems(path, AT)).status).toBe("missing");
		writeFileSync(path, "not json");
		expect((await readPrItems(path, AT)).status).toBe("missing");
	});

	test("are bounded: at most a page's worth of PRs, each title and reason one line", async () => {
		const path = fileIn();
		const many = Array.from({ length: PR_ITEMS_AT_MOST + 5 }, (_, index) => item({ number: index + 1, title: `line one\nline two ${"x".repeat(400)}`, reason: "a\n  b" }));
		await publishPrItems(path, items({ items: many }));
		const read = await readPrItems(path, AT);
		expect(read.items).toHaveLength(PR_ITEMS_AT_MOST);
		expect(read.items[0]!.title).not.toContain("\n");
		expect(read.items[0]!.title.length).toBeLessThanOrEqual(200);
		expect(read.items[0]!.reason).toBe("a b");
	});

	test("a PR no land stands on, and the stack's root, carry no landing and no parent", () => {
		const root = item({ number: 11, stack: { root: 11, position: 0, parent: null }, landing: null });
		expect(decodePrItems(encodePrItems(items({ items: [root] }))).items).toEqual([root]);
	});

	test("live under the publisher's state root", () => {
		expect(prItemsPath({ XDG_STATE_HOME: "/state" }, "prs")).toBe("/state/tend/prs/pr-items.json");
	});
});
