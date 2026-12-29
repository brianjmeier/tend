import { Machines } from "../../../../../../packages/kit/src/parts/machines/machines";
import type { MachineEntry } from "../../../../../../packages/protocol/src/index";
import { isShown } from "../../../../../../packages/view/src/backyards";
import { tendiesWords } from "../../../../../../packages/view/src/fill";
import { heardWords } from "../../../../../../packages/view/src/machines";
import { cx, Icon } from "../../../kit/icons";
import { useMachineWords, useOffered } from "../../../kit/offered";
import { FOCUS_RING } from "../../../kit/primitives";
import { Reading, type Live } from "../../live";
import { BadgeChip } from "../badge/badge";
import { CardFace } from "../card/card";
import { drawn } from "../drawing";

const inReach = (entry: MachineEntry): boolean => entry.kind !== "notConnected";

const statusOf = (entry: MachineEntry): string => {
  if (entry.kind !== "notConnected") return "In reach";
  return entry.reach.kind === "trying" ? "Connecting" : "Out of reach";
};

const lineOf = (live: Live, placeOf: (machine: string) => string): string => {
  const out = live.data.machines.filter((entry) => !inReach(entry));
  return [...new Set(out.map(statusOf))]
    .map((status) => {
      const names = out
        .filter((entry) => statusOf(entry) === status)
        .map((entry) => placeOf(entry.machine));
      return `${names.join(" and ")} ${status.toLowerCase()}`;
    })
    .join(" · ");
};

const factsOf = (live: Live, entry: MachineEntry): string =>
  [
    tendiesWords(
      live.data.tendies.filter(
        (tendy) => tendy.machine === entry.machine && isShown(live.data, tendy),
      ).length,
    ),
    heardWords(live.data, entry.machine, live.now) ?? "",
  ]
    .filter((words) => words !== "")
    .join(" · ");

function Line({ live }: { readonly live: Live }) {
  const placeOf = useMachineWords()(live.data);
  const words = lineOf(live, placeOf);
  const { readHealth } = useOffered();
  if (words === "") return null;
  const style =
    "m-0 flex min-w-0 basis-full items-center gap-2 text-meta text-muted";
  const label = (
    <>
      <span className="flex-none text-faint">
        <Icon name="machine" size={14} />
      </span>
      <span className="min-w-0">{words}</span>
    </>
  );
  if (!readHealth) return <p className={style}>{label}</p>;
  return (
    <button
      type="button"
      aria-label={`${words}. Open Health`}
      className={cx(
        style,
        "cursor-pointer rounded-press border-0 bg-transparent px-1 py-1 text-left hover:bg-hover touch:min-h-11",
        FOCUS_RING,
      )}
      onClick={() =>
        void live.act({ kind: "open", subject: { kind: "health" } })
      }
    >
      {label}
      <Icon name="chevron_r" size={12} />
    </button>
  );
}

function List({ live }: { readonly live: Live }) {
  const placeOf = useMachineWords()(live.data);
  return (
    <CardFace stop={false}>
      <ul className="@container/machines m-0 flex w-full min-w-0 list-none flex-col p-0">
        {live.data.machines.map((entry) => (
          <li
            key={entry.machine}
            className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b border-line py-2 text-ui first:pt-0 last:border-b-0 last:pb-0"
          >
            <span className="flex-none text-faint">
              <Icon name="machine" size={14} />
            </span>
            <b
              className={cx(
                "min-w-[72px] font-semibold",
                inReach(entry) ? "text-ink" : "text-muted",
              )}
            >
              {placeOf(entry.machine)}
            </b>
            <BadgeChip
              words={statusOf(entry)}
              tone={inReach(entry) ? "good" : "plain"}
            />
            <span className="min-w-0 basis-full text-meta text-muted @min-[420px]/machines:ml-auto @min-[420px]/machines:basis-auto @min-[420px]/machines:text-right">
              {factsOf(live, entry)}
            </span>
          </li>
        ))}
      </ul>
    </CardFace>
  );
}

export const DrawnMachines = drawn(Machines, ({ props }) => (
  <Reading
    find={(live) => (live.data.machines.length > 0 ? live : null)}
    missing={{ words: "No machine is known yet." }}
  >
    {(live) =>
      props.as === "line" ? <Line live={live} /> : <List live={live} />
    }
  </Reading>
));
