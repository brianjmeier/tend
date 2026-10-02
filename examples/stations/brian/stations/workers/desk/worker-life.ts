/**
 * The one rule for a Worker's word (h1, WK-02): the Workers row and the desk
 * header read the same session and must say the same thing — a lane whose
 * row says "settled" cannot open onto a desk that says "running". The rule
 * lives here, in `lib/`, because the desk is a lib module shared by every
 * station that pairs on Workers and the rows module is the Workers view's
 * own; both import this and neither imports the other.
 */

/** The kit's one state language (h1), spelled here so the view-model stays
 *  free of the kit at runtime (a type-only twin of `tend/kit`'s LifeState). */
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

/** The facts the rule reads — the Workers screen's session and the kit's
 *  desk session both carry them, so either is handed over as it is. */
export type LifeSession = {
	alive?: boolean;
	conversation?: { status?: string; pendingRequests?: number };
};

/** The state a session's glance says, when a Worker is running: the process
 *  alone is not a word (WK-02) — an alive session with an idle conversation
 *  is settled, one whose turn ended in an error failed, one with a running
 *  conversation working, an exited one resting, and a request outstanding
 *  needs you. */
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
