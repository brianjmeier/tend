import { CI_GAP_WORDS, REQUIRED_CHECK } from "./head-checks";
import { LEAD_DECISIONS_LINE, PROPOSE_DECISION_ACTION, READ_DECISIONS_ACTION } from "../decisions-guidance";
import type { Skills } from "tend";
import { createLead, type LeadSkill, type LeadWatchConfig, type Subject } from "../lead";
import type { SessionMonitors } from "../session-monitors";
import { PLATES } from "./view-presentation";
import { STATION_LEAD_ON_PROJECTS } from "../projects/peer-guidance";
import { sessionsOf, type Memory } from "./memory";
import { attentionOf } from "./page";
import type { Row } from "./view";

import type { PrSide } from "./side";
import { STATION_TROUBLE_TAG } from "../lead-ref";
import { REQUEST_REVIEWERS_LINE } from "../reviewer-requests";

export const BACKLOG_COLLABORATE = "actions.backlog.collaborate";

const REVIEWERS_PRESSES = (station: string): readonly string[] => [
	`Review: \`actions.${station}.review\` with \`{pr, instruction?, writes?}\`; \`writes: false\` on your own PR opens a self-review round Fixers keeps from committing, pushing or writing to GitHub, with previews still open. Review answers \`posting\`; tell Brian before pressing: an approval of an author whose approvals are held waits for your Post; a request-changes review posts to GitHub directly; the reviewer holds only what it judges you should read first.`,
	`Words to a PR's worker: \`actions.${station}.send\` with \`{pr, text}\`; answer the worker's question with \`actions.${station}.answer\` \`{pr, text}\`, or pick one of its options with \`actions.${station}.choose\` \`{pr, option}\` (an option that names a press runs it without waking the worker). These are presses: your words reach the worker as mail in your own name, and a pick that names a press is pressed with Brian's hand.`,
	`Land held work: \`actions.${station}.post\` (a drafted review), \`actions.${station}.discard\` (the review on the desk). The PR itself: \`actions.${station}.mute\`, \`actions.${station}.unmute\`, \`actions.${station}.stop\`.`,
	`A write Tend started and lost track of (the refusal says it was cut off and Tend can't tell whether it ran), only on his word: \`actions.${station}.settleEffect\` with \`{pr, lane, outcome: "never-ran" | "ran", reason}\`. never-ran lets the lane start again; ran accepts it as done. Pass his reason.`,
	`The station's own switch, only when he asks: \`actions.${station}.reviewing\` with \`{mode: "off" | "on"}\`.`,
	"Read a pull request itself with `actions.fixers.view`, `actions.fixers.diff`, `actions.fixers.find` and `actions.fixers.checkLogs`.",
];

const REVIEWERS_RULES: readonly string[] = [
	STATION_LEAD_ON_PROJECTS,
	LEAD_DECISIONS_LINE,
	"Brian names a PR by its number, or by @callsign of one of its workers.",
	"A press is done only when its answer says so. Tell Brian a refused press was refused, with its reason and what he must do instead. Never report work as started from the press alone.",
	`Mail tagged \`${STATION_TROUBLE_TAG}\` is the station handing you a PR it could not move by itself: a worker that gave up, or a step that kept failing. Read the PR and the transcript the mail names, find why, and tell Brian in a few lines what went wrong and the press you would make; the press waits for his word. When the cause is a bug in the station, say where.`,
	REQUEST_REVIEWERS_LINE,
];

const watchPrsLine = (station: string): string =>
	`To wait until pull requests are ready at their current head — a new push, CI green there, the review bot approved that head — arm \`actions.${station}.watchPrs\` with \`{name, prs, require, then?}\`: \`prs\` is PR numbers ("3958") or \`["open"]\` for every open PR, including ones opened later, which fires only for heads pushed or opened after you arm it; \`require\` lists \`new-head\`, \`ci-green-at-head\` and/or \`bot-approved-at-head\`, all of which must hold. \`new-head\` holds for any head other than the one GitHub shows as you arm it, so it fires on the next push and on each push after. Arming reads each named PR's head from GitHub, so a watch armed right after a push never fires for the head before it; when that read fails, the answer's \`warning\` says so and the watch waits for the next push. It mails you once per head, one mail a pass naming every PR newly met, and keeps watching new pushes until you remove it; \`then: {kind: "act", action, input}\` instead runs that action as you for each PR met, with \`pr\` added to its input; such a watch names its PRs (never \`["open"]\`) and is refused when armed if the action would be refused on any of them.`;

