/** Model work, unlike control-plane acknowledgement, needs one shared bound
 * at the host and every machine channel that carries it. */
export const CONVERSATION_COMPACTION_TIMEOUT_MS = 10 * 60_000

/** How long a pi child may take to answer the spawn probe — a Nix shell
 * may evaluate first. The hosting daemon bounds the probe here, and a
 * machine channel forwarding a spawn or revive waits at least this long. */
export const CONVERSATION_PROBE_TIMEOUT_MS = 120_000
