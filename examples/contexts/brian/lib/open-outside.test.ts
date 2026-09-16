import { afterEach, describe, expect, test } from "bun:test";

import { openOutside } from "./open-outside";

const opened: string[] = [];
const windowOpen = window.open;

afterEach(() => {
	opened.length = 0;
	window.open = windowOpen;
});

describe("a link out of Tend", () => {
	test("goes through the app's port where one takes it, and opens a new window where none does", () => {
		window.open = ((href: string) => { opened.push(href); return null; }) as typeof window.open;
		const taken: string[] = [];
		openOutside((href) => { taken.push(href); return true; }, "https://linear.app/the/issue/THE-1");
		expect(taken).toEqual(["https://linear.app/the/issue/THE-1"]);
		expect(opened).toEqual([]);
		openOutside(() => false, "https://github.com/acme/repo/pull/212");
		openOutside(undefined, "https://github.com/acme/repo/pull/213");
		expect(opened).toEqual(["https://github.com/acme/repo/pull/212", "https://github.com/acme/repo/pull/213"]);
	});
});
