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

import { decodePrItems, encodePrItems, PR_ITEMS_AT_MOST, PR_ITEMS_STALE_MS, prItemsPath, publishPrItems, readPrItems, type PrItem, type PrItems, type PrLand } from "./pr-items";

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
	isDraft: false, isMerged: false, isAutoMergeOn: true, isMine: true, landing: "Waiting · after #11", updatedAt: AT - 60_000, ...over,
});
const landing = (over: Partial<PrLand> = {}): PrLand => ({ root: 11, prs: [11, 12], state: "Landing", reason: "#12 Waiting · after #11", endedAt: null, ...over });
const items = (over: Partial<PrItems> = {}): PrItems => ({ repository: "acme/repo", publishedAt: AT, items: [item()], lands: [landing()], ...over });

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
		expect(await readPrItems(path, AT)).toEqual({ repository: "", publishedAt: 0, items: [], lands: [], status: "missing" });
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

	test("carry each land PRs keeps, and the merged PRs a land keeps listed, until Brian clears them", () => {
		const landed = landing({ state: "Landed", reason: "", endedAt: AT - 5_000 });
		const held = landing({ root: 20, prs: [20], state: "Held", reason: "#20 auto merge was turned off", endedAt: AT });
		const merged = item({ number: 11, isMerged: true, isAutoMergeOn: false, reason: "Merged", landing: "Landed", stack: { root: 11, position: 0, parent: null } });
		expect(decodePrItems(encodePrItems(items({ items: [merged], lands: [landed, held] })))).toEqual(items({ items: [merged], lands: [landed, held] }));
	});

	test("a land in a state PRs does not publish, or a file of the first shape, is not read as published", () => {
		expect(() => decodePrItems({ ...encodePrItems(items()), lands: [{ ...landing(), state: "Stopped" }] })).toThrow();
		expect(() => decodePrItems({ ...encodePrItems(items()), version: 1 })).toThrow();
	});

	test("carry the lane sessions PRs holds on each PR, so a reader can open the agent working on it", () => {
		const sessions = [{ lane: "fix", sessionId: "s-fix", isAlive: true }, { lane: "self-review", sessionId: "s-review", isAlive: false }];
		expect(decodePrItems(encodePrItems(items({ items: [item({ sessions })] }))).items[0]!.sessions).toEqual(sessions);
	});

	test("an item from a file written before sessions were published reads with its sessions unknown", () => {
		const encoded = encodePrItems(items());
		expect("sessions" in decodePrItems(encoded).items[0]!).toBe(false);
	});

	test("a session without an id, or a lane that is not one line, is not read as published", () => {
		expect(() => decodePrItems(encodePrItems(items({ items: [item({ sessions: [{ lane: "fix", sessionId: "", isAlive: true }] })] })))).toThrow();
		expect(() => decodePrItems(encodePrItems(items({ items: [item({ sessions: [{ lane: "fix\nreview", sessionId: "s", isAlive: true }] })] })))).toThrow();
		expect(() => decodePrItems({ ...encodePrItems(items()), items: [{ ...encodePrItems(items()).items[0], sessions: "fix" }] })).toThrow();
	});

	test("carry a PR closed without merging as Closed, neither merged nor open", () => {
		const closed = item({ number: 14, reason: "Closed", isClosed: true, isAutoMergeOn: false, landing: null, stack: { root: 14, position: 0, parent: null } });
		expect(decodePrItems(encodePrItems(items({ items: [item(), closed] }))).items[1]).toEqual(closed);
	});

	test("an item from a file written before closed PRs were published reads with no isClosed; one whose isClosed is not a flag is not read", () => {
		expect("isClosed" in decodePrItems(encodePrItems(items())).items[0]!).toBe(false);
		expect(() => decodePrItems({ ...encodePrItems(items()), items: [{ ...encodePrItems(items()).items[0], isClosed: "yes" }] })).toThrow();
	});

	test("live under the publisher's state root", () => {
		expect(prItemsPath({ XDG_STATE_HOME: "/state" }, "prs")).toBe("/state/tend/prs/pr-items.json");
	});
});
