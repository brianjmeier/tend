export const SCHEDULED_SEND_ACTIONS = ["scheduleSend", "listScheduledSends", "editScheduledSend", "cancelScheduledSend", "markScheduledSent"] as const;

/** The scheduled-send verbs a session on another station calls on Workers. */
export const SCHEDULED_SEND_GRANTS: readonly string[] = SCHEDULED_SEND_ACTIONS.map((action) => `actions.workers.${action}`);

export const SEND_LATER_LINE = "To send later, use scheduleSend; never Slack's scheduler.";
