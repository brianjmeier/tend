import { useEffect, useMemo, useState, type ReactNode } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { ArchivedLine, TendyId } from "../../../../packages/protocol/src/index"
import { endedWords, NOT_KEPT } from "../../../../packages/view/src/archive"
import type { Acts, Data } from "../../../../packages/view/src/index"
import { Press } from "../kit/primitives"
import { outcomeOf, picksOf } from "../outcome"
import { NO_BACK, TranscriptView } from "../transcript/transcript"
import type { ProgramOf, NameOf } from "../transcript/rows"
import type { ViewerClock } from "../transcript/turn-time"
import { WholesContext, type Wholes } from "../transcript/wholes"
import { useArchivedLine } from "../archive/use-archived-line"
import { useEndedTranscript } from "./use-ended-transcript"
import { starterOpener, useAbove } from "./above"
import { NOWHERE } from "../shell/tabs"

type Programs = { readonly kind: "reading" } | { readonly kind: "read"; readonly programOf: ProgramOf }

const READING_PROGRAMS: Programs = { kind: "reading" }

const useProgramsOf = (client: Client, line: ArchivedLine): Programs => {
  const [programs, setPrograms] = useState<Programs>(READING_PROGRAMS)
  const garden = line.parent ?? line.id
  useEffect(() => {
    let current = true
    setPrograms(READING_PROGRAMS)
    void client.call("tendies.picks", { kind: "garden", garden, machine: line.machine }).then((called) => {
      const picks = picksOf(called)
      const entries = picks.kind === "read" ? picks.pickable.entries : []
      if (current) setPrograms({ kind: "read", programOf: (program) => entries.find((entry) => entry.name === program) ?? null })
    })
    return () => {
      current = false
    }
  }, [client, garden, line.machine])
  return programs
}

export type EndedTalkProps = {
  readonly client: Client
  readonly line: ArchivedLine
  readonly data: Data
  readonly now: number
  readonly viewer: ViewerClock
  readonly onRestore: () => void
  readonly onAct: Acts
}

export function EndedTalk({ client, line, data, now, viewer, onRestore, onAct }: EndedTalkProps) {
  const { transcript: kept, history: paged, earlier, gap, pin } = useEndedTranscript(client, line.id)
  const above = useAbove(client, line.id, kept.kind === "read" && !paged.earlier, starterOpener(data, onAct))
  const programs = useProgramsOf(client, line)
  const transcript = programs.kind === "reading" ? { kind: "reading" as const } : kept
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
        <TranscriptView label={`Transcript with ${line.name}`} transcript={transcript} open={[]} interrupted={false} mine={[]} nameOf={nameOf} programOf={programs.kind === "read" ? programs.programOf : () => null} now={now} viewer={viewer} paging={{ history: paged, earlier, gap, pin }} above={above} back={NO_BACK} kept={NOWHERE} />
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
