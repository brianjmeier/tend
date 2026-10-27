import type { FeedEntry, Lease, LeaseBook, LeasePr, SessionHolder, Told } from "./pr-leases";
import { requestIdFrom } from "./request-id";

export type Restack = { holder: SessionHolder; pr: number; onto: LeasePr };

const depthOf = (prs: readonly LeasePr[], pr: LeasePr, seen: ReadonlySet<number> = new Set()): number => {
	const below = prs.find((open) => open.branch === pr.base);
	return below === undefined || seen.has(below.number) ? 0 : 1 + depthOf(prs, below, new Set([...seen, pr.number]));
};

export const restacksOf = (book: LeaseBook, prs: readonly LeasePr[], fed: readonly FeedEntry[]): Restack[] => {
	const holderOf = (pr: number): Lease["holder"] => book.leases.find((lease) => lease.pr === pr)?.holder ?? null;
	const moved = prs.filter((pr) => fed.some((entry) => entry.pr === pr.number && entry.fromHead !== entry.toHead));
	return moved
		.flatMap((onto) => prs.filter((above) => above.base === onto.branch).flatMap((above): Restack[] => {
			const holder = holderOf(above.number);
			return holder?.kind === "session" ? [{ holder, pr: above.number, onto }] : [];
		}))
		.sort((left, right) => depthOf(prs, left.onto) - depthOf(prs, right.onto));
};

export const restackTold = (restack: Restack): Told => ({
	to: restack.holder.id,
	requestId: requestIdFrom("lease-restack", restack.pr, restack.onto.head),
	body: `#${restack.onto.number} moved to ${restack.onto.head.slice(0, 8)}, and #${restack.pr} sits on it. You hold #${restack.pr}: rebase it onto origin/${restack.onto.branch} and push it yourself. The PRs above #${restack.pr} hear once yours moves.`,
});
