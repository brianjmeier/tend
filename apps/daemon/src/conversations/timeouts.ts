/** Model work, unlike control-plane acknowledgement, needs one shared bound
 * at the host and every machine channel that carries it. */
export const CONVERSATION_COMPACTION_TIMEOUT_MS = 10 * 60_000
