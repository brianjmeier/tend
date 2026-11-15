import { isReadyToLand, type GitHubFacts } from "./facts";
import { noteMarker, postOnce, type Io } from "./lanes";
import { messageOf } from "../errors";
import { engineFor } from "../rules-engine";
import { CHAIN_ARMED, chainOf, hasRules, isChainArmable, isPlainLine, judgedOf, lifecycleOf, NO_RULES, parseRule, readRules, unmetOf, withProof, withRules, type Judged, type ChainMark, type MergeRule, type Predecessor, type ProofKind, type RuleBook, type RuleWrite } from "../merge-rules";
import { leaseOf, type Actor, type FeedEntry, type HolderLives, type Lease, type LeaseBook } from "../pr-leases";

type Unguarded = Pick<Io["github"], "setDraft" | "autoMerge">;
export type PredecessorOf = (pr: number) => Promise<Predecessor>;
export type Wrote = { isDraft: boolean; isAutoMergeOn: boolean };

const iso = (ms: number) => new Date(ms).toISOString();

const written = async (unguarded: Unguarded, pr: number, write: RuleWrite): Promise<void> => {
	if (write === "auto-merge off" || write === "auto-merge on") return unguarded.autoMerge(pr, write === "auto-merge on", null);
	if (unguarded.setDraft === undefined) throw new Error("changing draft status is unavailable");
	return unguarded.setDraft(pr, write === "draft");
};
const undone = (next: RuleBook, before: RuleBook, write: RuleWrite): RuleBook => {
	if (write === "auto-merge off") return { ...next, requeue: before.requeue, notice: before.notice };
	if (write === "auto-merge on") return { ...next, requeue: true, notice: before.notice };
	return { ...next, drafted: before.drafted };
};

const judgedAt = async (lease: Lease, gh: GitHubFacts, open: readonly GitHubFacts[], predecessorOf: PredecessorOf): Promise<Judged[]> => {
	const before = new Map<number, Predecessor>();
	for (const rule of lease.rules.rules) if (rule.kind === "after") before.set(rule.pr, open.some((pr) => pr.number === rule.pr) ? { state: "open" } : await predecessorOf(rule.pr));
	const approvedBy = gh.approvals.filter((approval) => approval.head === gh.head).map((approval) => approval.by);
	return judgedOf(lease.rules, { head: gh.head, approvedBy, isApproved: gh.isApproved, predecessorOf: (pr) => before.get(pr) ?? { state: "unknown" } });
};

export type NameOf = (sessionId: string) => string | null;
export const sessionNameOf = (lives: HolderLives): NameOf => {
	const names = new Map([...lives.alive, ...[...lives.exited, ...lives.idle, ...lives.archived, ...lives.onBranches].map((each) => each.session)].map((session) => [session.id, session.name]));
	return (sessionId) => names.get(sessionId) ?? null;
};

const STATION = "Tend's Fixers station";
const RULES_SET = "merge rules set";
const SETTERS: Readonly<Record<string, string>> = { brian: "Brian", fixers: STATION, prs: STATION };
export const setterOf = (by: string, nameOf: NameOf): string => SETTERS[by] ?? nameOf(by) ?? "a Tend session";
const listed = (words: readonly string[]): string => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

type Release<K extends MergeRule["kind"]> = (rule: Extract<MergeRule, { kind: K }>) => string;
const RELEASES: { readonly [K in MergeRule["kind"]]: Release<K> } = {
	after: (rule) => `#${rule.pr} merges`,
	preview: () => "a preview round passes at its head and is recorded",
	testRecord: () => "a test record is posted at its head and recorded",
	approvals: (rule) => `it has ${rule.count} approvals at its head`,
	note: () => "Brian clears the note",
};
const releaseOf = (rule: MergeRule): string => (RELEASES[rule.kind] as (rule: MergeRule) => string)(rule);

type Unmet = { judged: Judged; words: string; setter: string; setAt: string | null };
type Move = "draft" | "ready";
const MOVES: Readonly<Record<Move, (unmet: readonly Unmet[]) => string[]>> = {
	draft: (unmet) => [
		`${STATION} moved this PR to draft: its merge rules are not all met, and a draft is what keeps GitHub from merging it.`,
		...unmet.map((each) => `- ${each.words} (${each.judged.by}), set by ${each.setter}${each.setAt === null ? "" : ` at ${each.setAt}`}`),
		`It goes back to ready once ${listed(unmet.map((each) => releaseOf(each.judged.rule)))}.`,
	],
	ready: () => [`Every merge rule holds now, so ${STATION} moved this PR back to ready.`],
};
const isMove = (write: RuleWrite): write is Move => write in MOVES;

