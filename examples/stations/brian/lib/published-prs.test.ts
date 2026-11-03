import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { prsPath, publishPrs, readPrs, type PublishedPr, type PublishedPrs } from "./published-prs";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
const pathOf = () => {
	const root = mkdtempSync(join(tmpdir(), "published-prs-"));
	roots.push(root);
	return prsPath({ XDG_STATE_HOME: root }, "fixers");
};

const PR: PublishedPr = { number: 212, title: "Emit deadline events", url: "https://github.com/acme/repo/pull/212", ticket: "THE-1", project: "p1", state: "needs", word: "Needs you" };
const PUBLISHED: PublishedPrs = { station: "fixers", readAt: "2026-10-16T09:00:00.000Z", prs: [PR, { ...PR, number: 213, ticket: null, project: null, state: "working", word: "Working" }] };

test("the PRs station's open pull requests survive publishing, each with its ticket, project, state dot and word, beside the station and when it read GitHub", async () => {
	const path = pathOf();
	expect(path).toEndWith("/tend/fixers/prs.rows.json");
	await publishPrs(path, PUBLISHED);
	expect(await readPrs(path)).toEqual({ kind: "published", published: PUBLISHED });
});

test("nothing published, or a file that does not read as pull requests read at a time, is unpublished", async () => {
	const path = pathOf();
	expect(await readPrs(path)).toEqual({ kind: "unpublished" });
	await publishPrs(path, PUBLISHED);
	for (const torn of [{ ...PUBLISHED, prs: [{ ...PR, state: "sparkling" }] }, { station: "fixers", prs: [PR] }, { ...PUBLISHED, readAt: "yesterday" }, { ...PUBLISHED, prs: [{ ...PR, project: 7 }] }]) {
		writeFileSync(path, JSON.stringify(torn));
		expect(await readPrs(path)).toEqual({ kind: "unpublished" });
	}
});

test("a title GitHub allows, with a control character in it or nothing but spaces, never blanks the other pull requests", async () => {
	const path = pathOf();
	const odd = [{ ...PR, number: 214, title: "Fix \u0085 the\u0000 parser" }, { ...PR, number: 215, title: "   " }];
	await publishPrs(path, { ...PUBLISHED, prs: [...PUBLISHED.prs, ...odd] });
	const read = await readPrs(path);
	if (read.kind !== "published") throw new Error("expected the pull requests to read");
	expect(read.published.prs.map((pr) => pr.number)).toEqual([212, 213, 214, 215]);
});
