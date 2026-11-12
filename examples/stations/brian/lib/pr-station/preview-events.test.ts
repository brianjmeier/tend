import { describe, expect, test } from "bun:test";

import { eventOf } from "./preview-events";
import { PR_4452_PREVIEW_COMMENTS } from "./testing/preview-comments-4452";

const body = (id: string) => PR_4452_PREVIEW_COMMENTS[id]!;

describe("a preview comment reads by the bot's heading, never its body text", () => {
	test("the plain live comments read as live at their commit, though their footer says the pretty URLs may fail to load", () => {
		expect(eventOf(body("6827771227"))).toEqual({ deploy: "live", commit: "b63605f" });
		expect(eventOf(body("6826254357"))).toEqual({ deploy: "live", commit: "80061b2" });
	});

	test("a live comment carrying the STALE banner is not live for any head", () => {
		expect(eventOf(body("6825641480"))).toBeNull();
		expect(eventOf(body("6827219480"))).toBeNull();
	});

	test("status comments read as deploying at their commit", () => {
		expect(eventOf(body("6827273742"))).toEqual({ deploy: "deploying", commit: "054931e" });
		expect(eventOf(body("6827367748"))).toEqual({ deploy: "deploying", commit: expect.stringMatching(/^[0-9a-f]{7}$/) });
	});

	test("the teardown comment reads as torn down", () => {
		expect(eventOf(body("6826526992"))).toEqual({ deploy: "torn down", commit: null });
	});

	test("only a heading that says the preview failed reads as failed", () => {
		expect(eventOf("<!-- theo-preview-environment:status -->\n## ❌ Preview failed\n\n**Commit:** `054931e` · **Stack:** `preview-pr-4452`")).toEqual({ deploy: "failed", commit: "054931e" });
		expect(eventOf("<!-- theo-preview-environment -->\n## ❌ Preview failed\n\n| **Commit** | `b63605f` |")).toEqual({ deploy: "failed", commit: "b63605f" });
	});

	test("a comment without the bot's marker is not a preview event", () => {
		expect(eventOf("## 🚀 Preview live\n\nPreview failed to load for me.")).toBeNull();
	});
});
