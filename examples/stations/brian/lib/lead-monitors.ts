import type { ActionCaller, Tend } from "tend";

import { wakeAtInput, type ArmingHeads, type MonitorActionCheck, type SessionMonitors, type WakeAtInput } from "./session-monitors";
import { monitorThenOf, PR_REQUIREMENTS, type MonitorOwner, type MonitorThenInput } from "./worker-monitors";

type Standing = readonly { id: string; refs?: readonly { kind: string }[] }[];

type Called = { caller: ActionCaller; sessions: Standing };

export const ONLY_THE_LEAD = "Only this station's lead holds monitors here; a Worker arms its own on Workers.";

export const watchPrsInput = {
	name: wakeAtInput.name,
	prs: { type: "array", items: { type: "string" }, description: 'The pull requests to watch by number ("3958"), or ["open"] for every open pull request, including ones opened later.' },
	require: { type: "array", items: { type: "string", enum: [...PR_REQUIREMENTS] }, description: "What must hold at a PR's current head: new-head (a head other than the one GitHub shows as the watch is armed, so it fires on the next push and on every push after), ci-green-at-head (CI is green on it; a stacked PR whose required check has not run is not green), bot-approved-at-head (the review bot's latest review approves it). Listed together, all must hold. A watch never fires for a head GitHub had already replaced when it was armed." },
	description: { type: "string", optional: true, description: "What to do when it fires; the mail repeats it." },
	then: {
		type: "object",
		optional: true,
		description: 'What firing does: { kind: "mail" } (the default) mails you; { kind: "act", action, input } runs that action as you for each PR met, with pr added to input; it names its PRs, never ["open"], and is checked for each when armed. One action per watch: arm a second watch for a second action.',
		properties: {
			kind: { type: "string", enum: ["mail", "act"] },
			action: { type: "string", optional: true, description: 'For kind "act": an operation you may call, e.g. actions.fixers.comment or actions.fixers.auto-merge.' },
			input: { type: "string", optional: true, description: 'For kind "act": the action\'s input as JSON object text, without pr.' },
		},
	},
} as const;

type WatchPrsActionInput = { name: string; prs: readonly string[]; require: readonly string[]; description?: string; then?: MonitorThenInput };

type LeadOf = (caller: ActionCaller, sessions: Standing) => string | null;

const leadCallingOf = (leadOf: LeadOf) => (ctx: Called): MonitorOwner => {
	const lead = leadOf(ctx.caller, ctx.sessions);
	if (lead === null) throw new Error(ONLY_THE_LEAD);
	return { sessionId: lead };
};

/** The monitor actions a station's lead holds on its own station: timers,
 *  its list, and removing one. Anyone but the lead is refused. */
export const leadMonitorActions = (monitors: SessionMonitors, leadOf: LeadOf) => {
	const leadCalling = leadCallingOf(leadOf);
	return {
		wakeAt: {
			description: "Wake me at a time, on a schedule, or both: a mail \"[monitor <name>] it is <time>: <description>\" reaches me at `at` (a time with its offset) and then every `everyMinutes`, reviving me if I rest. A beat missed while Tend was down fires once.",
			input: wakeAtInput,
			run: async (_tend: unknown, input: WakeAtInput, ctx: Called) => monitors.wakeAt(leadCalling(ctx), input),
		},
		listMonitors: {
			description: "My monitors on this station: each timer with when it is next due, and each PR watch with the heads it already fired for.",
			input: {},
			run: async (_tend: unknown, _input: Record<string, never>, ctx: Called) => ({ monitors: await monitors.listFor(leadCalling(ctx)) }),
		},
		removeMonitor: {
			description: "Drop one of my monitors.",
			input: { monitorId: "string" } as const,
			run: async (_tend: unknown, input: { monitorId: string }, ctx: Called) => monitors.remove(leadCalling(ctx), input.monitorId),
		},
	};
};

/** The PR watch a lead holds where its station reads pull requests: it
 *  starts from the heads `heads` reads as it is armed. */
export const leadWatchPrs = (monitors: SessionMonitors, leadOf: LeadOf, heads: ArmingHeads) => {
	const leadCalling = leadCallingOf(leadOf);
	return {
		description: "Mail me, or run one action, once per head when pull requests meet what I require there — a new head, CI green, the review bot approved that head — one mail a pass naming every PR newly met, until I remove it. Answers the monitor's id.",
		input: watchPrsInput,
		run: async (tend: Pick<Tend, "actions">, input: WatchPrsActionInput, ctx: Called) => {
			const owner = leadCalling(ctx);
			const check: MonitorActionCheck = (as, operation, actionInput) => tend.actions.check({ as, operation, input: actionInput });
			return monitors.watchPrs(owner, { name: input.name, prs: input.prs, require: input.require, ...(input.description === undefined ? {} : { description: input.description }), ...(input.then === undefined ? {} : { then: monitorThenOf(input.then) }) }, check, heads);
		},
	};
};
