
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
  const { id } = await owners.sessions.userVerbs().spawnBriefedByTend(brief.stationId, {
    displayName: `Fix ${brief.title}`,
    conversation: { prompt: brief.brief, cwd: brief.directory, keepAlive: false },
  })
  return { sessionId: id }
}
