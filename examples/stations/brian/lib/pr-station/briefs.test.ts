import { NO_CLIMB } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world"

import { describe, expect, test } from "bun:test";

import { CONSEQUENCE_CHARS, LABEL_CHARS, QUESTION_CHARS } from "./ask-shape";
import { reportInput, reportOf } from "./report";
import { CLOSER_REVIEW, fixBrief, followupsBrief, guidedBrief, HELD_EXPLANATION, reviewBrief, rereviewBrief, reviewForAuthor, reviseBrief, selfReviewBrief, verdictBrief } from "./briefs";
import { leadSkill } from "./lead";
import { secondPassBrief } from "./second-pass";
import { REQUEST_REVIEWERS_LINE } from "../reviewer-requests";
import { LANDING_JUDGMENT } from "../landing-judgment";
import { saidOf, type Speaker } from "../lanes/lane";
import { EMPTY_MEMORY, HELD_SECTION, type PullRequest, type Report, type Review } from "./memory";
import { factsOf } from "./testing/board";
import { DEV, ME, type Pull } from "./testing/world";

const pull = (given: Pull, instruction: string | null = null, speaker: Speaker = { by: "user" }): PullRequest => ({ gh: factsOf(given, { prs: [given] }), memory: { ...EMPTY_MEMORY, instruction: saidOf(instruction, speaker) }, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS });

type Kind = Report["kind"];
type Field = Exclude<keyof typeof reportInput, "kind" | "pr">;
const FILLED: Record<Field, unknown> = { head: "a".repeat(40), summary: "s", verdict: "APPROVE", findings: [], simplification: "kept the parser", land: true, why: "w", heldFor: ["first-time"], question: "q", options: [], reason: "r", tried: "t", waitsOn: { kind: "pr-merged", pr: 1 }, isFlaky: true, check: "c", followups: [], replies: [] };
const FIELDS = Object.keys(FILLED) as Field[];
const requiredOf = (kind: Kind): Field[] => FIELDS.filter((field) => {
	try { reportOf({ kind, ...FILLED, [field]: undefined } as Parameters<typeof reportOf>[0], "review"); return false; }
	catch { return true; }
});
const lineFor = (brief: string, kind: Kind): string => brief.split("\n").find((line) => line.startsWith(`- kind \`${kind}\``)) ?? "";

