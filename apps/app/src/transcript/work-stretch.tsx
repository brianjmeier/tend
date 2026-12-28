import { useState, type ReactNode } from "react";

import {
  decodeWith,
  TendyId,
  type Called,
  type ToolInput,
} from "../../../../packages/protocol/src/index";
import { lastedWords } from "../../../../packages/view/src/age";
import { cx, Icon, type IconName } from "../kit/icons";
import { Loader } from "../kit/loader";
import { useNow } from "../use-now";
import { useEvery, useTimers } from "../kit/timers";
import { gistOf } from "../../../../packages/view/src/plain";
import type { Step, Stretch } from "./calls";
import {
  Entry,
  sentMailOf,
  Writing,
  type NameOf,
  type ProgramOf,
} from "./rows";
import { toolHead, Trace } from "./trace";
import { useLeafPhrase, type Leaves } from "./use-leaf-phrase";

export type Working =
  | { readonly kind: "resting" }
  | { readonly kind: "working"; readonly leaves: Leaves };

export const RESTING: Working = { kind: "resting" };

const TICK_MS = 1000;

type Shown =
  | { readonly kind: "thinking"; readonly words: string }
  | {
      readonly kind: "tool";
      readonly tool: string;
      readonly called: Called;
      readonly input: ToolInput;
    };

const shownOf = (step: Step): Shown => {
  if (step.kind === "open")
    return step.open.kind === "tool"
      ? {
          kind: "tool",
          tool: step.open.tool,
          called: step.open.called,
          input: step.open.input,
        }
      : { kind: "thinking", words: step.open.words };
  const row = step.row.row;
  if (row.kind === "tool")
    return {
      kind: "tool",
      tool: row.tool,
      called: row.called,
      input: row.input,
    };
  return { kind: "thinking", words: row.kind === "thinking" ? row.words : "" };
};

const mailedTo = (shown: Shown): readonly string[] => {
  if (shown.kind !== "tool") return [];
  const mail = sentMailOf(shown.tool, shown.input);
  if (mail !== null) return [mail.to];
  return shown.called.kind === "code"
    ? shown.called.mailed.map((one) => one.to)
    : [];
};

const nameTo = (to: string, nameOf: NameOf): string => {
  const read = decodeWith(TendyId, to);
  return read.kind === "decoded"
    ? nameOf({ kind: "tendy", tendy: read.value })
    : to;
};

const counted = (count: number): string =>
  `${count} ${count === 1 ? "step" : "steps"}`;

const failed = (step: Step): boolean =>
  step.kind === "row" &&
  step.row.row.kind === "tool" &&
  (step.row.row.outcome.kind === "failed" ||
    step.row.row.outcome.kind === "blocked");

type DonePart = { readonly words: string; readonly failed: boolean };

const doneParts = (
  steps: readonly Step[],
  nameOf: NameOf,
): readonly DonePart[] => {
  const shown = steps.map(shownOf);
  const work = shown.filter(
    (one) => one.kind === "tool" && sentMailOf(one.tool, one.input) === null,
  ).length;
  const fails = steps.filter(failed).length;
  const names = [
    ...new Set(shown.flatMap(mailedTo).map((to) => nameTo(to, nameOf))),
  ];
  return [
    ...(work === 0 ? [] : [{ words: counted(work), failed: false }]),
    ...(fails === 0 ? [] : [{ words: `${fails} failed`, failed: true }]),
    ...(names.length === 0
      ? []
      : [{ words: `messaged ${names.join(", ")}`, failed: false }]),
  ];
};

type Head = {
  readonly icon: IconName;
  readonly verb: string;
  readonly gist: string;
  readonly mono: boolean;
};

const latestHead = (step: Step, nameOf: NameOf): Head => {
  const shown = shownOf(step);
  if (shown.kind === "thinking")
    return {
      icon: "dots",
      verb: "Thinking",
      gist: gistOf(shown.words),
      mono: false,
    };
  const mail = sentMailOf(shown.tool, shown.input);
  if (mail !== null)
    return {
      icon: "send",
      verb: "Message",
      gist: nameTo(mail.to, nameOf),
      mono: false,
    };
  return { ...toolHead(shown.tool, shown.called), mono: true };
};

