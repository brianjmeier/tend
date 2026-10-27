import { expect, test } from "bun:test";

import { testClock } from "tend/testing";
import { createIsolateRunner, spawnIsolate } from "../../../../../../apps/daemon/src/isolate/isolate-runner";
import { isolateCommand } from "../../../../../../apps/daemon/src/isolate/isolate-command";
import { compileMonitor, runMonitorOnce } from "../lib/monitor-runtime";
import { SLACK_LOGIN, slackTokenOf, slackWatchOfLink, slackWatchOfSource, slackWatchSource } from "./slack-watch";

test("a message link is the whole conversation: the station parses the channel and thread from it", () => {
	expect(slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", everyMinutes: 5, label: "Beta question" })).toEqual({ channel: "C0123456789", thread: "1700000000.123456", everyMinutes: 5, label: "Beta question" });
	expect(slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000099000001?thread_ts=1700000000.123456" })).toMatchObject({ channel: "C0123456789", thread: "1700000000.123456", everyMinutes: 15 });
});

test("a channel link watches the channel alone", () => {
	const watch = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789" });
	expect(watch).toMatchObject({ channel: "C0123456789", everyMinutes: 15 });
	expect(watch.thread).toBeUndefined();
});

test("the check runs in its isolate on api alone: it makes no api.run call, takes the token from the run input, and sends it only in the slack.com header", async () => {
	const clock = testClock({ startsAt: Date.parse("2026-10-26T12:00:00.000Z") });
	const isolates = createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers: clock.timers });
	const asked: { url: string; authorization: string | undefined }[] = [];
	const commands: (readonly string[])[] = [];
	const replies: Readonly<Record<string, unknown>> = {
		"auth.test": { ok: true, user_id: "U-ME" },
		"conversations.replies": { ok: true, messages: [{ ts: "1700000000.123456", user: "U-ME", text: "Can you review?" }] },
		"conversations.history": { ok: true, messages: [{ ts: "1700000001.000001", user: "U-ANA", text: "On it" }] },
		"users.info": { ok: true, user: { profile: { display_name: "Ana" } } },
	};
	const watch = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", label: "Review" });
	const run = await runMonitorOnce(compileMonitor(slackWatchSource(watch)), {
		isolate: (input) => isolates.start(input).answer,
		run: async (argv) => {
			commands.push(argv);
			return { exitCode: 1, stdout: "", stderr: "" };
		},
		input: { token: "xoxp-secret" },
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
	expect(commands).toEqual([]);
	expect(slackWatchSource(watch)).not.toContain("xoxp-secret");
	expect(JSON.stringify(run)).not.toContain("xoxp-secret");
});

const LOGIN = JSON.stringify({ [SLACK_LOGIN.key]: { tokens: { access_token: "xoxp-secret" } } });

test("the station reads the Slack login from where Pi keeps it under the person's home", async () => {
	const read: string[] = [];
	expect(await slackTokenOf({ home: "/Users/ana", read: async (path) => { read.push(path); return LOGIN; } })).toBe("xoxp-secret");
	expect(read).toEqual(["/Users/ana/.pi/agent/mcp-auth.json"]);
});

test("a missing or unreadable login, or one without a Slack token, is not found where Pi keeps it", async () => {
	const refusal = "Slack login not found where Pi keeps it (/Users/ana/.pi/agent/mcp-auth.json)";
	await expect(slackTokenOf({ home: "/Users/ana", read: async () => { throw new Error("ENOENT"); } })).rejects.toThrow(refusal);
	await expect(slackTokenOf({ home: "/Users/ana", read: async () => "not json" })).rejects.toThrow(refusal);
	await expect(slackTokenOf({ home: "/Users/ana", read: async () => "{}" })).rejects.toThrow(refusal);
	await expect(slackTokenOf({ home: undefined, read: async () => LOGIN })).rejects.toThrow("Slack login not found where Pi keeps it (~/.pi/agent/mcp-auth.json)");
});

test("a watch's stored source gives back its watch, whether written now or before the station read the login", () => {
	const watch = slackWatchOfLink({ link: "https://acme.slack.com/archives/C0123456789/p1700000000123456", label: "Review" });
	expect(slackWatchOfSource(slackWatchSource(watch))).toEqual(watch);
	const before = `const W = ${JSON.stringify({ ...watch, ...SLACK_LOGIN })};\nconst login = await api.run(["sh", "-c", 'cat "$HOME/$0"', W.file]);`;
	expect(slackWatchOfSource(before)).toEqual(watch);
	expect(slackWatchOfSource(`const W = ${JSON.stringify(watch)};\nreturn { status: "ok", summary: "mine" };`)).toBeUndefined();
	expect(slackWatchOfSource('return { status: "ok", summary: "x" };')).toBeUndefined();
});