describe("the fix brief", () => {
	test("names the PR and what is wrong with it, then makes the fixer the first line: commit, never push, and file committed or escalate", () => {
		const brief = fixBrief(pull({ number: 3260, author: ME, ci: "failing", hasConflicts: true, baseHead: "a9177708e".padEnd(40, "0") }), DEV);
		expect(brief).toContain("Fix PR #3260 (brian/the-3260 → main)");
		expect(brief).toContain("GitHub reports CONFLICTING against main @ a917770: `git fetch origin main` and rebase onto FETCH_HEAD — this clone is --single-branch, so `origin/main` is not a real ref here; resolve conflicts.");
		expect(fixBrief(pull({ number: 3260, author: ME }), DEV)).not.toContain("CONFLICTING");
		expect(brief).toContain("CI is failing; make it green.");
		expect(brief).toContain("You are the first line on this fix: rebases, squashes, amends and small tests are yours. If it is not simple, file `escalate` saying what you tried and why you stopped.");
		expect(brief).toContain("Do not push: the station pushes after a second pass reads your work.");
		expect(brief).toContain("- kind `committed` with `head` (the full 40-hex SHA of your last commit) and `summary`");
		expect(brief).toContain("- kind `escalate` with `tried`");
		expect(brief).toContain("- kind `question` with `question` when only a person can decide");
		expect(brief).not.toContain(LANDING_JUDGMENT);
		expect(lineFor(brief, "pushed")).toBe("");
		expect(lineFor(brief, "ready")).toBe("");
	});

	test("no first-line brief tells its fixer to push, offers a push, or names who receives its work", () => {
		const head = "3260".padEnd(40, "0");
		const briefs = [
			fixBrief(pull({ number: 3260, author: ME, ci: "failing" }), DEV),
			fixBrief(pull({ number: 3260, author: ME, isAdr: true, ci: "failing" }), DEV),
			fixBrief(pull({ number: 3260, author: ME, isDraft: true, hasConflicts: true }), DEV),
			fixBrief({ ...pull({ number: 3260, author: ME, head }), gh: { ...pull({ number: 3260, author: ME, head }).gh, promoteFrom: 3259 } }, DEV),
			guidedBrief(pull({ number: 3260, author: ME }), "Which way?", { label: "Rename it", consequence: "renames the file", press: "guided", guidance: "git mv a b" }, "git mv a b"),
		];
		for (const brief of briefs) {
			expect(brief).not.toMatch(/git push|`pushed`|\bPush it\b|--force-with-lease|`push` pushes/);
			expect(brief).not.toMatch(/sess-|session id|if no /i);
			expect(brief).not.toContain("to-workers");
		}
	});

	test("states one rebase rule, then a line for each fix reason, the standalone comment included", () => {
		const commentAt = Date.parse("2026-09-11T11:55:00Z");
		const brief = fixBrief(pull({ number: 3260, author: ME, ci: "failing", changesRequestedBy: ["reviewer-alpha"], threads: [{ by: "reviewer-alpha" }], comments: [{ id: "c", at: commentAt, by: "coderabbitai", isBot: true, words: "I couldn't produce a complete response." }] }), DEV);
		expect(brief).toContain("Rebase only for a conflict, a stack promotion or a refused rebase, or alongside a real fix this round already makes. Never rebase, squash, amend or force-push only because the branch is behind its base. With nothing to fix, file `nothing` and leave the head exactly as it is: no rebase, squash or push.");
		expect(brief).toContain("- CI is failing; make it green.");
		expect(brief).toContain("- A reviewer requested changes; address them.");
		expect(brief).toContain("- 1 review threads await your reply.");
		expect(brief).toContain("- 1 standalone PR comment since this head (by @coderabbitai): read it; if it asks for no change, reply if useful and file `nothing`, leaving the head untouched.");
		expect(fixBrief(pull({ number: 3260, author: ME }), DEV)).not.toContain("standalone PR comment");
	});

	test("the person's own words are not the station's brief; words the station phrased ride at the end as its own, never under his login", () => {
		expect(fixBrief(pull({ number: 3260, author: ME }, "keep the migration in one commit"), DEV)).not.toContain("keep the migration in one commit");
		expect(fixBrief(pull({ number: 3260, author: ME }, "Rebase #3260 onto origin/main", { by: "station" }), DEV).endsWith("\nRebase #3260 onto origin/main")).toBe(true);
		expect(fixBrief(pull({ number: 3260, author: ME }, "Rebase #3260 onto origin/main", { by: "station" }), DEV)).not.toContain("@brian says");
		expect(fixBrief(pull({ number: 3260, author: ME }), DEV)).not.toContain("says:");
	});

	test("words an agent left ride at the end under the agent's callsign, never under his login", () => {
		const agent: Speaker = { by: "agent", callsign: "amber-otter", sessionId: "sess-amber", brian: null };
		const fix = fixBrief(pull({ number: 3260, author: ME }, "look at the flake", agent), DEV);
		expect(fix.endsWith("\namber-otter says: look at the flake")).toBe(true);
		expect(fix).not.toContain("@brian says");
		expect(reviewBrief(pull({ number: 7, requestedReviewers: [ME] }, "look at the flake", agent), DEV).endsWith("\namber-otter says: look at the flake")).toBe(true);
		expect(selfReviewBrief(pull({ number: 7, author: ME }, "look at the flake", agent), DEV, null).endsWith("\namber-otter says: look at the flake")).toBe(true);
	});

	test("a review that only commented is named with who left it, as changes to address", () => {
		const head = "3260".padEnd(40, "0");
		const brief = fixBrief(pull({ number: 3260, author: ME, head, recordedReviews: [{ id: "c1", head, by: "reviewer-alpha", state: "COMMENTED", body: "What about retries?" }] }), DEV);
		expect(brief).toContain("- @reviewer-alpha reviewed without approving or requesting changes; treat their comments as requested changes and address them.");
		expect(fixBrief(pull({ number: 3260, author: ME }), DEV)).not.toContain("without approving");
	});
});

