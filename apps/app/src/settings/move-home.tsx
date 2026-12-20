import { useState, type ReactNode } from "react";

import type { Call, Called } from "../../../../packages/client/src/index";
import {
  isRecord,
  type Answer,
  type MoveChoice,
} from "../../../../packages/protocol/src/index";
import { Confirm } from "../kit/confirm";
import type { MenuItem } from "../kit/menu";
import { Press } from "../kit/primitives";
import type { Notice } from "../kit/refusal";
import { noticeOf, outcomeOf } from "../outcome";
import { Note } from "./note";

export type HomeIs =
  | { readonly kind: "unheard" }
  | { readonly kind: "here" }
  | { readonly kind: "elsewhere"; readonly on: string }
  | { readonly kind: "out of reach"; readonly on: string }
  | {
      readonly kind: "moving" | "took";
      readonly from: string;
      readonly to: string;
    };

type Moving =
  | { readonly kind: "resting" }
  | { readonly kind: "asking" }
  | { readonly kind: "running" }
  | { readonly kind: "stopping" }
  | { readonly kind: "unanswered" }
  | { readonly kind: "keeping"; readonly after: "unanswered" | "took" };

const RESTING: Moving = { kind: "resting" };

const doneOf = (answer: Answer, key: string): string | null => {
  if (answer.kind !== "done") return null;
  const done: unknown = answer.done;
  const value = isRecord(done) ? done[key] : null;
  return typeof value === "string" ? value : null;
};

const answerOf = (answered: Parameters<typeof noticeOf>[0]): Answer | null => {
  const outcome = outcomeOf(answered);
  return outcome.kind === "answer" ? outcome.answer : null;
};

const queuedOf = (answered: Parameters<typeof noticeOf>[0]): boolean =>
  answerOf(answered)?.kind === "queued";

const unreachableOf = (answered: Parameters<typeof noticeOf>[0]): boolean => {
  const answer = answerOf(answered);
  return (
    answer !== null &&
    answer.kind === "refused" &&
    answer.refusal.kind.kind === "unreachable"
  );
};

const toldOf = (answered: Parameters<typeof noticeOf>[0]): Notice | null => {
  const answer = answerOf(answered);
  const secrets = answer === null ? null : doneOf(answer, "secrets");
  if (secrets !== null) return { words: secrets, tone: "info" };
  const why = noticeOf(answered);
  return why === null ? null : { words: why, tone: "error" };
};

const keptUnansweredWords = (name: string): string =>
  `If ${name} took Home, its copy there is dropped when ${name} is heard again.`;

const keptTakenWords = (name: string): string =>
  `${name} drops its copy of Home as soon as it is heard.`;

const leftUnheldWords = (name: string): string =>
  `${name} no longer holds Home, so there is nothing to leave there.`;

const stopToldOf = (
  answered: Parameters<typeof noticeOf>[0],
  name: string,
  kept: string,
): Notice | null => {
  const answer = answerOf(answered);
  if (answer !== null && doneOf(answer, "stopped") !== null)
    return {
      words: "Home was not moved, and stays awake where it runs.",
      tone: "info",
    };
  if (answer !== null && doneOf(answer, "kept") !== null)
    return { words: kept, tone: "info" };
  if (answer !== null && doneOf(answer, "stays") !== null)
    return { words: leftUnheldWords(name), tone: "info" };
  if (answer !== null && doneOf(answer, "moved") !== null) return null;
  const why = noticeOf(answered);
  if (why !== null && unreachableOf(answered))
    return { words: why, tone: "info" };
  return toldOf(answered);
};

const stoppedTo = (answered: Parameters<typeof noticeOf>[0]): Moving =>
  unreachableOf(answered) ? { kind: "unanswered" } : RESTING;

export const moveLines = (name: string): readonly string[] => [
  `Home moves to ${name} with its settings, its board with everything that waits on you, and the text of its conversation. It goes on there in a new conversation on ${name}'s own programs.`,
  `Its gardens stay on the machines they run on and stay Home's gardens. Secrets stay where they were given: if Home needs any again on ${name}, the move names them.`,
  `Its program pin and the settings kept per machine, such as MCP servers, stay on the machine it leaves: on ${name}, Home uses ${name}'s own.`,
  "Home must be resting: while it is in a turn, the move is refused.",
  `While the move waits for ${name}, Stop the move asks ${name}: if it has not taken Home, Home stays where it runs; if it has, you choose where Home stays.`,
];

export const keepLines = (name: string): readonly string[] => [
  `${name} does not answer, so it cannot say whether it took Home.`,
  `If it did, that copy has taken no turn and no change, and ${name} drops it as soon as it is heard again, so nothing is lost with it.`,
  "Home goes on where it runs now, from where it was when the move began.",
];

export const keepTakenLines = (
  name: string,
  from: string,
): readonly string[] => [
  `${name} drops its copy of Home as soon as it is heard. That copy has taken no turn and no change, so nothing is lost with it.`,
  `Home takes turns again on ${from}, as it was when the move began.`,
];

const homeFactOf = (
  home: HomeIs,
  machine: string,
  nameOf: (machine: string) => string,
): string | null => {
  if (home.kind === "here") return "Home lives here";
  if (home.kind === "moving" && home.to !== machine)
    return `Home is moving to ${nameOf(home.to)}`;
  if (home.kind === "took" && home.to !== machine)
    return `${nameOf(home.to)} holds a copy of Home until you choose where it stays`;
  return null;
};

