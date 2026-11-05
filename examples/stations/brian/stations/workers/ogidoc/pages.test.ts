import { describe, expect, test } from "bun:test";

import { pagesOf } from "./pages";
import type { OgidocSnapshot } from "./snapshot";

const snapshot: OgidocSnapshot = {
	name: "greet", planPath: "greet.plan", agent: "sh", turn: 2,
	lines: [{ text: "greet(name):", kind: null, status: "built" }, { text: "  say hello", kind: "proposal", status: null }],
	boxes: [{ name: "helpers", lines: [{ text: "pad(text)", kind: null, status: "stale" }], status: "stale" }],
	threads: [{ id: "t1", line: 0, resolved: false, messages: [{ by: "h", text: "Empty name?", }, { by: "a", text: "Says hello world." }] }],
	choices: [{ id: "c1", line: 1, current: 0, options: [["hello"], ["hi"]] }],
	last: { summary: "Trimmed.", commit: "c0ffee1", error: "the agent exited with code 1" },
	working: false, activity: [], canUndo: true, done: false, finished: false,
};

const pages = pagesOf(snapshot, { kind: "stopped", reason: "The server went away." }, ["Drew back the plan page."]);
const FIXED_COLOUR = /(?:color|border[a-z-]*|background[a-z-]*)\s*:[^;}]*(?:#[0-9a-f]{3,8}\b|rgba?\()/i;

describe("Ogidoc pages follow the person's light or dark theme", () => {
	test("every page kind is drawn: turn, plan, a box and comments", () => {
		expect(pages.map((page) => page.id)).toEqual(["ogidoc-turn", "ogidoc-plan", "ogidoc-box-0", "ogidoc-threads"]);
	});

	for (const page of pages) {
		test(`${page.id} names no fixed colour`, () => {
			expect(page.html).not.toMatch(FIXED_COLOUR);
		});

		test(`${page.id} draws quiet text in the theme's muted colour and errors in its red`, () => {
			expect(page.html).toMatch(/\.dim\{color:var\(--tend-muted\)\}/);
			expect(page.html).toMatch(/\.err\{[^}]*color:var\(--tend-red\)/);
		});
	}
});
