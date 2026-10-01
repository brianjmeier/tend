// mail-relations.ts — the tags Workers declares on mail between its sessions,
// read off the roster it last published: a background Worker's mail to its
// supervisor is a report, a supervisor's mail to its own sub-Worker a
// delegation. The daemon stamps them; nobody writes them into a body.
import type { MessageTag } from "tend";
import type { WorkerSummary } from "./lib/worker-projection";

type Related = Pick<WorkerSummary, "sessionId" | "role" | "supervisor">;

const isReport = (workers: readonly Related[], sender: string, recipient: string): boolean =>
	workers.some((worker) => worker.sessionId === sender && worker.role === "background" && worker.supervisor === recipient);

const isDelegation = (workers: readonly Related[], sender: string, recipient: string): boolean =>
	workers.some((worker) => worker.sessionId === recipient && worker.role === "background" && worker.supervisor === sender);

export const relationTagsOf = (workers: readonly Related[], sender: string, recipient: string): MessageTag[] => [
	...(isReport(workers, sender, recipient) ? ["report"] : []),
	...(isDelegation(workers, sender, recipient) ? ["delegation"] : []),
];