describe("the review brief", () => {
	test("names the PR, the skill, then the judgment, then what landing and holding is for a review: posted as filed, or a draft for a person to post", () => {
		const brief = reviewBrief(pull({ number: 7, requestedReviewers: [ME] }), DEV);
		expect(brief).toContain("Review PR #7 (reviewer-alpha/the-7 → main)");
		expect(brief).toContain("Do not post to GitHub yourself; Reviewers posts.");
		expect(brief).toContain(LANDING_JUDGMENT);
		expect(brief).toContain("Landing here is the review being posted on GitHub as you filed it: file `reviewed` with `land: true`.");
		expect(brief).toContain("Holding is filing `reviewed` with `land: false`: the review waits as a draft for a person to read and post, and a plain comment tells the author so with your `why` — write that sentence for the author to read.");
		expect(brief).toContain("`findings` (one line each), `land` and `why`;");
		expect(brief).toContain("Only the person's Post publishes that held assignment, even if the head moves.");
		expect(brief).not.toContain("needsBrian");
	});

	test("the verdict is approve or request changes, never comment, and the person's own words are not the station's brief", () => {
		const brief = reviewBrief(pull({ number: 7, requestedReviewers: [ME], isAdr: true }, "the deadline field is the risky part"), DEV);
		expect(brief).toContain("`verdict` (APPROVE | REQUEST_CHANGES)");
		expect(brief).not.toContain("COMMENT");
		expect(brief).not.toContain("the deadline field is the risky part");
	});

	test("a re-review after the head moved carries the judgment and the review's landing again, deciding afresh", () => {
		const draft: Review = { kind: "reviewed", head: "a".repeat(40), summary: "one finding", verdict: "REQUEST_CHANGES", findings: ["a finding"], land: false, heldFor: ["first-time"], why: "the first review on this repo" };
		const brief = rereviewBrief(pull({ number: 7, requestedReviewers: [ME], head: "b".repeat(40) }), draft, false);
		expect(brief).toContain("The head moved from aaaaaaa to bbbbbbb.");
		expect(brief).toContain("deciding afresh whether it lands or holds");
		expect(brief).toContain(LANDING_JUDGMENT);
		expect(brief).toContain("Landing here is the review being posted on GitHub");
	});
});

describe("the self-review brief", () => {
	test("a draft is reviewed before the world sees it, and never held: landing marks it ready, leaves auto merge to the person and posts nothing, and findings go back to Workers, never to the reviewer", () => {
		const brief = selfReviewBrief(pull({ number: 7, author: ME, isDraft: true }), DEV, null);
		expect(brief).toContain("Review PR #7 (brian/the-7 → main)");
		expect(brief).toContain("a draft of @brian's");
		expect(brief).toContain("This review stays inside Tend: never post, comment or review on GitHub.");
		expect(brief).not.toContain(LANDING_JUDGMENT);
		expect(brief).toContain("A self-review is never held");
		expect(brief).toContain("Fixers itself takes a draft out of draft only when required CI is green at the head you approved and no blocker is open on the PR");
		expect(brief).toContain("Fixers undrafts it on its own once CI turns green or the last blocker clears, with no second self-review");
		expect(brief).not.toContain("An approval always lands");
		expect(brief).toContain("your findings go back to the PR's author, and its answer lets Fixers mark the PR ready on the same conditions; no second self-review follows. Do not fix them yourself.");
		expect(brief).not.toContain("The last self-review");
		expect(brief).not.toContain("heldFor");
		expect(brief).toContain("- kind `reviewed` with `head` (the full 40-hex SHA you reviewed), `verdict` (APPROVE | REQUEST_CHANGES), `summary` (the review body), `findings` (one line each), `land` and `why`;");
		expect(brief).not.toMatch(/Brian/);
		expect(brief).toContain("Do not call actions.fixers.progress; a self-review keeps no comment. File the outcome with actions.fixers.report.");
	});

	test("a later round names what the last round asked for, so its new reviewer checks each finding at the new head", () => {
		const earlier: Review = { kind: "reviewed", head: "a".repeat(40), summary: "two findings", verdict: "REQUEST_CHANGES", findings: ["the parser needs its guard", "the retry has no ceiling"], land: false, heldFor: [], why: "not yet" };
		const brief = selfReviewBrief(pull({ number: 7, author: ME, isDraft: true, head: "b".repeat(40) }), DEV, earlier);
		expect(brief).toContain("Review PR #7 (brian/the-7 → main) at head bbbbbbb");
		expect(brief).toContain("The last self-review, at head aaaaaaa, asked for these changes; check each one at this head:\n- the parser needs its guard\n- the retry has no ceiling");
	});

	test("the person's own words are not the station's brief", () => {
		expect(selfReviewBrief(pull({ number: 7, author: ME }, "the deadline field is the risky part"), DEV, null)).not.toContain("the deadline field is the risky part");
	});
});