const useElapsed = (from: number | null): number => {
  const timers = useTimers();
  const [mounted] = useState(() => timers.now());
  const now = useNow(timers, useEvery(), TICK_MS);
  return now - (from ?? mounted);
};

function RunningTitle({
  from,
  leaves,
}: {
  readonly from: number | null;
  readonly leaves: Leaves;
}) {
  const phrase = useLeafPhrase("working", false, leaves);
  const elapsed = useElapsed(from);
  return (
    <span className="shrink-0 font-medium" data-stretch-title="">
      {phrase} for {lastedWords(elapsed)}
    </span>
  );
}

function Latest({
  step,
  nameOf,
}: {
  readonly step: Step | undefined;
  readonly nameOf: NameOf;
}) {
  if (step === undefined) return null;
  const head = latestHead(step, nameOf);
  return (
    <span
      className="min-w-0 flex-1 basis-0 truncate text-faint"
      data-stretch-quiet=""
    >
      {head.verb === "" ? null : (
        <span className="text-muted">{head.verb} </span>
      )}
      <span
        className={cx(
          head.mono && "font-mono text-fact",
          head.verb === "" && "text-muted",
        )}
      >
        {head.gist}
      </span>
    </span>
  );
}

function StepEntry({
  step,
  nameOf,
  programOf,
}: {
  readonly step: Step;
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
}) {
  if (step.kind === "row")
    return (
      <Entry
        n={step.row.n}
        row={step.row.row}
        above={null}
        nameOf={nameOf}
        programOf={programOf}
        edit={null}
        took={step.took}
      />
    );
  return (
    <div data-open-item={step.open.kind}>
      <Writing open={step.open} nameOf={nameOf} />
    </div>
  );
}

const doneTitle = (stretch: Stretch): string =>
  stretch.from === null || stretch.to === null
    ? "Tended"
    : `Tended for ${lastedWords(stretch.to - stretch.from)}`;

export function WorkStretch({
  stretch,
  working,
  nameOf,
  programOf,
}: {
  readonly stretch: Stretch;
  readonly working: Working;
  readonly nameOf: NameOf;
  readonly programOf: ProgramOf;
}) {
  const [open, setOpen] = useState(false);
  if (working.kind === "resting" && stretch.steps.length === 0) return null;
  const quiet: ReactNode =
    working.kind === "working" ? (
      <Latest step={stretch.steps.at(-1)} nameOf={nameOf} />
    ) : (
      <span
        className="min-w-0 flex-1 basis-0 truncate text-faint"
        data-stretch-quiet=""
      >
        {doneParts(stretch.steps, nameOf).map((part, at) => (
          <span key={part.words} className={cx(part.failed && "text-red")}>
            {at === 0 ? "" : " · "}
            {part.words}
          </span>
        ))}
      </span>
    );
  const heading = (
    <>
      {working.kind === "working" ? (
        <span
          role="status"
          aria-label="working"
          className="flex w-3 shrink-0 justify-center text-accent-text"
          data-stretch-leaf="working"
        >
          <Loader />
        </span>
      ) : (
        <span className="flex shrink-0 text-faint" data-stretch-leaf="done">
          <Icon name="leaf" size={12} />
        </span>
      )}
      {working.kind === "working" ? (
        <RunningTitle from={stretch.from} leaves={working.leaves} />
      ) : (
        <span className="shrink-0 font-medium" data-stretch-title="">
          {doneTitle(stretch)}
        </span>
      )}
      {open ? null : quiet}
    </>
  );
  const body = (
    <div data-work-steps="">
      {stretch.steps.map((step) => (
        <StepEntry
          key={step.kind === "row" ? step.row.n : step.open.item}
          step={step}
          nameOf={nameOf}
          programOf={programOf}
        />
      ))}
    </div>
  );
  return (
    <div data-work-stretch={working.kind === "working" ? "running" : "done"}>
      <Trace
        kind="work"
        heading={heading}
        word={null}
        fold={{ open, onToggle: () => setOpen((held) => !held), body }}
      />
    </div>
  );
}
