/**
 * What a station publishes of its specced tickets' spec text, beside its
 * items: one bounded durable file, keyed by ticket id, read only when a
 * reader asks for one ticket's spec.
 */

import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ITEMS_AT_MOST, NO_SPECS, publishSpecs, readSpecs, SPEC_TEXT_AT_MOST, specsPath, specTextOf } from "./published-items";

const roots: string[] = [];
const rootOf = (): string => {
	const root = mkdtempSync(join(tmpdir(), "spec-shapes-"));
	roots.push(root);
	return root;
};
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

test("published specs read back by ticket id; a ticket with none published has none", async () => {
	const path = join(rootOf(), "specs.json");
	await publishSpecs(path, { specs: [{ id: "t-1", key: "ONE-1", text: "## Spec\nDecode every frame.", isClipped: false }] });
	const specs = await readSpecs(path);
	expect(specTextOf(specs, "t-1")).toEqual({ text: "## Spec\nDecode every frame.", isClipped: false });
	expect(specTextOf(specs, "t-2")).toBeNull();
});

test("a spec past the bound is clipped and says so; past the item bound, the rest are dropped", async () => {
	const path = join(rootOf(), "specs.json");
	const many = Array.from({ length: ITEMS_AT_MOST + 5 }, (_, index) => ({ id: `t-${index}`, key: `ONE-${index}`, text: index === 0 ? "x".repeat(SPEC_TEXT_AT_MOST + 10) : "short", isClipped: false }));
	await publishSpecs(path, { specs: many });
	const specs = await readSpecs(path);
	expect(specs.specs).toHaveLength(ITEMS_AT_MOST);
	const first = specTextOf(specs, "t-0")!;
	expect(first.isClipped).toBe(true);
	expect(first.text.length).toBeLessThanOrEqual(SPEC_TEXT_AT_MOST);
});

test("nothing written, or a file that does not read as specs, is none", async () => {
	const root = rootOf();
	expect(await readSpecs(join(root, "missing.json"))).toEqual(NO_SPECS);
	const bad = join(root, "bad.json");
	writeFileSync(bad, JSON.stringify({ specs: [{ id: "t-1", key: "ONE-1", text: 7 }] }));
	expect(await readSpecs(bad)).toEqual(NO_SPECS);
	expect(specsPath({ XDG_STATE_HOME: root }, "backlog").endsWith(join("backlog", "specs.json"))).toBe(true);
});
