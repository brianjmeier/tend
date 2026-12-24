import { useEffect, useState, type ReactNode } from "react";

import type { Client } from "../../../../packages/client/src/index";
import type {
  ArchivedLine,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { endedWords, NOT_KEPT } from "../../../../packages/view/src/archive";
import type { Acts, Data } from "../../../../packages/view/src/index";
import { Press } from "../kit/primitives";
import { readPicks } from "../outcome";
import { NO_BACK, TranscriptView } from "../transcript/transcript";
import { RESTING } from "../transcript/work-stretch";
import type { ProgramOf } from "../transcript/rows";
import type { ViewerClock } from "../transcript/turn-time";
import { WholesContext } from "../transcript/wholes";
import { entriesOf } from "../kit/route-picker";
import { useArchivedLine } from "../archive/use-archived-line";
import { nameIn, useTendyWholes } from "./transcript";
import { FinderContext, useFinder } from "../transcript/finding";
import { useBoxCommands, type Boxes } from "./use-box-commands";
import { useEndedTranscript } from "./use-ended-transcript";
import { starterOpener, useAbove } from "./above";
import { NOWHERE } from "../shell/tabs";

type Programs =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly programOf: ProgramOf };

const READING_PROGRAMS: Programs = { kind: "reading" };

const useProgramsOf = (client: Client, line: ArchivedLine): Programs => {
  const [programs, setPrograms] = useState<Programs>(READING_PROGRAMS);
  const garden = line.parent ?? line.id;
  useEffect(() => {
    let current = true;
    setPrograms(READING_PROGRAMS);
    void readPicks(client.call, {
      kind: "garden",
      garden,
      machine: line.machine,
    }).then((read) => {
      const entries = entriesOf(read);
      if (current)
        setPrograms({
          kind: "read",
          programOf: (program) =>
            entries.find((entry) => entry.name === program) ?? null,
        });
    });
    return () => {
      current = false;
    };
  }, [client, garden, line.machine]);
  return programs;
};

export type EndedTalkProps = {
  readonly client: Client;
  readonly line: ArchivedLine;
  readonly data: Data;
  readonly now: number;
  readonly viewer: ViewerClock;
  readonly onRestore: () => void;
  readonly onAct: Acts;
  readonly boxes: Boxes;
};

export function EndedTalk({
  client,
  line,
  data,
  now,
  viewer,
  onRestore,
  onAct,
  boxes,
}: EndedTalkProps) {
  const {
    transcript: kept,
    history: paged,
    earlier,
    read,
    pin,
  } = useEndedTranscript(client, line.id);
  const above = useAbove(
    client,
    line.id,
    kept.kind === "read" && !paged.earlier,
    starterOpener(data, onAct),
  );
  const programs = useProgramsOf(client, line);
  const transcript =
    programs.kind === "reading" ? { kind: "reading" as const } : kept;
  const finder = useFinder(client, line.id, kept);
  useBoxCommands(boxes, line.id, (command) => {
    if (command.kind !== "find") return false;
    finder.open(null);
    return true;
  });
  const wholes = useTendyWholes(client, line.id);
  return (
    <section
      aria-label={`Conversation with ${line.name}, ended`}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      data-conversation-surface=""
      data-ended=""
    >
      <WholesContext.Provider value={wholes}>
        <FinderContext.Provider value={finder.finding}>
          <TranscriptView
            label={`Transcript with ${line.name}`}
            transcript={transcript}
            open={[]}
            working={RESTING}
            interrupted={false}
            mine={[]}
            nameOf={nameIn(data)}
            programOf={
              programs.kind === "read" ? programs.programOf : () => null
            }
            now={now}
            viewer={viewer}
            paging={{ history: paged, earlier, read, pin }}
            above={above}
            back={NO_BACK}
            kept={NOWHERE}
          />
        </FinderContext.Provider>
      </WholesContext.Provider>
      <div className="flex-none px-5 pb-4" data-composer-column="">
        <div
          className="mx-auto flex w-full max-w-[800px] items-center gap-3 border-t border-line pt-3"
          data-ended-line=""
        >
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
  );
}

export function EndedOr({
  client,
  tendy,
  gone,
  shown,
}: {
  readonly client: Client;
  readonly tendy: TendyId;
  readonly gone: ReactNode;
  readonly shown: (line: ArchivedLine) => ReactNode;
}) {
  const found = useArchivedLine(client, tendy);
  if (found.kind === "reading") return null;
  return found.line === null ? gone : shown(found.line);
}
