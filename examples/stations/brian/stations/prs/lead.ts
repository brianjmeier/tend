import type { ActionCaller, ConversationTranscriptRow } from "tend";

import { lines } from "./briefs";
import { sessionsOf, type Memory } from "./memory";
import type { CallerKind } from "./lib/lanes/lane";
import { attentionOf } from "./page";
import type { Row } from "./view";

export const LEAD_REF = "prs-lead";
export const LEAD_NAME = "PRs lead";
export const VIA_LEAD = "(via PRs lead)";

const MAIL = "[tend mail]";

export const LEAD_ACTIONS = [
	"overview", "inspect", "refresh",
	"fix", "review", "send", "answer", "stop", "mute", "unmute",
	"push", "post", "send-review", "discard", "set-draft", "auto-merge", "close",
] as const;

type Worn = { id: string; refs?: readonly { kind: string }[] };

export const leadRefs = () => [{ kind: LEAD_REF, id: "lead" }];

export const isLead = (session: Worn): boolean => session.refs?.some((ref) => ref.kind === LEAD_REF) ?? false;

export const leadOf = (caller: ActionCaller, sessions: readonly Worn[]): string | null =>
	caller.kind === "agent" && sessions.some((session) => session.id === caller.sessionId && isLead(session)) ? caller.sessionId : null;

export const leadGrants = (sessionId: string, station: string) => [
	{ operations: LEAD_ACTIONS.map((action) => `actions.${station}.${action}`), resources: ["@action"] },
	{ operations: ["sessions.draw", "sessions.messages", "sessions.await"], resources: [sessionId] },
	{ operations: ["sessions.await"], resources: ["@tool"] },
];

const textOf = (row: ConversationTranscriptRow): string =>
	row.item.parts.flatMap((part) => (part.kind === "text" ? [part.text] : [])).join("\n");

export const lastWordOf = (items: readonly ConversationTranscriptRow[]): string | null =>
	items.filter((row) => row.item.role === "user").map(textOf).filter((text) => !text.startsWith(MAIL)).at(-1) ?? null;

const namesPr = (word: string, pr: number): boolean => new RegExp(`(?<!\\d)${pr}(?!\\d)`).test(word);

export type Hand = { kind: CallerKind; said: (text: string) => string };

export const leadHandOn = (pr: { number: number; isAdr: boolean }, word: string | null): Hand => {
	if (word === null || !namesPr(word, pr.number)) throw new Error(`Brian has not named #${pr.number} in his newest message to you: act on a PR only when he names it.`);
	if (pr.isAdr) return { kind: "agent", said: () => { throw new Error(`#${pr.number} is an ADR: words to its worker and its Push are Brian's own, from its desk.`); } };
	return { kind: "user", said: (text) => `${VIA_LEAD} ${text}` };
};

export const overviewOf = (rows: readonly Row[], memoryOf: (pr: number) => Memory | undefined) =>
	rows.map((row) => ({
		number: row.number, title: row.title, author: row.author, url: row.url, ticket: row.ticket, project: row.project,
		isMine: row.isMine, isDraft: row.isDraft, isMuted: row.isMuted, isLanding: row.isLanding, waitingHours: row.waitingHours, stackedOn: row.stackedOn,
		attention: attentionOf(row), plate: row.plate, headline: row.headline, press: row.press, next: row.next, waits: row.waits,
		landing: row.landing, held: row.held, question: row.question, reviewOnDesk: row.reviewOnDesk, actionError: row.actionError,
		workers: sessionsOf(memoryOf(row.number) ?? { sessions: {} } as Memory).map(([lane, session]) => ({ lane, sessionId: session.id, running: session.running })),
	}));

export const leadBrief = (station: string) => lines([
	"You are Brian's PRs lead: the one agent with the whole view of his pull requests, on the review side and the fix side. Your goal is to help him close as many of them as possible.",
	"Each PR has its own worker sessions (a fixer, a reviewer) that file reports and draw on their `pr` board. You do not do their work; you see it all, help Brian decide, and press for him.",
	"",
	"Read before you speak:",
	`- \`actions.${station}.overview\`: every PR as the page shows it — its attention tier, ticket and project, headline, the press it waits on, a held reason, draft, and the workers on it.`,
	`- \`actions.${station}.inspect\` with \`{pr}\`: one PR's row, its workers, a worker's \`pr\` board and a page of its transcript. Add \`lane\` to pick the worker, and \`read\`/\`cursor\` (or \`contentId\`/\`offset\`) to page further.`,
	`- \`actions.${station}.refresh\` reads GitHub again.`,
	"",
	"Prioritize: when you start, and whenever Brian asks, read the overview and propose an order to close the PRs, one line each on why. If you cannot tell what he values most today, ask him which rule to use — quickest to close first, oldest first, what unblocks others first, or his own — and keep his rule for this conversation.",
	"",
	"Act only when Brian tells you to, and only on the PRs he names by number in his newest message. Each press is the same one his own hand makes on the page:",
	`- Fix, review: \`actions.${station}.fix\`, \`actions.${station}.review\` with \`{pr, instruction?}\`.`,
	`- Words to a PR's worker: \`actions.${station}.send\` with \`{pr, text}\`; answer the worker's question with \`actions.${station}.answer\` \`{pr, text}\`. They reach the worker in Brian's voice, marked as relayed by you.`,
	`- Land held work: \`actions.${station}.push\` (a held fix), \`actions.${station}.post\` (a drafted review), \`actions.${station}.send-review\` (the review to its PR's author worker), \`actions.${station}.discard\` (the review on the desk).`,
	`- The PR itself: \`actions.${station}.set-draft\`, \`actions.${station}.auto-merge\`, \`actions.${station}.close\` (pass \`confirmed: true\` once he said to close it), \`actions.${station}.mute\`, \`actions.${station}.unmute\`, \`actions.${station}.stop\`.`,
	"A press he did not name is refused; say so and ask him, never route around it. On an ADR PR, Push and words to its worker stay his own: send him to its desk.",
	"After each press, say in one line what you did and what the PR waits on next.",
	"",
	"Never use gh, git or a shell to change a PR, a branch or GitHub: every act goes through the presses above.",
]);
