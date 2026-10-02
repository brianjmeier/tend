/**
 * The vocabulary the PRs tests speak: what GitHub says about a pull request,
 * what Tend remembers about it, and what Brian sees on the page. Nothing here
 * names the implementation — `board.ts` turns a world into rows through
 * whatever code stands behind the page.
 */

import type { HeldFor } from "../lib/landing-judgment";

export type Plate = "needsYou" | "working" | "landed" | "yours" | "volunteers" | "later" | "yourDrafts" | "muted";
export type LaterGroup = "waiting" | "with-author" | "drafts" | "muted";
export type Tone = "bad" | "warn" | "ok" | "none";
export type GateId = "ci" | "review" | "rebase" | "land";
/** The rail: nothing starts by itself · the lane starts on its own, and its worker decides whether the work lands or holds. */
export type Mode = "off" | "on";

/** `me` stands for Brian wherever a login is named. */
export const ME = "me";

/** What GitHub says about one pull request, as a person would say it. */
export type Pull = {
	number: number;
	title?: string;
	author?: string;
	head?: string;
	branch?: string;
	base?: string;
	/** The base branch's tip, as GitHub reads it. */
	baseHead?: string;
	isDraft?: boolean;
	isAdr?: boolean;
	isCrossRepository?: boolean;
	isMerged?: boolean;
	isClosed?: boolean;
	/** How long ago a closed PR was closed; an hour when not said. */
	closedHoursAgo?: number;
	ci?: "green" | "failing" | "running" | "unknown";
	failingChecks?: string[];
	hasConflicts?: boolean;
	isBehind?: boolean;
	approvals?: number;
	/** Branch protection still wants an approval. */
	isApprovalShort?: boolean;
	/** Whose change request stands at this head. */
	changesRequestedBy?: string[];
	/** Whose change request was made at an older head — the author pushed since, and the reviewer has not looked again. */
	changesRequestedAtOlderHeadBy?: string[];
	requestedReviewers?: string[];
	/** CI and the review bot are both done at this head. */
	isReviewable?: boolean;
	isQueued?: boolean;
	queuePosition?: number;
	isAutoMergeOn?: boolean;
	/** The merge queue held it once and let it go. */
	wasDequeued?: boolean;
	waitingHours?: number;
	/** The head Brian last reviewed. */
	myReviewAt?: string;
	/** The head of Brian's last approval or change request; a review that only commented is no verdict. */
	myVerdictAt?: string;
	/** Which verdict it was — a change request where his stands in `changesRequestedBy` / `changesRequestedAtOlderHeadBy`, else an approval, unless said otherwise. */
	myVerdict?: "APPROVED" | "CHANGES_REQUESTED";
	/** An agent's claim comment on the review: whose, how old, whether it was closed — by a close comment, or by its review landing at that head after the claim (a review from before it closes nothing) — whether it was for an older head. */
	reviewClaim?: { by: string; agent?: string; hoursAgo?: number; isClosed?: boolean; closedBy?: string; atOlderHead?: boolean; isReviewed?: boolean; wasReviewedBeforeClaim?: boolean };
	/** A comment asking Brian to look again: by the author, `@brian re-review`, after his last review — unless said otherwise; `at` pins when it was said (epoch ms), else five minutes before each read. */
	rereviewAsk?: { by?: string; words?: string; beforeMyReview?: boolean; at?: number };
	/** Brian approved an earlier head. */
	myApprovalIsStale?: boolean;
	needsVolunteer?: boolean;
	waitingOn?: string[];
	isApproved?: boolean;
	/** Who pushed the head commit. */
	lastCommitBy?: string;
	/** Where the review bot's last review stands against the head. */
	reviewBot?: "pending" | "changesRequested" | "reviewedHead" | "reviewedOlderHead";
	/** How long ago the head was pushed. */
	headAgeMinutes?: number;
	/** Brian already asked the review bot to look again at this head. */
	hasNudgedThisHead?: boolean;
	/** The merge queue dropped this head, and why. */
	dequeuedReason?: string;
	threads?: Thread[];
};

/** One review thread, as a person would describe it. */
export type Thread = {
	by: string;
	isBot?: boolean;
	/** The review the thread was opened in. */
	in?: "APPROVED" | "CHANGES_REQUESTED" | "COMMENTED";
	severity?: "P1" | "P2" | "P3";
	lastBy?: string;
	isResolved?: boolean;
};

export type { HeldFor };

export type FixState = "running" | "queued" | "failed" | "question" | "stopped" | "unanswered";

export type WorkerState = "running" | "resting" | "failed" | "archived";

/** A worker Tend once put on the PR, and where it left its checkout. */
export type Session = { id: string; checkout?: string; state: WorkerState; role?: "fix" | "review" | "hand" };

