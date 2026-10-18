import { describe, expect, test } from "bun:test";
import { causeOf, plainTextOf } from "./text";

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
