import type { ActionCaller, ActionProps, InferActionInput } from "tend";

import { messageOf } from "./lib/errors";
import { prCheckJqOf } from "./lib/github-requests";
import type { ManagedCommandRunner } from "./lib/managed-command";
import { runChecked } from "./lib/managed-command";
import {
	createScheduledSends,
	scheduledSendsInput,
	sendCheckFieldsOf,
	sendCheckResultOf,
	type ScheduledSendStore,
	type SendCheck,
	type SendCheckResult,
	type SendCreator,
	type SendReach,
} from "./lib/scheduled-sends";
import type { WorkingHours } from "./lib/working-hours";

const ID = { type: "string", description: "The scheduled send's id, from listScheduledSends." } as const;

export const editScheduledSendInput = {
	id: ID,
	channel: { ...scheduledSendsInput.channel, optional: true },
	thread: { type: "string", optional: true, description: "The thread's ts to reply in; \"\" posts a new message instead." },
	intent: { ...scheduledSendsInput.intent, optional: true },
	at: { ...scheduledSendsInput.at, optional: true },
	prs: { ...scheduledSendsInput.prs, optional: true },
	require: { ...scheduledSendsInput.require, optional: true },
} as const;

const cancelInput = { id: ID } as const;

const markSentInput = { id: ID, link: { type: "string", description: "The link to the message you posted." } } as const;

const creatorOf = (caller: ActionCaller): SendCreator => {
	if (caller.kind !== "agent") throw new Error("Ask an agent to schedule the message: the session that schedules it writes it when it goes out.");
	return { sessionId: caller.sessionId, callsign: caller.callsign };
};

/** A PR's live checks, read from GitHub one PR at a time with only the fields they need, already reduced; a PR that cannot be read is unread. */
export const liveSendChecks = (runner: ManagedCommandRunner, repository: string, reviewBot: string) =>
	async (prs: readonly number[], require: readonly SendCheck[]): Promise<SendCheckResult[]> => {
		const results: SendCheckResult[] = [];
		for (const pr of prs) {
			try {
				const read: unknown = JSON.parse(await runChecked(runner, ["gh", "pr", "view", String(pr), "--repo", repository, "--json", sendCheckFieldsOf(require), "--jq", prCheckJqOf(reviewBot)]));
				results.push(sendCheckResultOf(pr, read, require, reviewBot));
			} catch (error) {
				results.push({ pr, failed: [`unread (${messageOf(error)})`] });
			}
		}
		return results;
	};

/** Workers' scheduled sends: the verbs every station's sessions call, the
 *  board's edit and cancel, and the pass that sends what is due. */
export const scheduledSendActions = ({ station, store, now, newId, hours }: {
	station: string;
	store: ScheduledSendStore;
	now: () => number;
	newId: () => string;
	hours: Pick<WorkingHours, "isWorking" | "nextWorkingStart" | "describe">;
}) => {
	const sendsWith = (check: Parameters<typeof createScheduledSends>[0]["check"]) => createScheduledSends({ station, store, now, newId, hours, check });
	const unchecked = sendsWith(async () => { throw new Error("Only a pass checks PRs."); });
	const actions = {
		scheduleSend: {
			description: "Schedule a Slack message to go out later, instead of Slack's scheduler. Give what it should say as intent and the PRs it is about with the checks each must pass; at `at` Tend checks each PR live, leaves out the ones that fail (skipping the message and mailing you when none pass; a PR it cannot read is re-checked on the next passes first) and mails you, or a session Workers picks if you have gone, to write it and post it once. Scheduling the same topic for the same channel again updates that send.",
			access: "all" as const,
			input: scheduledSendsInput,
			run: (_tend: unknown, input: InferActionInput<typeof scheduledSendsInput>, ctx: ActionProps) => unchecked.schedule(creatorOf(ctx.caller), input),
		},
		listScheduledSends: {
			description: "Every scheduled send, whoever scheduled it, soonest first: channel, topic, intent, when, who scheduled it, its state and the last check.",
			access: "all" as const,
			input: {},
			run: async () => ({ sends: await unchecked.list() }),
		},
		editScheduledSend: {
			description: "Change a scheduled send before it goes out: its channel, thread, intent, time, PRs or checks.",
			access: "all" as const,
			input: editScheduledSendInput,
			run: (_tend: unknown, input: InferActionInput<typeof editScheduledSendInput>) => unchecked.edit(input),
		},
		cancelScheduledSend: {
			description: "Cancel a scheduled send so it never goes out.",
			access: "all" as const,
			input: cancelInput,
			run: (_tend: unknown, input: InferActionInput<typeof cancelInput>) => unchecked.cancel(input.id),
		},
		markScheduledSent: {
			description: "Record that you posted a scheduled send Workers mailed you, with the message's link; it is then sent and never posts again.",
			access: "all" as const,
			input: markSentInput,
			run: (_tend: unknown, input: InferActionInput<typeof markSentInput>, ctx: ActionProps) => unchecked.markSent(ctx.caller.kind === "agent" ? ctx.caller.sessionId : null, input),
		},
	};
	const upcoming = async () => (await unchecked.list()).filter((send) => send.state === "scheduled" || send.state === "composing");
	const pass = (check: Parameters<typeof sendsWith>[0], reach: SendReach) => sendsWith(check).pass(reach);
	return { actions, upcoming, pass };
};
