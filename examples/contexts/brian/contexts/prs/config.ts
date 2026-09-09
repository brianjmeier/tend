/**
 * The prs context's leaf constants: values the controller and the fixing
 * runtime both need. A leaf module, so neither has to import the other —
 * fixing.ts once mirrored these "because importing would close a cycle".
 */

/** The review and fix lanes' model route. */
export const KIMI_K3 = "litellm/modal/us/kimi-k3";

/** The cron's stallMinutes / ceilingMinutes, ported: a lane with no sign of
 *  life for this long is stalled; one this old is over its ceiling. Review
 *  lanes read them through PrsConfig; fix lanes read them here. */
export const FIX_STALL_MINUTES = 20;
export const FIX_CEILING_MINUTES = 120;

/** How many fix lanes may hold a live worker at once. */
export const MAX_ACTIVE_FIX_WORKERS = 30;

/** The review agent's name and config, as the ledger and the desk print
 *  them. Here, not in the ledger module, so the view-model reads them
 *  without dragging the ledger's file code into the view bundle. */
export const REVIEW_AGENT = "pr-review-agent";
export const REVIEW_AGENT_CONFIG = "ai-sharing/pr-review-agent";

/** A feed older than this is a dead watchdog's picture, not a fact. */
export const STALE_FEED_MS = 10 * 60_000;