export const reviewersLeadSkill = (station: string): LeadSkill => ({
	...leadSkill(station),
	who: "other people's pull requests that ask for his review. Each has its own reviewer session that files a report and draws on its `pr` board; you do not do its work, you see it all, help him decide, and press for him",
	presses: [...REVIEWERS_PRESSES(station)],
	rules: [...REVIEWERS_RULES],
	monitors: [watchPrsLine(station)],
});

export const leadSkill = (station: string): LeadSkill => ({
	who: "his own pull requests, from the first fix to the merge. Each PR has its own worker sessions (a fixer, a second pass, a self-review) that file reports and draw on their `pr` board; you do not do their work, you see it all, help him decide, and press for him",
	reads: [
		`\`actions.${station}.overview\`: every PR as the page shows it — its attention tier, ticket and project, headline, the press it waits on, a held reason, draft, and the workers on it.`,
		`\`actions.${station}.inspectPr\` with \`{pr}\`: one PR's row, its workers, a worker's boards and a page of its transcript. Add \`lane\` to pick the worker, and \`read\`/\`cursor\` (or \`contentId\`/\`offset\`) to page further.`,
		`\`actions.${station}.explain\` with \`{pr}\`: each PR lane's current work and checks, plus the smallest sets of switch changes or presses that would start it.`,
		`\`actions.${station}.refresh\` reads GitHub again.`,
	],
	presses: [
		`Create follow-up work in Backlog when Brian asks: \`${BACKLOG_COLLABORATE}\` with \`{title, body?, notes?, priority?, startWhenSpecced?}\`. It files the ticket, starts Backlog's spec worker, and when \`startWhenSpecced\` is not false a green landed spec can delegate a Worker and return to PRs without another person press.`,
		`Fix, review: \`actions.${station}.fix\`, \`actions.${station}.review\` with \`{pr, instruction?, writes?}\` (\`writes: false\`: a self-review round that makes no commits, pushes or GitHub writes). Review answers \`posting\`; tell Brian before pressing: an approval of an author whose approvals are held waits for your Post; a request-changes review posts to GitHub directly; the reviewer holds only what it judges you should read first. Ask again whether a merge-queue ejection is flaky: \`actions.${station}.verdict\` with \`{pr}\`; read a PR's approvals for follow-ups again: \`actions.${station}.followups\` with \`{pr}\`; file a refused flake or follow-up ticket again: \`actions.${station}.refile\` with \`{pr}\`.`,
		`Words to a PR's worker: \`actions.${station}.send\` with \`{pr, text}\`; answer the worker's question with \`actions.${station}.answer\` \`{pr, text}\`, or pick one of its options with \`actions.${station}.choose\` \`{pr, option}\` (an option that names a press runs it without waking the worker). These are presses: your words reach the worker as mail in your own name, and a pick that names a press is pressed with Brian's hand.`,
		`Land held work: \`actions.${station}.push\` (a held fix), \`actions.${station}.discard\` (the review on the desk).`,
		`The PR itself: \`actions.${station}.set-draft\`, \`actions.${station}.auto-merge\`, \`actions.${station}.rebase\` and \`actions.${station}.squash\` (both rewrite his branch; a conflict starts a fixer), \`actions.${station}.close\` (pass \`confirmed: true\` once he said to close it), \`actions.${station}.mute\`, \`actions.${station}.unmute\`, \`actions.${station}.stop\`.`,
		`A PR that must not leave draft: \`actions.${station}.block\` with \`{pr, reason}\` and the \`decision\` or \`ask\` it waits on keeps it a draft and labelled until that is answered; \`actions.${station}.unblock\` \`{pr, id}\` clears it sooner, and its setter hears it.`,
		`Who pushes to a PR, only on his word: \`actions.${station}.reassignLease\` with \`{pr, to}\` gives its lease to a session id standing now, or to this station with \`to: "${station}"\`; the old holder and the new one hear it. A lease he gives to Fixers stays there: sessions that ask wait, and you hear each new ask; hand it on only on his word, with \`actions.${station}.releaseLease\` \`{pr}\`, which gives it to the oldest session asking, or end the hold with \`actions.${station}.delegateLease\` \`{pr, verbs: []}\`, and the next pass gives it to the oldest asker. \`actions.${station}.leases\` reads every lease, its holder's state and since when it has been idle.`,
		`What must hold before a PR merges, beyond approvals and checks, is set once in code and kept by the station, never carried in your memory or mail: \`actions.${station}.mergeRules\` with \`{pr, rules}\` (\`after: #4107\` for merge order, \`preview\`, \`testRecord\`, \`approvals: 2\`, \`note: <text>\` that only Brian clears) replaces the PR's whole list, so read what it has first in \`mergeRules\` on its \`actions.${station}.inspectPr\` row (each rule met or unmet, who set it, and whether it holds the PR in draft); \`overview\` lists them for every PR. Once a preview round or test record is posted at the current head, \`actions.${station}.ruleMet\` with \`{pr, rule, link}\` records it with the comment's link; a new head unmeets it. The rules show on the Fixers page and nowhere on GitHub. The station keeps the draft state and auto-merge, and refuses merge and auto-merge while a rule is unmet.`,
		`A preview round is a recorded step, never a Worker's memory: on his word, or when the self-review wants one, \`actions.${station}.startPreview\` with \`{pr}\` comments /preview, records the round at this head and sets its \`preview\` rule, so it does not merge until a round passes there. The station reads the preview workflow's comments and mails the round's runner when it deploys, goes live, fails, never arms or is torn down; the row shows its state. What the round needs from him (send an email, fire an event) goes on his board with \`actions.${station}.previewAsk\` \`{pr, question}\`, and his answer is mailed to the runner. \`actions.${station}.finishPreview\` with \`{pr, outcome, report, tested}\` records it; a pass at this head posts "How this PR was tested", meets the rule and tears the preview down.`,
		`A fixer stops after a run of bot-only rounds: its row reads "Fixer paused" and lists the findings. \`actions.${station}.fix\` with \`{pr}\` runs one more round and starts the count over; \`actions.${station}.dismissFindings\` with \`{pr}\` records that the bots' findings at this head get no change. Both only on his word; neither posts to GitHub.`,
		`Standing rulings a PR's fixer must honour, only on his word or a lane's stated ruling, never inferred from comments: \`actions.${station}.setRulings\` with \`{pr, rulings}\` replaces the PR's list; its row shows them and its fixer's brief lists them.`,
		`A write Tend started and lost track of (the refusal says it was cut off and Tend can't tell whether it ran), only on his word: \`actions.${station}.settleEffect\` with \`{pr, lane, outcome: "never-ran" | "ran", reason}\`. never-ran lets the lane start again; ran accepts it as done. Pass his reason.`,
		`A fixer he wants to direct himself: \`actions.${station}.to-workers\` with \`{pr}\` moves it to Workers with its checkout, only on his word and never mid-turn (\`stop\` it first).`,
		`The station's own switch, only when he asks: \`actions.${station}.fixing\` with \`{mode: "off" | "on"}\`.`,
		`His reviewer rule, only when he asks: \`actions.${station}.setReviewerRule\` with \`{logins, project?}\` (GitHub logins; a Linear project id narrows it to that project's PRs) requests them on each of his ready, green PRs with no reviewer, now and on every pass, until \`actions.${station}.clearReviewerRule\`. Do not request reviewers by hand for a PR the rule covers.`,
	],
	monitors: [`${watchPrsLine(station)} It runs one action per watch: arm a second watch for a second action. "On every push, ask CodeRabbit to resolve its threads" is \`{name, prs: ["3580", "3997"], require: ["new-head"], then: {kind: "act", action: "actions.${station}.resolveCodeRabbit", input: {}}}\`: you hold \`actions.${station}.resolveCodeRabbit\` for exactly this. It posts only "@coderabbitai resolve", once per head. Use it, not \`watch\`, for CI and review-bot conditions.`,
		`A stacked PR's CI runs only when dispatched by hand, so \`view\`, \`find\` and \`overview\` say "${CI_GAP_WORDS["not-run"]}" or "${CI_GAP_WORDS.unknown}" when they cannot call it passing. Neither is green: say so in your reports, and dispatch CI before a preview round. \`ci-green-at-head\` waits for ${REQUIRED_CHECK} to pass on such a PR.`,
	],
	rules: [
		STATION_LEAD_ON_PROJECTS,
		LEAD_DECISIONS_LINE,
		"Brian names a PR by its number, or by @callsign of one of its workers. On an ADR PR, Push and words to its worker stay his own: send him to its desk.",
		"A press is done only when its answer says so. Tell Brian a refused press was refused, with its reason and what he must do instead: on an ADR PR, push from that PR's desk. Never report work as started from the press alone.",
		`Mail tagged \`${STATION_TROUBLE_TAG}\` is the station handing you a PR it could not move by itself: a worker that gave up, or a step that kept failing. Its row reads station trouble and stays off Needs you. Read the PR and the transcript the mail names, find why, and tell Brian in a few lines what went wrong and the press you would make; the press waits for his word, as any other does. When the cause is a bug in the station, say where.`,
		"Every open PR of Brian's moves or asks: when one stalls a whole pass, the station climbs its unblock ladder (retry the lane, start self-review or mark a draft on main ready, skip a review bot past its budget, start a fixer) and then raises one question on your board per reason, listing every PR stalled for it, why and what was tried. His answer there runs by itself on the PRs it names, or on all of them, including \"Request review from …\": do not press it again. Its row leads with the reason, on Stuck, or on Needs you once asked (`<reason> · asked you`).",
		REQUEST_REVIEWERS_LINE,
		"When Brian tells you to nudge Slack about a PR, use your program's own Slack plugin or MCP tool directly. Do not invent a Tend Slack action, do not post automatically, and say which PR and channel/thread you nudged.",
	],
});