test("self-review commits its work, then a Pi sub-Worker on the PRs ladder simplifies and runs the leanness review, and the author hears what was kept", () => {
  const pr = pull({ number: 7, author: ME });
  const brief = selfReviewBrief(pr, DEV, null);
  expect(brief).not.toContain("claudeCode");
  expect(brief.indexOf("commit it on this PR's branch")).toBeLessThan(brief.indexOf("actions.fixers.delegate"));
  expect(brief).toContain("`actions.fixers.diff({ pr: <PR number>, nameOnly: true })`");
  expect(brief).not.toContain("gh pr diff");
  expect(brief).toContain("git diff --name-only origin/<PR head branch> HEAD");
  expect(brief).toContain('`program: "pi"`');
  expect(brief).not.toContain("claude-code");
  expect(brief).toContain("the Claude Opus model `actions.fixers.models` lists for `{program: \"pi\"}`");
  expect(brief).toContain("`git fetch <your checkout path> <your head SHA>`");
  expect(brief).toContain("`simplify` skill");
  expect(brief).toContain("leanness-review");
  expect(brief).toContain("`git fetch <its checkout path> <its commit SHA>`");
  expect(brief).toContain("push the branch without force");
  expect(brief).toContain("each leanness candidate you took or left with its reason");
  const notice = reviewForAuthor(pr, { kind: "reviewed", head: "a".repeat(40), summary: "The PR is sound.", simplification: "Kept the smaller parser; discarded the test churn.", verdict: "APPROVE", findings: [], land: true, heldFor: [], why: "ready" });
  expect(notice).toContain("Simplification: Kept the smaller parser; discarded the test churn.");
});

const PRE_SECOND_PASS_KINDS: readonly Kind[] = ["pushed", "ready"];

