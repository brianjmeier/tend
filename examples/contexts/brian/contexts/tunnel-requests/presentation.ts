import type { ContextPresenter } from "tend/kit";

import type { TunnelRequestsDraw } from "./controller";

/** The subtitle counts what the Mac has not served yet. */
export const presentTunnelRequests: ContextPresenter<TunnelRequestsDraw | null> = ({ draw }) => {
	if (draw === null) return { subtitle: "Mailbox unread" };
	if (draw.error !== undefined) return { subtitle: "Mailbox unreadable" };
	return { subtitle: draw.pending === 0 ? "Nothing pending" : `${draw.pending} pending` };
};

export { presentTunnelRequests as present };