export const prsLead = (side: PrSide, station: string, watch: LeadWatchConfig, monitors: SessionMonitors, voice?: Skills) => createLead({ station, voice, name: side.lead.name, ref: side.lead.ref, seat: side.lead.seat, actions: side.lead.actions, extraActions: [BACKLOG_COLLABORATE, READ_DECISIONS_ACTION, PROPOSE_DECISION_ACTION, ...side.lead.reads], skill: side.lead.skill(station), watch, monitors });

const OFF_THE_PAGE = "none";

/** What the Fixers or Reviewers lead may watch on a pull request, by its number. */
export const PR_FACTS = {
	fixer: { means: "its fixer: none stands, working on a turn, or resting with its turn done", values: ["none", "working", "resting"] },
	gaveUp: { means: "whether Fixers gave up fixing it", values: ["yes", "no"] },
	plate: { means: "where its row stands on the page, or none once it left the page", values: [...PLATES, OFF_THE_PAGE] },
	listed: { means: "whether it is still on the page: merged and closed pull requests leave it", values: ["yes", "no"] },
} as const;

export const UNLISTED_PR: Readonly<Record<keyof typeof PR_FACTS, string>> = { fixer: "none", gaveUp: "no", plate: OFF_THE_PAGE, listed: "no" };

const fixerOf = (fixer: { running: boolean } | undefined): string => {
	if (fixer === undefined) return "none";
	return fixer.running ? "working" : "resting";
};