/** What Tend remembers about it. */
export type Remembered = {
	muted?: "atHead" | "atOlderHead";
	fix?: { state: FixState; reason?: string; question?: string; options?: { label: string; consequence: string }[]; sessionId?: string };
	review?: { sessionId?: string };
	/** A review the reviewer held for Brian, why, and which landing criteria held it — `first-time` unless said. */
	draft?: { event: "APPROVE" | "REQUEST_CHANGES"; findings?: number; head?: string; why?: string; heldFor?: HeldFor[] };
	hand?: string;
	session?: Session;
	instruction?: string;
	/** A worker of ours failed twice at this head and gave up. */
	hasGivenUpAtHead?: boolean;
	/** A worker of ours pushed, reviewed or found nothing to do at this head. */
	isHandledAtHead?: boolean;
	/** The worker's last word on landing at this head: it pushed or posted (landed) or held its work for Brian, and why. */
	landing?: { by: "fix" | "review" | "self-review"; land: boolean; why: string; verdict?: "APPROVE" | "REQUEST_CHANGES"; heldFor?: HeldFor[] };
	/** A review that landed and stays on the desk for reading — a self-review that marked the PR ready. */
	kept?: { event: "APPROVE" | "REQUEST_CHANGES"; summary: string; findings?: number; why: string };
	/** The worker's last report was filed in a shape Tend could not read, and why: `needs \`land\``. */
	refusal?: string;
};

export type WorldPull = Pull & { remembered?: Remembered };

export type World = {
	me?: string;
	reviewBot?: string;
	now?: string;
	repository?: string;
	switches?: { fixing?: Mode; reviewing?: Mode };
	/** How many workers may run at once. */
	capacity?: number;
	/** The self-reviewer's route on a handed-over draft; absent means the profile's own. */
	selfReview?: { model?: string; thinkingLevel?: string };
	prs: WorldPull[];
};

export const NOW = "2026-09-11T12:00:00Z";
export const DEV = "brian";

export const headOf = (number: number): string => `${number}deadbeef`.padEnd(40, "0");
export const loginOf = (name: string, dev: string): string => (name === ME ? dev : name);
const hasMyChangeRequest = (pull: WorldPull): boolean => [...(pull.changesRequestedBy ?? []), ...(pull.changesRequestedAtOlderHeadBy ?? [])].includes(ME);
export const myVerdictStateOf = (pull: WorldPull): NonNullable<WorldPull["myVerdict"]> => pull.myVerdict ?? (hasMyChangeRequest(pull) ? "CHANGES_REQUESTED" : "APPROVED");

/** A row as Brian sees it. */
export type Seen = {
	number: number;
	plate: Plate;
	later: LaterGroup | null;
	headline: string;
	/** The colour the headline's first fact wears: bad is red, warn amber, ok green, none muted. */
	tone: Tone;
	/** The gate the headline speaks for — printed before it on the row; null for a lane's or a memory's word. */
	headlineGate: GateId | null;
	/** The press standing on the row; null where the next move is not his. */
	press: string | null;
	/** Every press the row offers, at rest or under the pointer. */
	presses: string[];
	next: string | null;
	then: string[];
	gates: { ci: Tone; review: Tone; rebase: Tone; land: Tone } | null;
	landsAfter: number | null;
	stackedOn: number | null;
	alsoAsked: string[];
	isMuted: boolean;
	/** The worker's reason for landing or holding at this head, as the row says it; null before any. */
	landing: { land: boolean; why: string } | null;
	/** The red line under the row: a start that was refused, until the head moves or the next outcome. */
	refusal: string | null;
	/** What a land Brian asked for waits on here — `Landing · #12 next`, `Waiting · after #11`; null while none stands on it. */
	land: string | null;
	/** Work held for Brian: whose it is, the criteria it held for, whether it only waits, and the conversation whose board explains it; null where nothing is held. */
	held: { side: "review" | "fix"; heldFor: HeldFor[]; onlyWaits: boolean; conversation: string | null } | null;
	/** The choices the worker's question offers. */
	options: { label: string; consequence: string }[];
};

/** What Tend did out in the world: workers started, spoken to and stopped, GitHub written to. */
export type Happened =
	| { kind: "started"; pr: number; session: string; checkout: string; goal: string; model?: string; thinkingLevel?: string }
	| { kind: "cloned"; pr: number }
	/** Words that reached a session, and in whose voice: the station's mail, the person's own prompt, an agent's mail. */
	| { kind: "spoken"; session: string; words: string; from: "station" | "user" | "agent" }
	| { kind: "woken"; session: string }
	| { kind: "restored"; session: string }
	| { kind: "stopped"; session: string }
	| { kind: "aborted"; session: string }
	| { kind: "compacted"; session: string }
	/** Archived with its clone discarded, local work and all: the end of a worker whose PR left the list. */
	| { kind: "retired"; session: string }
	| { kind: "posted"; pr: number; head: string; event: string; body: string }
	| { kind: "commented"; pr: number; body: string }
	| { kind: "setDraft"; pr: number; draft: boolean }
	| { kind: "autoMerge"; pr: number; on: boolean }
	| { kind: "closed"; pr: number };

/** What Tend remembers about a PR after the fact, as a person would ask. */
export type Memory = {
	session: string | null;
	checkout: string | null;
	draft: { head: string; event: string } | null;
	/** A landed review kept on the desk for reading. */
	kept: { head: string; event: string } | null;
	instructions: string[];
	isMuted: boolean;
	/** The worker's last word on landing: whether it landed, why, and the verdict where the work was a review. */
	landing: { land: boolean; why: string; verdict: string | null } | null;
	/** The head the worker last failed or quit at; null while none did. */
	failedAt: string | null;
};
