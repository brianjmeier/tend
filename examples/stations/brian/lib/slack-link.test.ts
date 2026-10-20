import { describe, expect, test } from "bun:test";

import { slackThreadOf } from "./slack-link";

describe("slackThreadOf", () => {
	test("a message link names its channel and the thread the message roots", () => {
		expect(slackThreadOf("https://acme.slack.com/archives/C0123456789/p1700000000123456")).toEqual({ channel: "C0123456789", thread: "1700000000.123456" });
	});

	test("a reply's link names the thread it sits in: thread_ts wins over the message's own timestamp", () => {
		expect(slackThreadOf("https://acme.slack.com/archives/C0123456789/p1700000099000001?thread_ts=1700000000.123456&cid=C0123456789")).toEqual({ channel: "C0123456789", thread: "1700000000.123456" });
	});

	test("a channel link names the channel alone: there is no thread", () => {
		expect(slackThreadOf("https://acme.slack.com/archives/C0123456789")).toEqual({ channel: "C0123456789", thread: null });
	});

	test.each([
		["not a link at all"],
		["https://acme.slack.com/archives/lowercase/p1700000000123456"],
		["https://acme.slack.com/archives/C0123456789/p17000000001234"],
		["ftp://acme.slack.com/archives/C0123456789/p1700000000123456"],
	])("%s is refused with the shape a link has", (link) => {
		expect(() => slackThreadOf(link)).toThrow("Pass the link as Slack copies it");
	});

	test("a thread_ts that is not a timestamp is refused by name", () => {
		expect(() => slackThreadOf("https://acme.slack.com/archives/C0123456789/p1700000000123456?thread_ts=soon")).toThrow("thread_ts");
	});
});
