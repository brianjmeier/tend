import { UNATTRIBUTED, type FeedEntry, type Holder, type SessionHolder } from "../pr-leases";
import { PR_REF_KIND } from "../projects";
import { requestIdFrom } from "../request-id";

export type PrWorker = { session: SessionHolder; supervisor: SessionHolder | null; refs: readonly { kind: string; id: string }[]; branches: readonly string[] };
export type PushedChanges = { subjects: readonly string[]; files: number; additions: number; deletions: number };
export type PushedPr = { number: number; branch: string };
export type OwnerPush = { pr: PushedPr; entry: FeedEntry; owners: SessionHolder[]; leads: SessionHolder[] };
export type PushMail = { to: string | null; requestId: string; body: string };

const worksOn = (pr: PushedPr) => (worker: PrWorker) =>
	worker.branches.includes(pr.branch) || worker.refs.some((ref) => ref.kind === PR_REF_KIND && ref.id === `#${pr.number}`);

export const ownerPushesOf = (fed: readonly FeedEntry[], prs: readonly PushedPr[], workers: readonly PrWorker[], holderOf: (pr: number) => Holder | null): OwnerPush[] =>
	fed.filter((entry) => entry.newWork && entry.by !== UNATTRIBUTED).flatMap((entry): OwnerPush[] => {
		const pr = prs.find((each) => each.number === entry.pr);
		if (pr === undefined) return [];
		const onPr = workers.filter(worksOn(pr));
		if (onPr.some((worker) => worker.session.id === entry.by)) return [];
		const holder = holderOf(pr.number);
		const told = onPr.filter((worker) => worker.supervisor?.id !== entry.by && worker.session.id !== (holder?.kind === "session" ? holder.id : null));
		if (told.length === 0) return [];
		const owners = told.map((worker) => worker.session);
		const leads = [...new Map(told.flatMap((worker) => (worker.supervisor === null ? [] : [[worker.supervisor.id, worker.supervisor] as const]))).values()].filter((lead) => lead.id !== entry.by && !owners.some((owner) => owner.id === lead.id));
		return [{ pr, entry, owners, leads }];
	});

const short = (head: string) => head.slice(0, 7);
const clockOf = (at: string) => at.slice(11, 16);
const whyWords = (lane: string | null) => {
	if (lane === null) return "";
	if (lane === "self-review") return ", a self-review simplification";
	return `, from the Fixers ${lane} lane`;
};
const changesWords = (changes: PushedChanges | Error, from: string, to: string): string[] => {
	if (changes instanceof Error) return [`GitHub did not list its commits (${changes.message}); read them with git log ${from}..${to}.`];
	const files = changes.files === 1 ? "1 file" : `${changes.files} files`;
	return ["Its commits:", ...changes.subjects.map((subject) => `- ${subject}`), `${files} changed, +${changes.additions} -${changes.deletions}.`];
};

/** Mails with `to: null` go to the station's Lead: the owners have no supervisor of their own. */
export const pushMailsOf = (push: OwnerPush, pusher: string, lane: string | null, changes: PushedChanges | Error, reviewBot: string): PushMail[] => {
	const { pr, entry, owners, leads } = push;
	const from = short(entry.fromHead);
	const to = short(entry.toHead);
	const body = [
		`#${pr.number} moved from ${from} to ${to} at ${clockOf(entry.at)}: ${pusher} pushed it${whyWords(lane)}.`,
		...changesWords(changes, from, to),
		`The head moved: fetch origin/${pr.branch} before you push again and re-run your gate at ${to}. The push may have dismissed ${reviewBot}'s approval; if it did, ask ${reviewBot} to review again.`,
	].join("\n");
	const one = owners.length === 1;
	const leadBody = `${owners.map((owner) => owner.name).join(", ")} ${one ? "works" : "work"} on #${pr.number} and ${one ? "was" : "were"} told:\n${body}`;
	const leadsTold = leads.length === 0 ? [null] : leads.map((lead) => lead.id);
	return [
		...owners.map((owner) => ({ to: owner.id, requestId: requestIdFrom("lease-pushed", pr.number, entry.toHead, owner.id), body })),
		...leadsTold.map((lead) => ({ to: lead, requestId: requestIdFrom("lease-pushed", pr.number, entry.toHead, lead ?? "lead"), body: leadBody })),
	];
};