const waitingWords = (took: boolean, name: string): string =>
  took
    ? `${name} took Home before the stop reached it. Home takes no turn on either machine until you choose where it stays.`
    : `Home is moving to ${name} and waits for it to answer.`;

function Lines({ lines }: { readonly lines: readonly string[] }) {
  return lines.map((line) => (
    <p key={line} className="m-0 pb-1">
      {line}
    </p>
  ));
}

export type HomeMoves = {
  readonly move: (machine: string) => Promise<Called<"tendies.moveHome">>;
  readonly stop: (choice: MoveChoice) => Promise<Called<"tendies.stopMove">>;
};

export const homeMovesOf = (call: Call): HomeMoves => ({
  move: (machine) => call("tendies.moveHome", { machine }),
  stop: (choice) => call("tendies.stopMove", { choice }),
});

type HomeOnRow = {
  readonly fact: string | null;
  readonly items: readonly MenuItem[];
  readonly under: ReactNode;
};

export function useMoveHome({
  moves,
  machine,
  nameOf,
  home,
}: {
  readonly moves: HomeMoves;
  readonly machine: string;
  readonly nameOf: (machine: string) => string;
  readonly home: HomeIs;
}): HomeOnRow {
  const name = nameOf(machine);
  const [moving, setMoving] = useState<Moving>(RESTING);
  const [told, setTold] = useState<Notice | null>(null);

  const moved = async (): Promise<void> => {
    setMoving({ kind: "running" });
    setTold(null);
    const answered = await moves.move(machine);
    setTold(queuedOf(answered) ? null : toldOf(answered));
    setMoving(RESTING);
  };

  const stopped = async (choice: MoveChoice, kept: string): Promise<void> => {
    setMoving({ kind: "stopping" });
    setTold(null);
    const answered = await moves.stop(choice);
    setTold(stopToldOf(answered, name, kept));
    setMoving(stoppedTo(answered));
  };

  if (home.kind === "unheard") return { fact: null, items: [], under: null };
  const took = home.kind === "took" && home.to === machine;
  const waits = took || (home.kind === "moving" && home.to === machine);
  const from = home.kind === "took" ? nameOf(home.from) : "";
  const choosing = moving.kind !== "stopping" && moving.kind !== "keeping";
  const offers = home.kind === "elsewhere" && moving.kind !== "running";
  const words =
    moving.kind === "running" ? (
      <span
        role="status"
        className="text-meta text-muted"
      >{`Moving Home to ${name}.`}</span>
    ) : waits ? (
      <span role="status" className="text-meta text-amber">
        {waitingWords(took, name)}
      </span>
    ) : null;
  const presses = (
    <>
      {waits && !took && choosing ? (
        <Press
          kind="quiet"
          icon="square"
          onClick={() => void stopped("ask", keptUnansweredWords(name))}
        >
          Stop the move
        </Press>
      ) : null}
      {waits && !took && moving.kind === "unanswered" ? (
        <Press
          kind="quiet"
          icon="home"
          onClick={() => setMoving({ kind: "keeping", after: "unanswered" })}
        >
          Keep Home where it runs
        </Press>
      ) : null}
      {took && choosing ? (
        <>
          <Press
            kind="quiet"
            icon="check"
            onClick={() => void stopped("leave", keptTakenWords(name))}
          >
            {`Leave Home on ${name}`}
          </Press>
          <Press
            kind="quiet"
            icon="undo"
            onClick={() => setMoving({ kind: "keeping", after: "took" })}
          >
            {`Keep Home on ${from}`}
          </Press>
        </>
      ) : null}
    </>
  );
  const shows =
    words !== null ||
    told !== null ||
    moving.kind === "asking" ||
    moving.kind === "keeping";
  return {
    fact: homeFactOf(home, machine, nameOf),
    items: offers
      ? [
          {
            kind: "glyph",
            label: "Move Home here",
            icon: "home",
            onSelect: () => setMoving({ kind: "asking" }),
          },
        ]
      : [],
    under: shows ? (
      <div data-move-home={machine} className="flex min-w-0 flex-col gap-1">
        {words === null ? null : (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1">{words}</span>
            {presses}
          </div>
        )}
        <Note notice={told} />
        {moving.kind === "asking" ? (
          <Confirm
            title={`Move Home to ${name}?`}
            verb="Move Home"
            icon="home"
            press="primary"
            onConfirm={() => void moved()}
            onCancel={() => setMoving(RESTING)}
          >
            <Lines lines={moveLines(name)} />
          </Confirm>
        ) : null}
        {waits &&
        !took &&
        moving.kind === "keeping" &&
        moving.after === "unanswered" ? (
          <Confirm
            title="Keep Home where it runs?"
            verb="Keep Home"
            icon="home"
            press="primary"
            onConfirm={() => void stopped("keep", keptUnansweredWords(name))}
            onCancel={() => setMoving({ kind: "unanswered" })}
          >
            <Lines lines={keepLines(name)} />
          </Confirm>
        ) : null}
        {took && moving.kind === "keeping" && moving.after === "took" ? (
          <Confirm
            title={`Keep Home on ${from}?`}
            verb="Keep Home"
            icon="undo"
            press="primary"
            onConfirm={() => void stopped("keep", keptTakenWords(name))}
            onCancel={() => setMoving(RESTING)}
          >
            <Lines lines={keepTakenLines(name, from)} />
          </Confirm>
        ) : null}
      </div>
    ) : null,
  };
}
