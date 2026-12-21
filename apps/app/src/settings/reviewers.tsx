import { Fragment, useEffect, useState } from "react";

import type { Call, Called } from "../../../../packages/client/src/index";
import {
  ToolkitId,
  type TendyHosting,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { whenWords } from "../../../../packages/view/src/age";
import {
  HOME_NAME,
  type Data,
  type Tendy,
} from "../../../../packages/view/src/index";
import { faceIn } from "../../../../packages/view/src/calls";
import {
  hereMachineOf,
  machineWordsAt,
} from "../../../../packages/view/src/machines";
import { cx } from "../kit/icons";
import { Press } from "../kit/primitives";
import { outcomeOf } from "../outcome";
import { LABEL, MARK, ROW } from "./row";

const NONE = "No Tendy is reviewed now.";

const SAFETY_RULES_TOOLKIT = ToolkitId.spelled("safety-rules");

type Program =
  | { readonly kind: "reading" }
  | { readonly kind: "read"; readonly words: readonly string[] }
  | { readonly kind: "refused"; readonly why: string };

const READING: Program = { kind: "reading" };

const programWords = (hosting: TendyHosting): readonly string[] => {
  const on = hosting.runsOn;
  if (on === null) return ["Has not started a program yet"];
  const shown =
    hosting.programs.find((one) => one.name === on.program)?.shown ??
    on.program;
  return on.model === null ? [shown] : [shown, on.model];
};

export type ReadHosting = (
  tendy: TendyId,
) => Promise<Called<"tendies.hosting">>;

export const hostingOf =
  (call: Call): ReadHosting =>
  (tendy) =>
    call("tendies.hosting", { tendy });

const useProgram = (
  hosting: ReadHosting,
  tendy: TendyId,
  moved: string,
): Program => {
  const [program, setProgram] = useState<Program>(READING);
  useEffect(() => {
    let live = true;
    void hosting(tendy).then((called) => {
      const outcome = outcomeOf(called);
      if (live)
        setProgram(
          outcome.kind === "answer"
            ? { kind: "read", words: programWords(outcome.answer) }
            : {
                kind: "refused",
                why: `Its program could not be read: ${outcome.why}`,
              },
        );
    });
    return () => {
      live = false;
    };
  }, [hosting, tendy, moved]);
  return program;
};

const reviewedName = (data: Data, reviewer: Tendy): string => {
  const reviewed = data.tendies.find((one) => one.id === reviewer.parent);
  if (reviewed === undefined) return reviewer.name;
  return reviewed.parent === null ? HOME_NAME : reviewed.name;
};

const stateFacts = (data: Data, reviewer: Tendy): readonly string[] => {
  if (
    reviewer.state.kind === "idle" ||
    (reviewer.state.kind === "working" && reviewer.state.silentFor === null)
  )
    return [];
  const word = faceIn(data, reviewer).word;
  return [`${word.slice(0, 1).toUpperCase()}${word.slice(1)}`];
};

const judgedWords = (reviewer: Tendy, now: number): string =>
  reviewer.activeAt === reviewer.startedAt
    ? "Has not judged yet"
    : `Last judged ${whenWords(reviewer.activeAt, now)}`;

function Reviewer({
  data,
  now,
  hosting,
  reviewer,
  onOpen,
}: {
  readonly data: Data;
  readonly now: number;
  readonly hosting: ReadHosting;
  readonly reviewer: Tendy;
  readonly onOpen: (tendy: TendyId) => void;
}) {
  const program = useProgram(
    hosting,
    reviewer.id,
    `${reviewer.state.kind} ${reviewer.activeAt}`,
  );
  const facts = [
    ...stateFacts(data, reviewer),
    `On ${machineWordsAt(hereMachineOf(data))(reviewer.machine)}`,
    ...(program.kind === "read" ? program.words : []),
    judgedWords(reviewer, now),
  ];
  return (
    <li data-reviewer={reviewer.id} className={cx(ROW, "flex-wrap")}>
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
        <span className={LABEL}>{reviewedName(data, reviewer)}</span>
        <span className={MARK}>
          {facts.map((fact, at) => (
            <Fragment key={`${at} ${fact}`}>
              {at === 0 ? null : "\u00a0· "}
              <span data-fact="" className="whitespace-nowrap">
                {fact}
              </span>
            </Fragment>
          ))}
        </span>
        {program.kind === "refused" ? (
          <span className="text-meta text-red">{program.why}</span>
        ) : null}
      </div>
      <Press kind="quiet" icon="comment" onClick={() => onOpen(reviewer.id)}>
        Open its conversation
      </Press>
    </li>
  );
}

export function Reviewers({
  data,
  now,
  hosting,
  onOpen,
}: {
  readonly data: Data;
  readonly now: number;
  readonly hosting: ReadHosting;
  readonly onOpen: (tendy: TendyId) => void;
}) {
  const reviewers = data.tendies.filter(
    (tendy) => tendy.helping === SAFETY_RULES_TOOLKIT,
  );
  if (reviewers.length === 0)
    return <p className="m-0 py-3 text-meta text-muted row-inset">{NONE}</p>;
  return (
    <ul className="m-0 flex list-none flex-col p-0">
      {reviewers.map((reviewer) => (
        <Reviewer
          key={reviewer.id}
          data={data}
          now={now}
          hosting={hosting}
          reviewer={reviewer}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}
