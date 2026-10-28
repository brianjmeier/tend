import { describe, expect, test } from "bun:test";
import { causeOf, plainTextOf, summaryLineOf, wellFormed } from "./text";

describe("plainTextOf", () => {
	test("drops OSC, CSI and short escapes, so only the words are left", () => {
		const said = "\u001b]777;notify;Pi;Ready for input\u0007\u001b]8;;https://x\u001b\\link\u001b]8;;\u001b\\ \u001b[?25l\u001b[31mred\u001b[0m \u001b7saved\u001b8 \u001b(Bascii";
		expect(plainTextOf(said)).toBe("link red saved ascii");
	});

	test("an OSC the program never ended is dropped to the end of the output", () => {
		expect(plainTextOf("429: budget\u001b]777;notify;Pi;Ready")).toBe("429: budget");
	});

	test("8-bit control sequences are dropped like their escaped forms", () => {
		expect(plainTextOf("\u009b31mred\u009b0m \u009d0;title\u0007done")).toBe("red done");
	});

	test("a carriage return breaks the line instead of joining what it overwrote", () => {
		expect(plainTextOf("Receiving 10%\rReceiving 100%\r\ndone")).toBe("Receiving 10%\nReceiving 100%\ndone");
	});
});

describe("causeOf", () => {
	test("a progress line overwritten in place reads as its last state, not run together", () => {
		expect(causeOf("Receiving 10%\rReceiving 100%\nerror: the remote hung up")).toBe("Receiving 100%\nerror: the remote hung up");
	});
});

describe("summaryLineOf", () => {
	test("skips headings, fences and rules for the first line that says something", () => {
		expect(summaryLineOf("# THE-6321 slice rules (all slices)\n\nRoute all uploads through …")).toBe("Route all uploads through …");
		expect(summaryLineOf("---\n```ts\n## Goal\n- **Fix** the `retry` [loop](https://x)")).toBe("Fix the retry loop");
	});

	test("a brief without a heading gives its first line, clipped", () => {
		const long = `${"Make the sidebar read cleanly ".repeat(5)}\nsecond line`;
		const summary = summaryLineOf(long);
		expect(summary.length).toBe(80);
		expect(summary.endsWith("…")).toBe(true);
		expect(summary.startsWith("Make the sidebar read cleanly")).toBe(true);
		expect(summaryLineOf("Fix the flaky test\nwith more detail")).toBe("Fix the flaky test");
	});
});

test("well-formed text swaps a lone surrogate for the replacement character and keeps whole emoji", () => {
	expect(wellFormed("found 🙂".slice(0, -1))).toBe("found �");
	expect(wellFormed("found 🙂")).toBe("found 🙂");
});