const noted = async (io: Io, pr: number, id: string, lines: readonly string[]): Promise<void> => {
	const marker = noteMarker("merge-rules", encodeURIComponent(id));
	try { await postOnce(io.github, pr, marker, [marker, ...lines].join("\n")); }
	catch (error) { io.warn(`#${pr}'s merge-rules note could not be posted: ${messageOf(error)}`); }
};
const setAtOf = (fed: readonly FeedEntry[], pr: number, by: string): string | null =>
	fed.filter((entry) => entry.pr === pr && entry.by === by && entry.what.startsWith(RULES_SET)).at(-1)?.at ?? null;
const movedNote = async (io: Io, lease: Lease, gh: GitHubFacts, write: Move, judged: readonly Judged[], nameOf: NameOf): Promise<void> => {
	const words = unmetOf(judged);
	const fed = write === "draft" ? await io.leases.feedOf(lease.project) : [];
	const unmet = judged.filter((each) => !each.met).map((each, index): Unmet => ({ judged: each, words: words[index]!, setter: setterOf(each.rule.setBy, nameOf), setAt: setAtOf(fed, gh.number, each.rule.setBy) }));
	await noted(io, gh.number, `${gh.number}@${gh.head}:${write}:${words.join(";")}`, MOVES[write](unmet));
};

const keptOne = async (io: Io, unguarded: Unguarded, lease: Lease, gh: GitHubFacts, open: readonly GitHubFacts[], predecessorOf: PredecessorOf, nameOf: NameOf): Promise<{ kept: RuleBook; wrote: Wrote }> => {
	const { leases } = io;
	const now = iso(io.now());
	const judged = await judgedAt(lease, gh, open, predecessorOf);
	const unmet = unmetOf(judged);
	const planned = lifecycleOf(lease.rules, judged, gh, gh.head);
	let kept = planned.book;
	let wrote: Wrote = { isDraft: gh.isDraft, isAutoMergeOn: gh.isAutoMergeOn };
	const fed: FeedEntry[] = [];
	for (const write of planned.writes) {
		if (lease.gates.length > 0 && (write === "ready" || write === "auto-merge on")) {
			kept = undone(kept, lease.rules, write);
			continue;
		}
		try { await written(unguarded, gh.number, write); }
		catch (error) {
			console.warn(`[prs] could not keep #${gh.number}'s merge rules (${write}): ${messageOf(error)}`);
			kept = undone(kept, lease.rules, write);
			continue;
		}
		wrote = write === "draft" || write === "ready" ? { isDraft: write === "draft", isAutoMergeOn: write === "draft" ? false : wrote.isAutoMergeOn } : { ...wrote, isAutoMergeOn: write === "auto-merge on" };
		fed.push({ pr: gh.number, at: now, by: leases.station, what: unmet.length === 0 ? `${write} (merge rules hold)` : `${write} (merge rules unmet: ${unmet.join("; ")})`, fromHead: gh.head, toHead: gh.head, newWork: false });
		if (isMove(write)) await movedNote(io, lease, gh, write, judged, nameOf);
	}
	await leases.feed(lease.project, fed);
	return { kept: judged.length === 0 && !kept.drafted && !kept.requeue ? { ...NO_RULES, chain: kept.chain } : kept, wrote };
};

export const withKept = (book: LeaseBook, pr: number, judged: RuleBook, kept: RuleBook): LeaseBook => ({
	version: 1,
	leases: book.leases.map((lease) => {
		if (lease.pr !== pr) return lease;
		const isSame = JSON.stringify([lease.rules.rules, lease.rules.proofs]) === JSON.stringify([judged.rules, judged.proofs]);
		const { chain } = lease.rules;
		return { ...lease, rules: isSame ? { ...kept, chain } : { ...kept, chain, rules: lease.rules.rules, proofs: lease.rules.proofs, unmet: [...new Set([...kept.unmet, ...lease.rules.unmet])], judgedAt: null } };
	}),
});

