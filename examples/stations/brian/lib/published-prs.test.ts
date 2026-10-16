import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { NO_PRS, prsPath, publishPrs, readPrs, type PublishedPr } from "./published-prs";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const pathOf = () => {
	const root = mkdtempSync(join(tmpdir(), "published-prs-"));
	roots.push(root);
	return prsPath({ XDG_STATE_HOME: root }, "prs");
};

const PR: PublishedPr = { number: 212, title: "Emit deadline events", url: "https://github.com/acme/repo/pull/212", ticket: "THE-1", state: "needs", word: "Needs you" };

test("the PRs station's open pull requests survive publishing, each with its ticket, state dot and word", async () => {
	const path = pathOf();
	expect(path).toEndWith("/tend/prs/prs.rows.json");
	await publishPrs(path, { prs: [PR, { ...PR, number: 213, ticket: null, state: "working", word: "Working" }] });
	expect(await readPrs(path)).toEqual({ prs: [PR, { ...PR, number: 213, ticket: null, state: "working", word: "Working" }] });
});

test("nothing published, or a file that does not read as pull requests, is none", async () => {
	const path = pathOf();
	expect(await readPrs(path)).toEqual(NO_PRS);
	await publishPrs(path, { prs: [PR] });
	writeFileSync(path, JSON.stringify({ prs: [{ ...PR, state: "sparkling" }] }));
	expect(await readPrs(path)).toEqual(NO_PRS);
});
