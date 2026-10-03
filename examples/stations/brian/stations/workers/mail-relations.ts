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