export const keepRules = async (io: Io, unguarded: Unguarded, open: readonly GitHubFacts[], predecessorOf: PredecessorOf, only: number | null, nameOf: NameOf): Promise<{ book: LeaseBook; wrote: Map<number, Wrote> }> => {
	const { leases } = io;
	const book = await leases.book();
	const wrote = new Map<number, Wrote>();
	for (const lease of book.leases) {
		if ((only !== null && lease.pr !== only) || !hasRules(lease.rules)) continue;
		const gh = open.find((pr) => pr.number === lease.pr);
		if (gh === undefined) continue;
		let judged: Awaited<ReturnType<typeof keptOne>>;
		try { judged = await keptOne(io, unguarded, lease, gh, open, predecessorOf, nameOf); }
		catch (error) {
			console.warn(`[prs] could not judge #${lease.pr}'s merge rules: ${messageOf(error)}`);
			continue;
		}
		wrote.set(lease.pr, judged.wrote);
		await leases.mutate((current) => ({ book: withKept(current, lease.pr, lease.rules, judged.kept), result: undefined }));
	}
	return { book: await leases.book(), wrote };
};
export const withWrote = (gh: GitHubFacts, wrote: ReadonlyMap<number, Wrote>): GitHubFacts => {
	const after = wrote.get(gh.number);
	return after === undefined ? gh : { ...gh, ...after };
};

const withChainMark = (book: LeaseBook, pr: number, chain: ChainMark): LeaseBook => ({ version: 1, leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, rules: { ...lease.rules, chain } } : lease)) });
export const markChain = (io: Io, pr: number, chain: ChainMark): Promise<void> =>
	io.leases.mutate((book) => ({ book: withChainMark(book, pr, chain), result: undefined }));

const isLandableInChain = (gh: GitHubFacts) => isReadyToLand(gh) && !gh.isQueued && gh.approvals.some((approval) => approval.head === gh.head);
export const armChains = async (io: Io, open: readonly GitHubFacts[], isLanded: (gh: GitHubFacts) => boolean, arm: (pr: number) => Promise<void>): Promise<{ book: LeaseBook; armed: ReadonlySet<number> }> => {
	const { leases } = io;
	const book = await leases.book();
	const chain = chainOf(book.leases);
	const armed = new Set<number>();
	for (const lease of book.leases) {
		if (!chain.has(lease.pr)) continue;
		const gh = open.find((pr) => pr.number === lease.pr);
		if (gh === undefined || gh.isMerged || lease.gates.length > 0) continue;
		if (!isChainArmable(lease.rules, { isDraft: gh.isDraft, isAutoMergeOn: gh.isAutoMergeOn, isLandable: isLandableInChain(gh) && isLanded(gh) })) continue;
		try { await arm(lease.pr); }
		catch (error) {
			console.warn(`[prs] could not arm #${lease.pr} for its chain: ${messageOf(error)}`);
			continue;
		}
		armed.add(lease.pr);
		await markChain(io, lease.pr, "armed");
		await leases.feed(lease.project, [{ pr: lease.pr, at: iso(io.now()), by: leases.station, what: `auto-merge on, ${CHAIN_ARMED}`, fromHead: gh.head, toHead: gh.head, newWork: false }]);
	}
	return { book: await leases.book(), armed };
};

const byOf = (actor: Actor, station: string): string => (actor.kind === "session" ? actor.id : actor.kind === "brian" ? "brian" : station);
const ownLease = (book: LeaseBook, pr: number): Lease => {
	const lease = leaseOf(book, pr);
	if (lease === null) throw new Error(`#${pr} has no lease: Fixers keeps merge rules only on your open pull requests.`);
	return lease;
};

type Changed = (added: readonly string[], removed: readonly string[]) => string;
const CHANGES: Readonly<Record<`${boolean}:${boolean}`, Changed | null>> = {
	"true:false": (added) => `added ${listed(added)}`,
	"false:true": (_, removed) => `cleared ${listed(removed)}`,
	"true:true": (added, removed) => `replaced ${listed(removed)} with ${listed(added)}`,
	"false:false": null,
};
const waits = engineFor<ReturnType<typeof readRules>>();
const WAITS = waits.table([
	waits.branch("No rules", [waits.check("hasNoRules", "it has rules", (rules) => rules.rules.length === 0)], () => "It has no merge rules now."),
	waits.branch("Every rule holds", [waits.check("isAllMet", "a rule is unmet", (rules) => rules.unmet.length === 0)], () => "Every merge rule holds now."),
], waits.otherwise("Waits", (rules) => `It now waits on: ${rules.unmet.join("; ")}.`));
const wordsOf = (book: RuleBook): string[] => readRules(book).rules.map((each) => each.rule);

