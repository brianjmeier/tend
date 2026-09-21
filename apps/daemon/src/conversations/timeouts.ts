/** Model work, unlike control-plane acknowledgement, needs one shared bound
 * at the host and every machine channel that carries it. */
export const CONVERSATION_COMPACTION_TIMEOUT_MS = 10 * 60_000

/** How long a pi child may take to answer the spawn probe. Generous,
 * because an agent program may stand slowly for honest reasons — a remote
 * agent evaluates a Nix dev shell before pi even boots. A ready agent
 * answers the probe the moment it stands, and a dead one settles the race
 * through its exit — the timeout only bounds a truly hung child. */
export const CONVERSATION_PROBE_TIMEOUT_MS = 120_000
