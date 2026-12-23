import { useMemo } from "react";

import {
  RegionId,
  type TendyId,
  type ToolkitId,
} from "../../../../../packages/protocol/src/index";
import type {
  PressedOn,
  ResourcesView,
} from "../../../../../packages/view/src/index";
import { machineHeadingOf } from "../../../../../packages/view/src/machines";
import { cx, Icon } from "../../kit/icons";
import { ListRow } from "../../kit/list-row";
import { useMachineWords, useOffered } from "../../kit/offered";
import { pressClass } from "../../kit/primitives";
import type { Answers, Presses, Question } from "../acts";
import { useLive } from "../live";
import { asked } from "../parts/reports/health";
import { useShown } from "../parts/conversation/seen";
import { PressesIn, usePresses } from "../presses";
import { useWindowPorts } from "../window";
import {
  resourcesShown,
  type GaugeShown,
  type KindShown,
  type MachineShown,
} from "./resources-shown";
import { useResources } from "./use-resources";

const ON: PressedOn = {
  board: { kind: "home" },
  region: RegionId.spelled("resources"),
};

const pressingOn = (
  presses: Presses,
  machine: string,
  garden: TendyId,
  toolkit: ToolkitId,
  again: () => Promise<void>,
): Presses => {
  const pressed = async ({
    press,
    input,
  }: Question<"pressBoard">): Promise<Answers["pressBoard"]> => {
    const answer = await presses.ask({
      kind: "pressResource",
      machine,
      garden,
      toolkit,
      label: press.label,
      tool: press.tool,
      input,
    });
    void again();
    return answer;
  };
  const ask = <K extends keyof Answers>(
    question: Question<K>,
  ): Promise<Answers[K]> =>
    question.kind === "pressBoard"
      ? (pressed(question as unknown as Question<"pressBoard">) as Promise<
          Answers[K]
        >)
      : presses.ask(question);
  return { ...presses, ask };
};

function Gauge({ gauge }: { readonly gauge: GaugeShown }) {
  return (
    <div
      data-gauge={gauge.name}
      data-high={gauge.high || undefined}
      className="flex min-w-0 flex-col gap-1"
    >
      <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-meta tabular-nums">
        <span className="text-muted">{gauge.name}</span>
        <span className={gauge.high ? "font-medium text-amber" : "text-ink"}>
          {gauge.words}
        </span>
      </p>
      <span
        aria-hidden="true"
        className="h-1 w-full overflow-hidden rounded-full bg-line"
      >
        <span
          className={cx(
            "block h-full rounded-full",
            gauge.high ? "bg-amber" : "bg-green",
          )}
          style={{ width: `${gauge.full * 100}%` }}
        />
      </span>
    </div>
  );
}

function Kind({
  machine,
  garden,
  shown: { name, toolkit, leases },
  again,
}: {
  readonly machine: string;
  readonly garden: TendyId;
  readonly shown: KindShown;
  readonly again: (machine: string) => Promise<void>;
}) {
  const presses = usePresses();
  const live = useLive();
  const pressing = useMemo(
    () => pressingOn(presses, machine, garden, toolkit, () => again(machine)),
    [presses, machine, garden, toolkit, again],
  );
  return (
    <section aria-label={name} data-resource-kind={toolkit}>
      <h5 className="m-0 flex items-center gap-2 pb-1.5 text-meta font-semibold text-muted">
        {name}
        {leases.kind === "read" ? (
          <span className="font-mono font-normal">{leases.items.length}</span>
        ) : null}
      </h5>
      {leases.kind === "failed" ? (
        <p className="m-0 text-meta text-amber [overflow-wrap:anywhere]">
          {leases.words}
        </p>
      ) : (
        <PressesIn presses={pressing}>
          {leases.items.map((item) => (
            <ListRow
              key={item.id}
              item={item}
              on={ON}
              onOpen={(tendy) =>
                void live.act({
                  kind: "open",
                  subject: { kind: "tendy", tendy },
                })
              }
            />
          ))}
        </PressesIn>
      )}
    </section>
  );
}

function Machine({
  shown,
  garden,
  again,
}: {
  readonly garden: TendyId;
  readonly shown: MachineShown;
  readonly again: (machine: string) => Promise<void>;
}) {
  return (
    <section
      aria-label={shown.name}
      data-resources-machine={shown.machine}
      className="flex min-w-0 flex-col gap-3 rounded-pane border border-line bg-surface p-4"
    >
      <h4 className="m-0 flex items-center gap-2 text-ui font-semibold text-ink">
        <Icon name="machine" size={14} />
        <span className="min-w-0 [overflow-wrap:anywhere]">{shown.name}</span>
      </h4>
      {shown.said === null ? null : (
        <p
          role="status"
          className="m-0 text-meta text-amber [overflow-wrap:anywhere]"
        >
          {shown.said}
        </p>
      )}
      {shown.unmeasured === null ? null : (
        <p className="m-0 text-meta text-amber">{shown.unmeasured}</p>
      )}
      {shown.gauges.length === 0 ? null : (
        <div className="grid grid-cols-1 gap-x-5 gap-y-2 @min-[520px]/resources:grid-cols-3">
          {shown.gauges.map((gauge) => (
            <Gauge key={gauge.name} gauge={gauge} />
          ))}
        </div>
      )}
      {shown.kinds.map((kind) => (
        <Kind
          key={kind.toolkit}
          machine={shown.machine}
          garden={garden}
          shown={kind}
          again={again}
        />
      ))}
      {shown.said === null && shown.kinds.length === 0 ? (
        <p className="m-0 text-meta text-muted">Nothing is leased here.</p>
      ) : null}
    </section>
  );
}

function Reading({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: ResourcesView;
}) {
  const live = useLive();
  const { stored, viewer, visibility } = useWindowPorts();
  const { ask } = usePresses();
  const { pressResources } = useOffered();
  const { reads, held, again } = useResources(
    ask,
    stored,
    view.garden,
    live.data.machines,
    live.now,
    useShown(visibility),
  );
  const named = useMachineWords()(live.data);
  const shown = resourcesShown({
    everyMachine: view.everyMachine,
    runsOn: view.machines,
    machines: live.data.machines,
    reads,
    held,
    nameOf: (machine) => machineHeadingOf(named(machine)),
    mayPress: pressResources,
    now: live.now,
    viewer,
  });
  if (shown.length === 0) return null;
  const heading = title ?? "Resources";
  return (
    <section
      aria-label={heading}
      data-resources=""
      className="@container/resources flex min-w-0 flex-col gap-2 self-stretch"
    >
      <div className="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2">
        <h3 className="m-0 text-pane-title font-semibold text-ink">
          {heading}
        </h3>
        <span className="rounded-full bg-control px-2 font-mono text-meta text-muted">
          {shown.reduce((sum, machine) => sum + machine.count, 0)}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          className={pressClass("ghost")}
          onClick={() =>
            live.data.machines
              .filter(asked)
              .forEach((entry) => void again(entry.machine))
          }
        >
          <Icon name="retry" size={14} />
          Again
        </button>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {shown.map((machine) => (
          <Machine
            key={machine.machine}
            shown={machine}
            garden={view.garden}
            again={again}
          />
        ))}
      </div>
    </section>
  );
}

export function Resources({
  title,
  view,
}: {
  readonly title: string | null;
  readonly view: ResourcesView;
}) {
  return useOffered().readResources ? (
    <Reading key={view.garden} title={title} view={view} />
  ) : null;
}
