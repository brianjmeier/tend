
export type RowLife =
	"working" | "stopping" | "settled" | "queued" | "needs" | "returned" | "resting" | "gone" | "broken";

export const ROW_WORD: Readonly<Record<RowLife, string>> = {
	working: "working",
	stopping: "stopping",
	settled: "settled",
	queued: "queued",
	needs: "needs you",
	returned: "returned",
	resting: "resting",
	gone: "gone",
	broken: "failed",
};

export type LifeSession = {
	alive?: boolean;
	conversation?: { status?: string; pendingRequests?: number };
};

export const sessionLife = (session: LifeSession | undefined): RowLife => {
	if (session === undefined) return "working";
	if (session.alive === false) return "resting";
	const conversation = session.conversation;
	if (conversation === undefined) return "settled";
	if (conversation.status === "stopping") return "stopping";
	if ((conversation.pendingRequests ?? 0) > 0 || conversation.status === "waiting") return "needs";
	if (conversation.status === "running" || conversation.status === "compacting") return "working";
	if (conversation.status === "exited") return "resting";
	if (conversation.status === "failed") return "broken";
	return "settled";
};
