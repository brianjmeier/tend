import type { SessionPeerRef } from "tend";

import { PR_REF_KIND, TICKET_REF_KIND } from "../projects";

export const FIXERS_LEAD = { ref: "fixers-lead", name: "Fixers lead" } as const;

export type LeaseCandidate = { id: string; name: string; title: string | null; refs: readonly SessionPeerRef[]; supervisor: string | null };
export type LeaseTarget = { id: string; name: string; why: string };

type Leased = { number: number; ticket: string | null; holder: string | null; asks: readonly { id: string; why: string }[] };

const wears = (candidate: LeaseCandidate, kind: string, id: string) => candidate.refs.some((ref) => ref.kind === kind && ref.id === id);
const worksOn = (pr: Leased) => (candidate: LeaseCandidate) =>
	wears(candidate, PR_REF_KIND, `#${pr.number}`) || (pr.ticket !== null && wears(candidate, TICKET_REF_KIND, pr.ticket));

export const leaseTargetsOf = (candidates: readonly LeaseCandidate[], pr: Leased): LeaseTarget[] => {
	const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
	const target = (candidate: LeaseCandidate | undefined, why: string): LeaseTarget[] => (candidate === undefined ? [] : [{ id: candidate.id, name: candidate.name, why }]);
	const lead = candidates.filter((candidate) => candidate.refs.some((ref) => ref.kind === FIXERS_LEAD.ref));
	const workers = candidates.filter((candidate) => !lead.includes(candidate) && worksOn(pr)(candidate));
	const ordered = [
		...pr.asks.flatMap((ask) => target(byId.get(ask.id), `asks: ${ask.why}`)),
		...workers.flatMap((worker) => target(worker, `works on #${pr.number}`)),
		...workers.flatMap((worker) => (worker.supervisor === null ? [] : target(byId.get(worker.supervisor), "supervises it"))),
		...lead.flatMap((each) => target(each, FIXERS_LEAD.name)),
	];
	return ordered.filter((each, index) => each.id !== pr.holder && ordered.findIndex((other) => other.id === each.id) === index);
};
