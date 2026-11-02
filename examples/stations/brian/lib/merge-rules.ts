import { isRecord } from "./decode";

export type MergeRule = ({ kind: "after"; pr: number } | { kind: "preview" } | { kind: "testRecord" } | { kind: "approvals"; count: number } | { kind: "note"; text: string }) & { setBy: string };
export type ProofKind = "preview" | "testRecord";
export type Proof = { kind: ProofKind; head: string; link: string; by: string; at: string };
export type StatusState = "pending" | "success";
export type ChainMark = "runs" | "armed" | "held";
export type RuleBook = {
	rules: MergeRule[];
	proofs: Proof[];
	unmet: string[];
	judgedAt: string | null;
	drafted: boolean;
	requeue: boolean;
	notice: string | null;
	status: { head: string; state: StatusState; description: string } | null;
	chain: ChainMark;
};
export const NO_RULES: RuleBook = { rules: [], proofs: [], unmet: [], judgedAt: null, drafted: false, requeue: false, notice: null, status: null, chain: "runs" };

export type Predecessor = { state: "open" } | { state: "merged"; head: string } | { state: "closed" } | { state: "unknown" };
export type RuleFacts = { head: string; approvedBy: readonly string[]; isApproved: boolean; predecessorOf: (pr: number) => Predecessor };
export type Judged = { rule: MergeRule; met: boolean; what: string; by: string };

export const RULE_KINDS = "after: #<pr>, preview, testRecord, approvals: <n>, note: <text>";
export const MERGE_RULES_CHECK = "tend/merge-rules";
export const BANNER_START = "<!-- tend:merge-rules -->";
export const BANNER_END = "<!-- /tend:merge-rules -->";
const STATUS_LENGTH = 140;
const NOTE_LENGTH = 200;
export const isPlainLine = (text: string): boolean => !/[\r\n<>]/.test(text);

const short = (head: string) => head.slice(0, 7);
const isAtHead = (rule: MergeRule) => rule.kind === "preview" || rule.kind === "testRecord" || rule.kind === "approvals";