describe("the brief spells the report action's exact shape", () => {
	const fix = fixBrief(pull({ number: 3260, author: ME }), DEV);
	const review = reviewBrief(pull({ number: 7, requestedReviewers: [ME] }), DEV);
	const verdict = verdictBrief(pull({ number: 3813, author: ME }), { id: "drop-1", reason: "failed_checks", at: "2026-09-11T11:00:00Z" });
	const followups = followupsBrief(pull({ number: 3814, author: ME }), [{ id: "PRR_1", by: "reviewer-alpha", body: "LGTM", head: null }]);
	const secondPass = secondPassBrief(pull({ number: 3260, author: ME }), { handoff: { kind: "committed", head: "a".repeat(40), summary: "guarded the empty split" }, said: null });

	test("the follow-ups worker reads the approvals through the PRs station, not raw gh", () => {
		expect(followups).toContain('`actions.fixers.view({ pr: 3814, include: ["reviews", "threads"] })`');
		expect(followups).not.toContain("gh api graphql");
	});

	test("every kind the action accepts is spelled by the fix, review, verdict or follow-ups brief, on a line naming every field the decoder refuses it without", () => {
		const kinds = (reportInput.kind.enum as readonly Kind[]).filter((kind) => !PRE_SECOND_PASS_KINDS.includes(kind));
		for (const kind of kinds) {
			const line = [fix, secondPass, review, verdict, followups].map((brief) => lineFor(brief, kind)).find((found) => found.length > 0) ?? `kind \`${kind}\` is spelled by no brief`;
			expect(line).toStartWith(`- kind \`${kind}\``);
			for (const field of requiredOf(kind)) expect(line).toContain(`\`${field}\``);
		}
		expect(requiredOf("reviewed")).toEqual(["head", "verdict", "land", "why"]);
		expect(requiredOf("ready")).toEqual(["head", "why", "heldFor"]);
		expect(requiredOf("followups")).toEqual(["followups"]);
	});

	test("a held review's `heldFor` and a question's `options` are spelled where the kind is, with every criterion's name", () => {
		expect(() => reportOf({ kind: "reviewed", ...FILLED, land: false, heldFor: undefined } as Parameters<typeof reportOf>[0], "review")).toThrow("needs `heldFor`");
		expect(review).toContain("`heldFor` names which reasons to hold apply, one or more of: `reaches-someone`, `bigger-than-ask`, `disagree`, `evidence-thin`, `ci-pending`, `first-time`, `question-open`");
		for (const brief of [fix, review]) {
			expect(brief).toContain("at most 3, each a `label` of at most 40 characters, a `consequence` of at most 140 characters and its `press`");
			expect(brief).toContain("- The `question` is the decision in one glance: what you want decided and why it matters, in at most 140 characters — the one line the person reads to decide whether to open your board. The depth is not the line's job: what the PR does, what is at stake and what each answer leads to is the `held-ask` section you drew, and the ideas are the `options` — a `question` that spends its line on the background is refused, and so is one the person answers in words unless that section is already drawn: the wall belongs on the board.");
		}
		expect(lineFor(review, "reviewed")).toContain("with `land: false`, `heldFor` too");
	});

	test("the brief teaches the same bounds the report refuses past, so a worker hears the rule it was given", () => {
		for (const brief of [fix, review]) {
			expect(brief).toContain(`the decision in one glance: what you want decided and why it matters, in at most ${QUESTION_CHARS} characters`);
			expect(brief).toContain(`a \`label\` of at most ${LABEL_CHARS} characters`);
			expect(brief).toContain(`a \`consequence\` of at most ${CONSEQUENCE_CHARS} characters`);
		}
		const wall = "q".repeat(QUESTION_CHARS + 1);
		expect(() => reportOf({ kind: "question", question: wall }, "fix")).toThrow("one glance at the decision");
		expect(() => reportOf({ kind: "question", question: wall }, "fix")).toThrow(`the depth belongs in the board's \`${HELD_SECTION.ask}\` section`);
		expect(() => reportOf({ kind: "question", question: "?", options: [{ label: "l".repeat(LABEL_CHARS + 1), consequence: "", press: "say" as const }] }, "fix")).toThrow(`a label is at most ${LABEL_CHARS} characters`);
		expect(() => reportOf({ kind: "question", question: "?", options: [{ label: "?", consequence: "c".repeat(CONSEQUENCE_CHARS + 1), press: "say" as const }] }, "fix")).toThrow(`a consequence is at most ${CONSEQUENCE_CHARS} characters`);
	});

	test("each worker is told which presses its options may arm, so a pick runs without waking it", () => {
		expect(fix).not.toContain("`push` pushes");
		expect(fix).not.toContain("`approve` and `request-changes`");
		expect(review).toContain("`approve` and `request-changes` post your review at `head`");
		expect(review).not.toContain("`push` pushes");
		for (const brief of [fix, review]) expect(brief).toContain("`mark-ready` and `convert-to-draft` change the PR");
		expect(fix).toContain("`guided` hands a pick that needs work to a fresh session on a cheaper model");
		expect(review).not.toContain("`guided`");
	});

	test("the brief says a report missing a field is refused and told on the row, and spells no stale name — `needsBrian`, `threadsAnswered` — in either brief", () => {
		for (const brief of [fix, review]) {
			expect(brief).toContain("a report missing one is refused, the row tells the person so");
			expect(brief).not.toMatch(/needsBrian|threadsAnswered/);
		}
	});
});

