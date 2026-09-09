/** A fresh GitHub state must permit work even when the board still has an open row. */
export const closedPrReason = (pr: number, state: "OPEN" | "MERGED" | "CLOSED"): string | null =>
	state === "OPEN" ? null : `Pull request #${pr} is already ${state.toLowerCase()}; no new worker was started.`;
