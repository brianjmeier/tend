import type { StationProps } from "tend"

/** What a start refused for the agent configuration waits on: the serving
 *  ladder and the daemon's accounts revision, or null on a daemon that does
 *  not say its accounts revision. */
export const agentConfigurationOf = (ctx: Pick<StationProps, "fallback">): string | null =>
  "accountsRevision" in ctx && typeof ctx.accountsRevision === "number" ? JSON.stringify([ctx.fallback, ctx.accountsRevision]) : null