describe("a hold or a question is drawn before it is filed", () => {
	const draft: Review = { kind: "reviewed", head: "a".repeat(40), summary: "", verdict: "APPROVE", findings: [], land: false, heldFor: ["ci-pending"], why: "CI running" };

	test("every lane that can hold or ask tells its worker to draw why on its own conversation's board `pr` — and a self-review, which never holds, does not", () => {
		const briefs = [
			fixBrief(pull({ number: 3260, author: ME }), DEV),
			fixBrief(pull({ number: 3260, author: ME, isAdr: true }), DEV),
			reviewBrief(pull({ number: 7, requestedReviewers: [ME] }), DEV),
			rereviewBrief(pull({ number: 7, requestedReviewers: [ME], head: "b".repeat(40) }), draft, false),
		];
		for (const brief of briefs) expect(brief).toContain(HELD_EXPLANATION);
		expect(selfReviewBrief(pull({ number: 7, author: ME }), DEV, null)).not.toContain(HELD_EXPLANATION);
		const stackRebase = { ...pull({ number: 3260, author: ME }), gh: { ...pull({ number: 3260, author: ME }).gh, promoteFrom: 3259 } };
		expect(fixBrief(stackRebase, DEV)).toContain(HELD_EXPLANATION);
	});

	test("the drawing is four sections, each one stored group under its named id with its caption, in native shapes, stamped with the head it explains, beside the live checks widget it leaves alone", () => {
		expect(HELD_EXPLANATION).toContain("When you hold or ask a question, draw it on your own conversation's board `pr`");
		expect(HELD_EXPLANATION).toContain("for a question, `held-ask` What you are asking — the choices side by side, what each leads to, and the background a person needs to pick: a question's depth is this section, and the `question` line only points at it");
		expect(HELD_EXPLANATION.match(/^\d\. /gm)).toEqual(["1. ", "2. ", "3. ", "4. "]);
		const sections = [["held-where", "Where it sits"], ["held-changed", "What changed"], ["held-comparison", "The comparison"], ["held-why", "Why it did not land"]];
		for (const [id, section] of sections) expect(HELD_EXPLANATION).toContain(`\`${id}\` ${section}`);
		expect(HELD_EXPLANATION).toContain("every shape of a section carries that id as its `group`, and its caption — a short text shape at its top-left — has that id as its own");
		expect(HELD_EXPLANATION).toContain('a `set {id, fields: {group: "<id>"}}` for each id a board action returned');
		expect(HELD_EXPLANATION).toContain("No box around a section.");
		expect(HELD_EXPLANATION).toContain("`at <short head>`");
		expect(HELD_EXPLANATION).toContain("`boardFlowchart`");
		expect(HELD_EXPLANATION).toContain("`boardMermaid`");
		expect(HELD_EXPLANATION).toContain("No HTML shape, no notes beside other shapes.");
		expect(HELD_EXPLANATION).toContain("The whole board is yours. The station shows the PR's live state — its checks, gates, merge and merge queue — above the board, so do not draw CI or merge state.");
		expect(HELD_EXPLANATION).not.toContain("pr-checks");
	});

	test("the action's own description sends the ask to the board too, so a worker reading the schema hears the same rule", () => {
		expect(reportInput.question.description).toContain(`the decision in one glance, at most ${QUESTION_CHARS} characters`);
		expect(reportInput.question.description).toContain(`\`${HELD_SECTION.ask}\` section you drew on your board`);
		expect(reportInput.kind.description).toContain("the line is one glance at the decision");
		expect(reportInput.question.description).toContain("a question with no `options` is refused unless that section is already drawn");
	});

	test("a cases × options or findings × rounds comparison is a boardTable, and the station's brief — not core — says what each colour means", () => {
		expect(HELD_EXPLANATION).toContain("Cases against options, or findings against review rounds, is a `boardTable`");
		expect(HELD_EXPLANATION).toContain("`green` fixed or passed, `amber` open or held, `brick` broken or failed, `muted` won't fix or outside this PR, `accent` changed in this PR");
	});
});

