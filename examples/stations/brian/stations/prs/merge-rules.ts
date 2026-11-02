import { isReadyToLand, type GitHubFacts } from "./facts";
import type { Io } from "./lanes";
import { messageOf } from "./lib/errors";
import { bannerOf, CHAIN_ARMED, chainOf, hasRules, isChainArmable, isPlainLine, judgedOf, lifecycleOf, NO_RULES, parseRule, readRules, statusOf, unmetOf, withBanner, withProof, withRules, type Judged, type ChainMark, type Predecessor, type ProofKind, type RuleBook, type RuleWrite } from "./lib/merge-rules";
import { leaseOf, type Actor, type FeedEntry, type Lease, type LeaseBook } from "./lib/pr-leases";

type Unguarded = Pick<Io["github"], "setDraft" | "autoMerge" | "body" | "setStatus">;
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

const keptOne = async (io: Io, unguarded: Unguarded, lease: Lease, gh: GitHubFacts, open: readonly GitHubFacts[], predecessorOf: PredecessorOf): Promise<{ kept: RuleBook; wrote: Wrote }> => {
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
	}
	await leases.feed(lease.project, fed);
	if (unguarded.body !== undefined) {
		try {
			const body = await unguarded.body.read(gh.number);
			const next = withBanner(body, bannerOf(judged, kept.notice));
			if (next !== body) await unguarded.body.set(gh.number, next);
		} catch (error) { console.warn(`[prs] could not keep #${gh.number}'s merge rules banner: ${messageOf(error)}`); }
	}
	const status = judged.length === 0 ? { state: "success" as const, description: "No merge rules" } : statusOf(judged);
	const posted = kept.status;
	if (posted?.head !== gh.head || posted.state !== status.state || posted.description !== status.description) {
		try {
			await unguarded.setStatus(gh.head, status.state, status.description);
			kept = { ...kept, status: { head: gh.head, ...status } };
		} catch (error) { console.warn(`[prs] could not post #${gh.number}'s merge rules status: ${messageOf(error)}`); }
	}
	return { kept: judged.length === 0 && kept.status?.state === "success" && !kept.drafted && !kept.requeue ? { ...NO_RULES, chain: kept.chain } : kept, wrote };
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

export const keepRules = async (io: Io, unguarded: Unguarded, open: readonly GitHubFacts[], predecessorOf: PredecessorOf, only: number | null): Promise<{ book: LeaseBook; wrote: Map<number, Wrote> }> => {
	const { leases } = io;
	const book = await leases.book();
	const wrote = new Map<number, Wrote>();
	for (const lease of book.leases) {
		if ((only !== null && lease.pr !== only) || !hasRules(lease.rules)) continue;
		const gh = open.find((pr) => pr.number === lease.pr);
		if (gh === undefined) continue;
		let judged: Awaited<ReturnType<typeof keptOne>>;
		try { judged = await keptOne(io, unguarded, lease, gh, open, predecessorOf); }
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
	io.leases.mutate((book) => ({ book: chain === "held" && !chainOf(book.leases).has(pr) ? book : withChainMark(book, pr, chain), result: undefined }));

const isLandableInChain = (gh: GitHubFacts) => isReadyToLand(gh) && !gh.isQueued && gh.approvals.some((approval) => approval.head === gh.head);
export const armChains = async (io: Io, open: readonly GitHubFacts[], isLanded: (gh: GitHubFacts) => boolean, arm: (pr: number) => Promise<void>): Promise<{ book: LeaseBook; armed: ReadonlySet<number> }> => {
	const { leases } = io;
	const book = await leases.book();
	const chain = chainOf(book.leases);
	const armed = new Set<number>();
	for (const lease of book.leases) {
		if (!chain.has(lease.pr)) {
			if (lease.rules.chain !== "runs") await markChain(io, lease.pr, "runs");
			continue;
		}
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

const byOf = (actor: Actor): string => (actor.kind === "session" ? actor.id : actor.kind === "brian" ? "brian" : "prs");
const ownLease = (book: LeaseBook, pr: number): Lease => {
	const lease = leaseOf(book, pr);
	if (lease === null) throw new Error(`#${pr} has no lease: Pull Requests keeps merge rules only on your open pull requests.`);
	return lease;
};

export const mergeRuleActions = (io: Io, repository: string, keep: (pr: number) => Promise<void>) => {
	const { leases } = io;
	const replaced = (book: LeaseBook, pr: number, rules: RuleBook): LeaseBook => ({ version: 1, leases: book.leases.map((lease) => (lease.pr === pr ? { ...lease, rules } : lease)) });
	const read = async (pr: number) => ({ pr, ...readRules(ownLease(await leases.book(), pr).rules) });
	return {
		set: async (pr: number, actor: Actor, texts: readonly string[]) => {
			const by = byOf(actor);
			const rules = texts.map((text) => parseRule(text.trim(), by));
			const lease = ownLease(await leases.book(), pr);
			const changed = await leases.mutate((book) => {
				const { book: rulesBook, removed } = withRules(ownLease(book, pr).rules, rules, by);
				return { book: replaced(book, pr, rulesBook), result: removed };
			});
			const what = changed.length === 0 ? `merge rules set: ${texts.join("; ") || "none"}` : `merge rules set: ${texts.join("; ") || "none"} (removed ${changed.length})`;
			await leases.feed(lease.project, [{ pr, at: iso(io.now()), by, what, fromHead: lease.head, toHead: lease.head, newWork: false }]);
			await keep(pr);
			return read(pr);
		},
		met: async (pr: number, actor: Actor, kind: ProofKind, link: string) => {
			const prefix = `https://github.com/${repository}/pull/${pr}`;
			if (!link.startsWith(prefix) || !isPlainLine(link) || /[\s()]/.test(link)) throw new Error(`The link must point into #${pr}, like ${prefix}#issuecomment-123: the comment that records the ${kind === "preview" ? "preview round" : "test record"}.`);
			const lease = ownLease(await leases.book(), pr);
			const by = byOf(actor);
			await leases.mutate((book) => ({ book: replaced(book, pr, withProof(ownLease(book, pr).rules, { kind, head: lease.head, link, by, at: iso(io.now()) })), result: undefined }));
			await leases.feed(lease.project, [{ pr, at: iso(io.now()), by, what: `merge rule ${kind} met at ${lease.head.slice(0, 7)}: ${link}`, fromHead: lease.head, toHead: lease.head, newWork: false }]);
			await keep(pr);
			return read(pr);
		},
		read,
	};
};
