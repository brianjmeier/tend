import { expect, test } from "bun:test";

import { slackWatchOfLink } from "./slack-watch";

test("a message link is the whole conversation: the station parses the channel and thread from it", () => {
	expect(slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", everyMinutes: 5, label: "Beta question" })).toEqual({ channel: "C0123456789", thread: "1700000000.123456", everyMinutes: 5, label: "Beta question" });
	expect(slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000099000001?thread_ts=1700000000.123456" })).toMatchObject({ channel: "C0123456789", thread: "1700000000.123456", everyMinutes: 15 });
});

test("a channel link watches the channel alone", () => {
	const watch = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789" });
	expect(watch).toMatchObject({ channel: "C0123456789", everyMinutes: 15 });
	expect(watch.thread).toBeUndefined();
});
