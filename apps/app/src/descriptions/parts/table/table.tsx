import { useState } from "react";

import {
  rowsOf,
  Table,
  type Cell,
  type Group,
  type Row,
} from "../../../../../../packages/kit/src/parts/table/table";
import { cx, Icon } from "../../../kit/icons";
import { FOCUS_RING } from "../../../kit/primitives";
import {
  TableFace,
  useWords,
  type TableCell,
} from "../../../transcript/markdown";
import { LiveText } from "../../../transcript/live-words";
import type { TendyRefs } from "../../../transcript/tendy-refs";
import { Card } from "../../card";
import { Trouble } from "../../could-not-draw";
import { useLive } from "../../live";
import { TONE_LOOK } from "../badge/chip";
import { drawn, useDrawnIn } from "../drawing";

const NAME = "m-0 text-pane-title font-semibold text-ink";

const WRAPS = "[overflow-wrap:anywhere]";

const cellOf = (cell: Cell, tendies: TendyRefs): TableCell => ({
  shown:
    cell.tone === null ? (
      <LiveText
        garden={null}
        text={cell.words}
        keyPrefix="cell"
        tendies={tendies}
      />
    ) : (
      <span
        data-tone={cell.tone}
        className={cx(
          "rounded-chip px-[7px] py-px font-semibold box-decoration-clone",
          TONE_LOOK[cell.tone],
        )}
      >
        {cell.words}
      </span>
    ),
  look: WRAPS,
});

function Cells({
  columns,
  rows,
}: {
  readonly columns: readonly string[];
  readonly rows: readonly Row[];
}) {
  const { tendies } = useWords();
  const drawnIn = useDrawnIn();
  return (
    <TableFace
      head={columns.map((heading) => ({ shown: heading, look: WRAPS }))}
      rows={rows.map((row) => row.cells.map((cell) => cellOf(cell, tendies)))}
      drawnIn={drawnIn}
    />
  );
}

function Folded({
  table,
  columns,
  group,
  open,
}: {
  readonly table: string;
  readonly columns: readonly string[];
  readonly group: Group;
  readonly open: boolean;
}) {
  const live = useLive();
  const [shown, setShown] = useState(open);
  const name = `${group.name} in ${table}`;
  return (
    <Card
      tendy={live.here}
      about={{ kind: "part", name }}
      name={name}
      proposals={[]}
      erases={null}
      as="section"
      look="flex min-w-0 flex-col rounded-card"
      marks={{ "aria-label": group.name }}
    >
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
        className={cx(
          "flex min-h-8 w-full cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-1.5 text-left text-row-title font-semibold text-ink hover:bg-hover touch:min-h-11",
          FOCUS_RING,
        )}
      >
        <Icon name={shown ? "chevron_d" : "chevron_r"} size={14} />
        <span className={cx("min-w-0", WRAPS)}>{group.name}</span>
        <span className="font-mono text-fact font-normal text-muted">
          {group.rows.length}
        </span>
      </button>
      {shown ? <Cells columns={columns} rows={group.rows} /> : null}
    </Card>
  );
}

export const DrawnTable = drawn(Table, ({ props }) => {
  const live = useLive();
  const shaped = rowsOf(props.rows);
  const columns = props.columns.map(String);
  if (shaped.kind === "wrong")
    return (
      <Trouble
        words={`${props.name} could not draw: ${shaped.reasons.join("; ")}`}
      />
    );
  if (shaped.value.kind === "rows")
    return (
      <Card
        tendy={live.here}
        about={{ kind: "part", name: props.name }}
        name={props.name}
        proposals={[]}
        erases={null}
        as="section"
        look="flex w-full min-w-0 flex-col gap-1 rounded-card"
        marks={{ "data-table": "" }}
      >
        <h3 className={NAME}>{props.name}</h3>
        <Cells columns={columns} rows={shaped.value.rows} />
      </Card>
    );
  return (
    <section data-table="" className="flex w-full min-w-0 flex-col gap-1">
      <h3 className={NAME}>{props.name}</h3>
      {shaped.value.groups.map((group, at) => (
        <Folded
          key={at}
          table={props.name}
          columns={columns}
          group={group}
          open={props.opensFirst && at === 0}
        />
      ))}
    </section>
  );
});
