import { expect, test } from "bun:test";

import { testClock } from "tend/testing";
import { createIsolateRunner, spawnIsolate } from "../../../../../../apps/daemon/src/isolate/isolate-runner";
import { isolateCommand } from "../../../../../../apps/daemon/src/isolate/isolate-command";
import { compileMonitor, runMonitorOnce } from "../lib/monitor-runtime";
import { SLACK_LOGIN, slackWatchOfLink, slackWatchSource } from "./slack-watch";

test("a message link is the whole conversation: the station parses the channel and thread from it", () => {
	expect(slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", everyMinutes: 5, label: "Beta question" })).toEqual({ channel: "C0123456789", thread: "1700000000.123456", everyMinutes: 5, label: "Beta question" });
	expect(slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000099000001?thread_ts=1700000000.123456" })).toMatchObject({ channel: "C0123456789", thread: "1700000000.123456", everyMinutes: 15 });
});

test("a channel link watches the channel alone", () => {
	const watch = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789" });
	expect(watch).toMatchObject({ channel: "C0123456789", everyMinutes: 15 });
	expect(watch.thread).toBeUndefined();
});

test("the check runs in its isolate on api alone: it reads the login through api.run and Slack through api.fetch, with the token only in the header", async () => {
	const clock = testClock({ startsAt: Date.parse("2026-10-26T12:00:00.000Z") });
	const isolates = createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers: clock.timers });
	const asked: { url: string; authorization: string | undefined }[] = [];
	const replies: Readonly<Record<string, unknown>> = {
		"auth.test": { ok: true, user_id: "U-ME" },
		"conversations.replies": { ok: true, messages: [{ ts: "1700000000.123456", user: "U-ME", text: "Can you review?" }] },
		"conversations.history": { ok: true, messages: [{ ts: "1700000001.000001", user: "U-ANA", text: "On it" }] },
		"users.info": { ok: true, user: { profile: { display_name: "Ana" } } },
	};
	const watch = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", label: "Review" });
	const run = await runMonitorOnce(compileMonitor(slackWatchSource(watch)), {
		isolate: (input) => isolates.start(input).answer,
		run: async () => ({ exitCode: 0, stdout: JSON.stringify({ [SLACK_LOGIN.key]: { tokens: { access_token: "xoxp-secret" } } }), stderr: "" }),
		fetch: (async (input: string, init: RequestInit) => {
			const url = new URL(input);
			asked.push({ url: `${url.pathname}?${url.searchParams.toString()}`, authorization: (init.headers as Record<string, string>).Authorization });
			return new Response(JSON.stringify(replies[url.pathname.replace("/api/", "")]));
		}) as unknown as typeof fetch,
		previous: undefined,
		clock,
	}, 5_000, new AbortController().signal);
	expect(run.report).toMatchObject({ status: "ok", summary: "Review: watching, 2 messages so far." });
	expect(asked.map(({ url }) => url)).toEqual([
		"/api/auth.test?",
		"/api/conversations.replies?channel=C0123456789&ts=1700000000.123456&limit=200",
		"/api/conversations.history?channel=C0123456789&limit=100&oldest=1700000000.123456",
		"/api/users.info?user=U-ME",
		"/api/users.info?user=U-ANA",
	]);
	expect(new Set(asked.map(({ authorization }) => authorization))).toEqual(new Set(["Bearer xoxp-secret"]));
	expect(JSON.stringify(run)).not.toContain("xoxp-secret");
});