export const mergeRuleActions = (io: Io, repository: string, station: string, keep: (pr: number) => Promise<void>, nameOf: NameOf) => {
	const { leases } = io;
	const replaced = (book: LeaseBook, pr: number, rules: RuleBook): LeaseBook => ({ version: 1, leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, rules } : lease)) });
	const read = async (pr: number) => ({ pr, ...readRules(ownLease(await leases.book(), pr).rules) });
	return {
		set: async (pr: number, actor: Actor, texts: readonly string[], forWorkers: (setBy: string) => boolean) => {
			const by = byOf(actor, station);
			const rules = texts.map((text) => parseRule(text.trim(), by));
			const lease = ownLease(await leases.book(), pr);
			const { removed: changed, before, after } = await leases.mutate((book) => {
				const held = ownLease(book, pr).rules;
				const { book: rulesBook, removed } = withRules(held, rules, { by, forWorkers });
				return { book: replaced(book, pr, rulesBook), result: { removed, before: wordsOf(held), after: wordsOf(rulesBook) } };
			});
			const at = iso(io.now());
			const onBehalf = [...new Set(changed.filter((rule) => rule.setBy !== by && by !== "brian").map((rule) => setterOf(rule.setBy, nameOf)))];
			const forWhom = onBehalf.length === 0 ? "" : ` for ${listed(onBehalf)}`;
			const what = changed.length === 0 ? `${RULES_SET}: ${texts.join("; ") || "none"}` : `${RULES_SET}: ${texts.join("; ") || "none"} (removed ${changed.length}${forWhom})`;
			await leases.feed(lease.project, [{ pr, at, by, what, fromHead: lease.head, toHead: lease.head, newWork: false }]);
			await keep(pr);
			const added = after.filter((words) => !before.includes(words));
			const removed = before.filter((words) => !after.includes(words));
			const change = CHANGES[`${added.length > 0}:${removed.length > 0}`];
			const now = await read(pr);
			if (change !== null) await noted(io, pr, `${pr}:set:${at}:${before.join(";")}>${after.join(";")}`, [`${setterOf(by, nameOf)} changed this PR's merge rules: ${change(added, removed)}${forWhom}.`, waits.show(WAITS, now).value]);
			return now;
		},
		require: async (pr: number, actor: Actor, kind: ProofKind) => {
			const by = byOf(actor, station);
			const lease = ownLease(await leases.book(), pr);
			const added = await leases.mutate((book) => {
				const held = ownLease(book, pr).rules;
				if (held.rules.some((rule) => rule.kind === kind)) return { book, result: false };
				return { book: replaced(book, pr, withRules(held, [...held.rules, { kind, setBy: by }], by).book), result: true };
			});
			if (!added) return;
			await leases.feed(lease.project, [{ pr, at: iso(io.now()), by, what: `${RULES_SET}: ${kind}`, fromHead: lease.head, toHead: lease.head, newWork: false }]);
			await keep(pr);
		},
		met: async (pr: number, actor: Actor, kind: ProofKind, link: string) => {
			const prefix = `https://github.com/${repository}/pull/${pr}`;
			if (!link.startsWith(prefix) || !isPlainLine(link) || /[\s()]/.test(link)) throw new Error(`The link must point into #${pr}, like ${prefix}#issuecomment-123: the comment that records the ${kind === "preview" ? "preview round" : "test record"}.`);
			const lease = ownLease(await leases.book(), pr);
			const by = byOf(actor, station);
			await leases.mutate((book) => ({ book: replaced(book, pr, withProof(ownLease(book, pr).rules, { kind, head: lease.head, link, by, at: iso(io.now()) })), result: undefined }));
			await leases.feed(lease.project, [{ pr, at: iso(io.now()), by, what: `merge rule ${kind} met at ${lease.head.slice(0, 7)}: ${link}`, fromHead: lease.head, toHead: lease.head, newWork: false }]);
			await keep(pr);
			return read(pr);
		},
		read,
	};
};
