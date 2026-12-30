import { useMemo, useState } from "react";

import { diagramOf } from "../../../../../../packages/kit/src/parts/diagram/diagram";
import {
  Migration,
  type MigrationRisk,
} from "../../../../../../packages/kit/src/parts/migration/migration";
import { cx } from "../../../kit/icons";
import { useOnPhone } from "../../../screen/on-screen";
import { useScroll, useSizeOf } from "../../../transcript/scroll";
import { Trouble } from "../../could-not-draw";
import { CHIP, TONE_LOOK } from "../badge/chip";
import { DiagramCanvas } from "../diagram/diagram";
import { drawn, useSizedBy } from "../drawing";
import { SchemaColumn } from "./schema-column";

const RISK: Readonly<
  Record<MigrationRisk, { readonly words: string; readonly look: string }>
> = {
  adds: { words: "Only adds", look: TONE_LOOK.good },
  changes: {
    words: "Changes what exists",
    look: "bg-changed/10 text-changed",
  },
  removes: { words: "Removes data", look: TONE_LOOK.warn },
};

const NOT_DRAWN = "Not drawn";

const ROOM_FOR_A_MAP = 600;

const useStacked = () => {
  const [element, measure] = useState<HTMLDivElement | null>(null);
  const { width } = useSizeOf(element, useScroll().place);
  const inItsRoom = useSizedBy() === "its room";
  const onPhone = useOnPhone();
  return {
    measure,
    stacked: onPhone || (inItsRoom && width > 0 && width < ROOM_FOR_A_MAP),
  };
};

function RiskChip({ risk }: { readonly risk: MigrationRisk }) {
  const { words, look } = RISK[risk];
  return (
    <span data-migration-risk={risk} className={cx(CHIP, look)}>
      {words}
    </span>
  );
}

export const DrawnMigration = drawn(Migration, ({ props }) => {
  const { measure, stacked } = useStacked();
  const key = JSON.stringify(props.children);
  const parsed = useMemo(
    () =>
      props.children.length === 0
        ? null
        : diagramOf(props.children, "erd", "a schema"),
    [key],
  );
  if (parsed?.kind === "wrong")
    return (
      <Trouble
        words={`${props.name} could not draw: ${parsed.reasons.join("; ")}`}
      />
    );
  const chip = <RiskChip risk={props.risk} />;
  return (
    <div
      ref={measure}
      data-migration=""
      className="flex w-full min-w-0 flex-col gap-2.5"
    >
      {parsed === null ? (
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="m-0 text-pane-title font-semibold text-ink [overflow-wrap:anywhere]">
            {props.name}
          </h3>
          {chip}
        </div>
      ) : stacked ? (
        <SchemaColumn name={props.name} model={parsed.value} beside={chip} />
      ) : (
        <DiagramCanvas
          name={props.name}
          kind="erd"
          model={parsed.value}
          looks={new Map()}
          beside={chip}
        />
      )}
      {props.undrawn.length === 0 ? null : (
        <div className="flex min-w-0 flex-wrap items-baseline gap-1.5 text-meta">
          <span className="font-semibold text-amber">{NOT_DRAWN}</span>
          <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
            {props.undrawn.map((one, at) => (
              <li
                key={at}
                className="min-w-0 rounded-chip border border-line bg-paper px-1.5 py-px font-mono text-fact text-ink [overflow-wrap:anywhere]"
              >
                {one}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
});