describe("a closer review", () => {
	const draft: Review = { kind: "reviewed", head: "a".repeat(40), summary: "", verdict: "APPROVE", findings: [], land: false, heldFor: ["reaches-someone"], why: "why" };

	test("asks for the change in plain words, the user's intent, the ticket's clarity, and a stricter security bar, first review and re-review alike", () => {
		const pr = pull({ number: 7, requestedReviewers: [ME], head: "b".repeat(40) });
		for (const brief of [reviewBrief(pr, DEV, true), rereviewBrief(pr, draft, true)]) {
			expect(brief).toContain("Walk a person through the issue and the fix on your board `pr` before you file, whether it lands or holds.");
			expect(brief).toContain("`walk-flow` The flow — how the issue happens and how the fix changes the path through the system");
			expect(brief).toContain("`walk-value` The value — what changes for someone using the product");
			expect(brief).toContain("`walk-code` The implementation — the files or modules that changed and how they connect");
			expect(brief).toContain("Diagrams and short labels, not prose: at most a line or two of text per node or step, and no paragraphs anywhere on the board.");
			expect(brief).toContain("Open `summary` with a section headed `What this change does`: one or two plain sentences");
			expect(brief).toContain("Judge the intent as a user of the product");
			expect(brief).toContain("Read the linked Linear ticket before the diff. Say in `summary` whether its ask was clear before the work began and whether the PR matches it");
			expect(brief).toContain("Above all, security, at a stricter bar than usual. Brief the security sub-Worker");
			expect(brief).toContain("auth, RLS and access boundary, secret, injection path, data exposure and untrusted input");
		}
	});

	test("an ordinary review asks none of it", () => {
		const pr = pull({ number: 7, requestedReviewers: [ME], head: "b".repeat(40) });
		for (const brief of [reviewBrief(pr, DEV), rereviewBrief(pr, draft, false)]) {
			expect(brief).not.toContain(CLOSER_REVIEW);
			expect(brief).not.toContain("What this change does");
			expect(brief).not.toContain("walk-flow");
			expect(brief).not.toContain("stricter bar");
		}
	});

	test("tells the reviewer that what it files never names the author or the closer review", () => {
		expect(CLOSER_REVIEW).toContain("Nothing you file says this review is closer or names its author");
	});
});

describe("no brief names a person", () => {
	test("a fixer and a reviewer read 'a person' or the settings' login, never a name written into the brief", () => {
		const pr = pull({ number: 7, requestedReviewers: [ME] }, "yes, on");
		for (const brief of [fixBrief(pr, DEV), reviewBrief(pr, DEV), selfReviewBrief(pr, DEV, null), rereviewBrief(pr, { kind: "reviewed", head: "a".repeat(40), summary: "", verdict: "REQUEST_CHANGES", findings: [], land: false, heldFor: ["first-time"], why: "why" }, false)]) expect(brief).not.toMatch(/Brian/);
	});
});

test("every PRs worker that touches GitHub, and the lead, is told in one sentence to request reviewers with requestReview, and none is told never to", () => {
	const pr = pull({ number: 7, author: ME, ci: "failing" });
	const review: Review = { kind: "reviewed", head: pr.gh.head, verdict: "REQUEST_CHANGES", summary: "s", findings: ["f"], land: false, heldFor: [], why: "w" };
	for (const brief of [fixBrief(pr, ME), guidedBrief(pr, "q", { label: "Do it", consequence: "c", press: "guided", guidance: "steps" }, "steps"), reviseBrief(pr, review)]) {
		expect(brief).toContain(REQUEST_REVIEWERS_LINE);
		expect(brief).not.toContain("Never request reviewers");
	}
	expect(leadSkill("fixers").rules).toContain(REQUEST_REVIEWERS_LINE);
	expect(JSON.stringify(leadSkill("fixers"))).not.toMatch(/never request(?:s)? reviewers/i);
});

describe("a self-review round pressed with writes: false", () => {
  const noWrites = (): PullRequest => ({ ...pull({ number: 7, author: ME }), memory: { ...EMPTY_MEMORY, writes: false } });

  test("has no commit or push step, runs simplify report-only and says the round makes no commits or pushes", () => {
    const brief = selfReviewBrief(noWrites(), DEV, null);
    expect(brief).toContain("This round makes no commits and no pushes");
    expect(brief).not.toContain("push the branch");
    expect(brief).not.toContain("commit it on this PR's branch");
    expect(brief).not.toContain("Test what you keep, commit it");
    expect(brief).not.toContain("run it in write mode");
    expect(brief).toContain("run it in report-only mode");
    expect(brief).toContain("commit nothing");
    expect(brief).toContain("actions.fixers.startPreview");
    expect(brief).toContain("actions.fixers.finishPreview");
    expect(brief).not.toContain("Fixers undrafts it on its own");
  });

  test("with writes left out, the brief is the one every self-review gets", () => {
    const brief = selfReviewBrief(pull({ number: 7, author: ME }), DEV, null);
    expect(EMPTY_MEMORY.writes).toBe(true);
    expect(brief).not.toContain("This round makes no commits");
    expect(brief).toContain("Test what you keep, commit it, and push the branch without force");
    expect(brief).toContain("run it in write mode");
  });
});
