export const READS = {
  "accepted-node-launch": ["launch", "recipe"],
  "node-still-present": ["node"],
  "not-already-landed": ["node", "node.stays", "sessionId"],
  "not-retired": ["archived", "departed"],
  "session-landed": ["sessionId"],
  "workflow-still-present": ["record"],
} as const
