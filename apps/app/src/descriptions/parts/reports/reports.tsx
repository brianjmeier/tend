import { useState } from "react";

import type {
  ShownHolds,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { Reports } from "../../../../../../packages/kit/src/parts/reports/reports";
import {
  hereMachineOf,
  machineHeadingOf,
  machineWordsAt,
} from "../../../../../../packages/view/src/machines";
import { cx, Icon } from "../../../kit/icons";
import {
  Breakable,
  BREAKABLE_WORDS,
  EmptyState,
  pressClass,
} from "../../../kit/primitives";
import { Status } from "../../../kit/status";
import { useLive } from "../../live";
import { usePresses } from "../../presses";
import { useWindowPorts } from "../../window";
import { drawn, PageHead } from "../drawing";
import {
  healthView,
  NOTHING_WRONG,
  type HealthBody,
  type MachineHealth,
} from "./health";
import { useHealth } from "./use-health";

function GiveUp({
  machine,
  giveUp,
  refusal,
  setRefusal,
  again,
}: {
  readonly machine: string;
  readonly giveUp: { readonly owner: TendyId } & ShownHolds;
  readonly refusal: string | null;
  readonly setRefusal: (refusal: string | null) => void;
  readonly again: () => void;
}) {
  const ask = usePresses().ask;
  const press = () =>
    void ask({
      kind: "giveUpWorktree",
      machine,
      owner: giveUp.owner,
      shown: { holds: giveUp.holds, whole: giveUp.whole },
    }).then((answer) => {
      setRefusal(answer.kind === "done" ? null : answer.why);
      again();
    });
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className={pressClass("quiet")} onClick={press}>
        <Icon name="trash" size={14} />
        Give up
      </button>
      {refusal === null ? null : (
        <span role="alert" className="text-meta text-red">
          Not given up: {refusal}.
        </span>
      )}
    </span>
  );
}

function Body({
  body,
  machine,
  again,
}: {
  readonly body: HealthBody;
  readonly machine: string;
  readonly again: () => void;
}) {
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const refuse = (key: string) => (refusal: string | null) =>
    setRefusals((now) => {
      const next = new Map(now);
      if (refusal === null) next.delete(key);
      else next.set(key, refusal);
      return next;
    });
  if (body.kind === "reading")
    return <p className="m-0 text-ui text-muted">Reading its report…</p>;
  if (body.kind === "out")
    return (
      <p aria-live="polite" className="m-0 text-ui text-muted">
        {body.words}
      </p>
    );
  if (body.kind === "refused")
    return (
      <p role="alert" className="m-0 text-ui text-red">
        {body.words}
      </p>
    );
  return (
    <div className="flex flex-col gap-4">
      <section aria-label="What went wrong" className="flex flex-col gap-1">
        <h3 className="m-0 text-meta font-semibold text-muted">
          What went wrong
        </h3>
        {body.trouble.length === 0 ? (
          <p className="m-0 text-ui text-ink">
            {body.history.length === 0
              ? NOTHING_WRONG
              : "No current problems reported."}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
            {body.trouble.map((line) => (
              <li
                key={line.key}
                data-trouble=""
                className="flex flex-col gap-[2px] py-2"
              >
                <span className="text-ui text-ink">{line.words}</span>
                <span className="text-meta text-muted">
                  {line.about}, {line.times}, {line.when}
                </span>
                {line.giveUp === null ? null : (
                  <GiveUp
                    machine={machine}
                    giveUp={line.giveUp}
                    refusal={refusals.get(line.key) ?? null}
                    setRefusal={refuse(line.key)}
                    again={again}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      {body.history.length > 0 && (
        <details className="text-meta text-muted">
          <summary className="cursor-pointer py-2 font-medium touch:min-h-11 touch:py-3">
            Connection history
          </summary>
          <ul className="m-0 list-none divide-y divide-line p-0">
            {body.history.map((line) => (
              <li key={line.key} className="py-2">
                <div className="text-ui text-ink">{line.words}</div>
                {line.times}, {line.when}
              </li>
            ))}
          </ul>
        </details>
      )}
      <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-ui">
        <dt className="text-muted">Build</dt>
        <dd className={cx("m-0 min-w-0 font-mono text-ink", BREAKABLE_WORDS)}>
          <Breakable text={body.build} />
        </dd>
        <dt className="text-muted">Running since</dt>
        <dd className="m-0 text-ink">{body.since}</dd>
      </dl>
      <section aria-label="Its start" className="flex flex-col gap-1">
        <h3 className="m-0 text-meta font-semibold text-muted">
          {body.started}
        </h3>
        <ol className="m-0 grid w-full max-w-[320px] list-none grid-cols-[1fr_max-content] gap-x-4 p-0 text-ui">
          {body.phases.map((phase) => (
            <li key={phase.name} className="contents">
              <span className="text-ink">{phase.name}</span>
              <span className="text-right font-mono text-meta text-muted">
                {phase.took}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Machine({
  machine,
  again,
}: {
  readonly machine: MachineHealth;
  readonly again: () => void;
}) {
  return (
    <section
      aria-label={machine.name}
      data-health-machine={machine.machine}
      className="flex min-w-0 flex-col gap-3 rounded-pane border border-line bg-surface p-4 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-col gap-1">
        <h2 className="m-0 flex items-center gap-2 text-ui font-semibold text-ink">
          <Icon name="machine" size={14} />
          <span className="min-w-0">{machine.name}</span>
        </h2>
        <Status tone={machine.standing.tone} words={machine.standing.words} />
      </div>
      <Body body={machine.body} machine={machine.machine} again={again} />
    </section>
  );
}

function Shown({ title }: { readonly title: string }) {
  const live = useLive();
  const { viewer } = useWindowPorts();
  const [round, setRound] = useState(0);
  const again = () => setRound((was) => was + 1);
  const reads = useHealth(usePresses().ask, live.data.machines, round);
  const named = machineWordsAt(hereMachineOf(live.data));
  const shown = healthView(
    live.data.machines,
    reads.links,
    reads.reports,
    (machine) => machineHeadingOf(named(machine)),
    live.now,
    viewer,
  );
  return (
    <div className="flex min-h-0 flex-col">
      <PageHead
        title={title}
        sub={shown.length === 1 ? "1 machine" : `${shown.length} machines`}
      >
        <button type="button" className={pressClass("quiet")} onClick={again}>
          <Icon name="retry" size={14} />
          Read again
        </button>
      </PageHead>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {shown.length === 0 ? (
          <EmptyState icon="machine">No machine is listed yet.</EmptyState>
        ) : (
          <div className="flex w-full max-w-[720px] flex-col gap-4">
            {shown.map((machine) => (
              <Machine key={machine.machine} machine={machine} again={again} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export const DrawnReports = drawn(Reports, ({ props }) => (
  <Shown title={props.title} />
));
