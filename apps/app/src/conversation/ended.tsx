import { useMemo, type ReactNode } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { ArchivedLine, TendyId } from "../../../../packages/protocol/src/index"
import { endedWords, NOT_KEPT } from "../../../../packages/view/src/archive"
import type { Data } from "../../../../packages/view/src/index"
import { Press } from "../kit/primitives"
import { outcomeOf } from "../outcome"
import { NO_BACK, TranscriptView } from "../transcript/transcript"
import type { ProgramOf, NameOf } from "../transcript/rows"
import type { ViewerClock } from "../transcript/turn-time"
import { WholesContext, type Wholes } from "../transcript/wholes"
import { useArchivedLine } from "../archive/use-archived-line"
import { useEndedTranscript } from "./use-ended-transcript"

const NO_PROGRAMS_READ: ProgramOf = () => null

export type EndedTalkProps = {
  readonly client: Client
  readonly line: ArchivedLine
  readonly data: Data
  readonly now: number
  readonly viewer: ViewerClock
  readonly onRestore: () => void
}

export function EndedTalk({ client, line, data, now, viewer, onRestore }: EndedTalkProps) {
  const { transcript, history: paged, earlier, gap, pin } = useEndedTranscript(client, line.id)
  const wholes = useMemo((): Wholes => ({
    read: async (row, part, from) => {
      const outcome = outcomeOf(await client.call("tendies.whole", { tendy: line.id, row, part, from }))
      return outcome.kind === "answer" ? { kind: "read", segment: outcome.answer } : { kind: "refused", why: outcome.why }
    },
  }), [client, line.id])
  const nameOf: NameOf = (hand) => data.tendies.find((each) => each.id === hand.tendy)?.name ?? hand.tendy
  return (
    <section aria-label={`Conversation with ${line.name}, ended`} className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-conversation-surface="" data-ended="">
      <WholesContext.Provider value={wholes}>
        <TranscriptView label={`Transcript with ${line.name}`} transcript={transcript} open={[]} interrupted={false} mine={[]} nameOf={nameOf} programOf={NO_PROGRAMS_READ} now={now} viewer={viewer} paging={{ history: paged, earlier, gap, pin }} back={NO_BACK} />
      </WholesContext.Provider>
      <div className="flex-none px-5 pb-4" data-composer-column="">
        <div className="mx-auto flex w-full max-w-[800px] items-center gap-3 border-t border-line pt-3" data-ended-line="">
          <p role="status" className="m-0 min-w-0 flex-1 text-meta text-muted">
            {endedWords(line, data, now)}
          </p>
          {line.kept ? (
            <Press kind="quiet" icon="restore" onClick={onRestore}>
              Restore
            </Press>
          ) : (
            <span className="flex-none text-meta text-faint">{NOT_KEPT}</span>
          )}
        </div>
      </div>
    </section>
  )
}

export function EndedOr({ client, tendy, gone, shown }: { readonly client: Client; readonly tendy: TendyId; readonly gone: ReactNode; readonly shown: (line: ArchivedLine) => ReactNode }) {
  const found = useArchivedLine(client, tendy)
  if (found.kind === "reading") return null
  return found.line === null ? gone : shown(found.line)
}