export const parseRule = (text: string, setBy: string): MergeRule => {
	const [kind = "", ...rest] = text.split(":");
	const value = rest.join(":").trim();
	const name = kind.trim();
	if (name === "after") {
		const pr = Number(value.replace(/^#/, ""));
		if (!Number.isSafeInteger(pr) || pr <= 0) throw new Error(`${JSON.stringify(text)} names no pull request: write after: #<pr>, like after: #4107.`);
		return { kind: "after", pr, setBy };
	}
	if (name === "preview" || name === "testRecord") return { kind: name, setBy };
	if (name === "approvals") {
		const count = Number(value.replace(/\s*at head$/, ""));
		if (!Number.isSafeInteger(count) || count <= 0) throw new Error(`${JSON.stringify(text)} counts no approvals: write approvals: <n>, like approvals: 2.`);
		return { kind: "approvals", count, setBy };
	}
	if (name === "note" && value !== "") {
		if (!isPlainLine(value) || value.length > NOTE_LENGTH) throw new Error(`A note is one line of at most ${NOTE_LENGTH} characters, without <, > or a line break.`);
		return { kind: "note", text: value, setBy };
	}
	throw new Error(`${JSON.stringify(text)} is not a merge rule: write one of ${RULE_KINDS}.`);
};

const keyOf = (rule: MergeRule): string => {
	if (rule.kind === "after") return `after:${rule.pr}`;
	if (rule.kind === "approvals") return `approvals:${rule.count}`;
	if (rule.kind === "note") return `note:${rule.text}`;
	return rule.kind;
};

const whatOf = (rule: MergeRule): string => {
	if (rule.kind === "after") return `Merges after #${rule.pr}`;
	if (rule.kind === "preview") return "A preview round passed at this head";
	if (rule.kind === "testRecord") return "A test record posted at this head";
	if (rule.kind === "approvals") return `${rule.count} approvals at this head`;
	return `Brian clears: ${rule.text}`;
};
const unmetWordsOf = (rule: MergeRule): string => {
	const what = whatOf(rule);
	return rule.kind === "note" ? what : `${what[0]!.toLowerCase()}${what.slice(1)}`;
};

export const withRules = (book: RuleBook, next: readonly MergeRule[], by: string): { book: RuleBook; removed: MergeRule[] } => {
	const kept = new Map(book.rules.map((rule) => [keyOf(rule), rule]));
	const wanted = new Set(next.map(keyOf));
	const removed = book.rules.filter((rule) => !wanted.has(keyOf(rule)));
	for (const rule of removed) {
		if (by === "brian") continue;
		if (rule.kind === "note") throw new Error(`Only Brian clears a note: ${rule.text}.`);
		if (rule.setBy !== by) throw new Error(`Only Brian or whoever set it removes ${unmetWordsOf(rule)}; ${rule.setBy} set it. Keep it in rules, or ask Brian.`);
	}
	const rules = [...new Map(next.map((rule) => [keyOf(rule), kept.get(keyOf(rule)) ?? rule])).values()];
	return { book: { ...book, rules, unmet: [...new Set([...book.unmet, ...rules.filter((rule) => !kept.has(keyOf(rule))).map(unmetWordsOf)])], judgedAt: rules.length === book.rules.length && removed.length === 0 ? book.judgedAt : null }, removed };
};

export const withProof = (book: RuleBook, proof: Proof): RuleBook => {
	if (!book.rules.some((rule) => rule.kind === proof.kind)) throw new Error(`There is no ${proof.kind} rule to meet; set it with actions.prs.mergeRules first.`);
	return { ...book, proofs: [...book.proofs.filter((held) => held.kind !== proof.kind), proof], judgedAt: null };
};

const judgedRule = (book: RuleBook, facts: RuleFacts) => (rule: MergeRule): Judged => {
	const what = whatOf(rule);
	if (rule.kind === "after") {
		const before = facts.predecessorOf(rule.pr);
		if (before.state === "merged") return { rule, met: true, what, by: `#${rule.pr} merged at ${short(before.head)}` };
		const by = before.state === "open" ? `#${rule.pr} is open` : before.state === "closed" ? `#${rule.pr} closed without merging` : `#${rule.pr} is not read yet`;
		return { rule, met: false, what, by };
	}
	if (rule.kind === "approvals") {
		const met = facts.approvedBy.length >= rule.count;
		const who = facts.approvedBy.join(", ");
		if (met) return { rule, met, what, by: who };
		return { rule, met, what, by: facts.approvedBy.length === 0 ? `none yet at ${short(facts.head)}` : `${facts.approvedBy.length} of ${rule.count}: ${who}` };
	}
	if (rule.kind === "note") return { rule, met: false, what, by: "not cleared" };
	const proof = book.proofs.find((held) => held.kind === rule.kind);
	if (proof?.head === facts.head) return { rule, met: true, what, by: `[${short(proof.head)}](${proof.link})` };
	const verb = rule.kind === "preview" ? "passed" : "posted";
	return { rule, met: false, what, by: proof === undefined ? `none at ${short(facts.head)}` : `last ${verb} at ${short(proof.head)}; the head is ${short(facts.head)}` };
};
export const judgedOf = (book: RuleBook, facts: RuleFacts): Judged[] => book.rules.map(judgedRule(book, facts));
export const unmetOf = (judged: readonly Judged[]): string[] => judged.filter((each) => !each.met).map((each) => unmetWordsOf(each.rule));

export type RulesPr = { isDraft: boolean; isAutoMergeOn: boolean; isApproved: boolean };
export type RuleWrite = "draft" | "ready" | "auto-merge off" | "auto-merge on";
export const lifecycleOf = (book: RuleBook, judged: readonly Judged[], pr: RulesPr, head: string): { writes: RuleWrite[]; book: RuleBook } => {
	const unmet = unmetOf(judged);
	const approvals = judged.find((each) => each.rule.kind === "approvals");
	const isApproved = approvals === undefined ? pr.isApproved : approvals.met;
	const writes: RuleWrite[] = [];
	let next: RuleBook = { ...book, unmet, judgedAt: head };
	if (unmet.length > 0) {
		if (pr.isAutoMergeOn) {
			writes.push("auto-merge off");
			next = { ...next, requeue: true, notice: `Auto-merge turned off at ${short(head)}: ${unmet.join("; ")} ${unmet.length === 1 ? "is" : "are"} unmet.` };
		}
		if (isApproved && !pr.isDraft) {
			writes.push("draft");
			next = { ...next, drafted: true };
		}
		if (!isApproved && pr.isDraft && book.drafted) {
			writes.push("ready");
			next = { ...next, drafted: false };
		}
		return { writes, book: next };
	}
	if (pr.isDraft && book.drafted) writes.push("ready");
	if (book.requeue && !pr.isAutoMergeOn) writes.push("auto-merge on");
	return { writes, book: { ...next, drafted: false, requeue: false, notice: book.requeue ? null : book.notice } };
};

export const bannerOf = (judged: readonly Judged[], notice: string | null): string | null => {
	if (judged.length === 0) return null;
	const lines = judged.map((each) => `- [${each.met ? "x" : " "}] ${each.what}: ${each.by}`);
	return [BANNER_START, "**Before this merges** · kept by Tend", ...lines, ...(notice === null ? [] : [`> ${notice}`]), BANNER_END].join("\n");
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const BLOCK = new RegExp(`${escaped(BANNER_START)}[\\s\\S]*?${escaped(BANNER_END)}(\\n\\n|\\n)?`);
export const withBanner = (body: string, banner: string | null): string => {
	if (BLOCK.test(body)) return body.replace(BLOCK, banner === null ? "" : `${banner}\n\n`);
	if (banner === null) return body;
	return body === "" ? banner : `${banner}\n\n${body}`;
};

export const statusOf = (judged: readonly Judged[]): { state: StatusState; description: string } => {
	const unmet = unmetOf(judged);
	if (unmet.length === 0) return { state: "success", description: "Every merge rule holds" };
	const description = `Unmet: ${unmet.join("; ")}`;
	return { state: "pending", description: description.length > STATUS_LENGTH ? `${description.slice(0, STATUS_LENGTH - 1)}…` : description };
};

export const rulesRefusalOf = (pr: number, book: RuleBook, head: string): string | null => {
	const stale = book.judgedAt === head ? [] : book.rules.filter(isAtHead).map(unmetWordsOf);
	const unmet = [...new Set([...book.unmet, ...stale])];
	if (unmet.length === 0) return null;
	return `#${pr} has unmet merge rules, so it does not merge and auto-merge stays off: ${unmet.join("; ")}. They head its description; Pull Requests marks it ready once every rule holds.`;
};
export const isHeldDraft = (book: RuleBook): boolean => book.drafted && book.unmet.length > 0;
export const hasRules = (book: RuleBook): boolean => book.rules.length > 0 || book.status !== null || book.drafted || book.requeue;
export const readRules = (book: RuleBook) => ({ rules: book.rules.map((rule) => ({ rule: unmetWordsOf(rule), setBy: rule.setBy })), unmet: book.unmet, proofs: book.proofs, notice: book.notice });

export const CHAIN_ARMED = "armed by Brian's chain rule";
export const chainOf = (leases: readonly { pr: number; rules: RuleBook }[]): ReadonlySet<number> => {
	const chain = new Set<number>();
	for (const lease of leases) for (const rule of lease.rules.rules) if (rule.kind === "after" && rule.setBy === "brian") chain.add(lease.pr).add(rule.pr);
	return chain;
};
export type ChainPr = { isDraft: boolean; isAutoMergeOn: boolean; isLandable: boolean };
export const isChainArmable = (book: RuleBook, pr: ChainPr): boolean => book.chain !== "held" && book.unmet.length === 0 && !pr.isDraft && !pr.isAutoMergeOn && pr.isLandable;

const isWord = (value: unknown): value is string => typeof value === "string" && value !== "";
const isRule = (value: unknown): value is MergeRule => {
	if (!isRecord(value) || !isWord(value.setBy)) return false;
	if (value.kind === "after") return Number.isSafeInteger(value.pr);
	if (value.kind === "approvals") return Number.isSafeInteger(value.count);
	if (value.kind === "note") return isWord(value.text);
	return value.kind === "preview" || value.kind === "testRecord";
};
const isProof = (value: unknown): value is Proof => isRecord(value) && (value.kind === "preview" || value.kind === "testRecord") && isWord(value.head) && isWord(value.link) && isWord(value.by) && isWord(value.at);
const isStatus = (value: unknown): value is NonNullable<RuleBook["status"]> => isRecord(value) && isWord(value.head) && (value.state === "pending" || value.state === "success") && typeof value.description === "string";
export type StoredRuleBook = Omit<RuleBook, "chain"> & { chain?: ChainMark };
export const ruleBookOf = (stored: StoredRuleBook): RuleBook => ({ ...stored, chain: stored.chain ?? "runs" });
export const isRuleBook = (value: unknown): value is StoredRuleBook =>
	isRecord(value) && Array.isArray(value.rules) && value.rules.every(isRule) && Array.isArray(value.proofs) && value.proofs.every(isProof) &&
	Array.isArray(value.unmet) && value.unmet.every((each) => typeof each === "string") && (value.judgedAt === null || isWord(value.judgedAt)) &&
	typeof value.drafted === "boolean" && typeof value.requeue === "boolean" && (value.notice === null || typeof value.notice === "string") && (value.status === null || isStatus(value.status)) &&
	(value.chain === undefined || value.chain === "runs" || value.chain === "armed" || value.chain === "held");
