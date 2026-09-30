/**
 * `stations.repair` (ST-19): Fix with an agent. Hosting composes the brief
 * from what the daemon already knows — no station code runs — and the
 * user's own spawn opens a conversation in the station's directory: under
 * the station's id when it runs, or under its `dir:<name>` record when it
 * never evaluated, where hosting lends the daemon's repair program.
 */

import type { SessionHost } from "../sessions/session-host"
import type { StationHost } from "./station-hosting"

export const repairStation = async (
  owners: {
    readonly hosting: Pick<StationHost, "repairBrief">
    readonly sessions: Pick<SessionHost, "userVerbs">
  },
  name: string,
): Promise<{ readonly sessionId: string }> => {
  const brief = await owners.hosting.repairBrief(name)
  const { id } = await owners.sessions.userVerbs().spawnInto(brief.stationId, {
    displayName: `Fix ${brief.title}`,
    conversation: { prompt: brief.brief, cwd: brief.directory },
  })
  return { sessionId: id }
}