/** A listed pull request's facts, as the page and its memory show them. */
export const prFactsOf = (standing: { fixer: { running: boolean } | undefined; gaveUp: boolean; plate: string }): Readonly<Record<keyof typeof PR_FACTS, string>> =>
	({ fixer: fixerOf(standing.fixer), gaveUp: standing.gaveUp ? "yes" : "no", plate: standing.plate, listed: "yes" });

export const prSubject = (pr: { number: number; isAdr: boolean; callsigns: readonly string[] }): Subject => ({
	label: `#${pr.number}`,
	names: [String(pr.number), ...pr.callsigns],
	reserved: pr.isAdr ? `#${pr.number} has the adr label, so its worker's words and its Push are Brian's own, from its desk.` : null,
});

export const overviewOf = (rows: readonly Row[], memoryOf: (pr: number) => Memory | undefined) =>
	rows.map((row) => ({
		number: row.number, title: row.title, author: row.author, url: row.url, ticket: row.ticket, project: row.project,
		isMine: row.isMine, isDraft: row.isDraft, isMuted: row.isMuted, isLanding: row.isLanding, waitingHours: row.waitingHours, stackedOn: row.stackedOn,
		attention: attentionOf(row), plate: row.plate, headline: row.headline, ci: row.gates.find((gate) => gate.id === "ci")?.facts.join(" · ") ?? "", press: row.press, next: row.next, waits: row.waits,
		mergeRules: row.mergeRules.map((line) => ({ rule: line.rule, met: line.met, setBy: line.setBy, holdsDraft: !line.met })),
		landing: row.landing, held: row.held, question: row.question, reviewOnDesk: row.reviewOnDesk, actionError: row.actionError,
		workers: sessionsOf(memoryOf(row.number) ?? { sessions: {} } as Memory).map(([lane, session]) => ({ lane, sessionId: session.id, running: session.running })),
	}));
