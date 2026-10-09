export const UPDATE_STATUS_TOOL = {
  name: "updates.status",
  description: "Read Tend's update state as the one line the Tend app shows on the board and in Settings, such as `alpha.86 ready`, `alpha.86 waits: 1 conversation` or `alpha.85 is running`: {line}.",
  input: { type: "object", additionalProperties: false, required: [], properties: {} },
} as const
