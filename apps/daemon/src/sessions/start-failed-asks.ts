import type { SessionAsk } from "../../../../packages/protocol/src/session-ask"
import type { StartFailedNotice } from "../conversations/conversation-host"
import type { SessionRecord } from "../state/state-document"
import type { SessionAsks } from "./session-asks"

export const isStartFailed = (ask: SessionAsk): boolean =>
  ask.raisedBy.kind === "tend" && ask.raisedBy.purpose.kind === "start-failed"

export const createStartFailedAsks = (options: {
  readonly asks: Pick<SessionAsks, "raise">
  readonly read: (sessionId: string) => SessionRecord
}): { raise(notice: StartFailedNotice): Promise<void> } => ({
  raise: async (notice) => {
    if (options.read(notice.sessionId).asks.some((ask) => ask.answer === null && isStartFailed(ask))) return
    await options.asks.raise(notice.sessionId, { kind: "tend", purpose: { kind: "start-failed" } }, {
      context: `This conversation failed to start twice the same way, so Tend stopped starting it on its own. ${notice.reason}`,
      questions: [{
        question: "Revive it, start it over or switch its program once the cause is fixed; until then mail to it waits.",
        options: [{ label: "Understood", consequence: "Closes this question; the conversation stays stopped." }],
        answer: { kind: "words" },
      }],
      wait: { waits: true },
      reliesOn: [],
      about: null,
    })
  },
})
