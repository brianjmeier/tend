import {
  Risks,
  risksOf,
  UNPREVENTED,
  type RiskRow,
  type RiskState,
} from "../../../../../../packages/kit/src/parts/risks/risks";
import { cx, Icon, type IconName } from "../../../kit/icons";
import { Linked } from "../../../transcript/markdown";
import { Trouble } from "../../could-not-draw";
import { drawn } from "../drawing";

const PREVENTION = "Prevention: ";

const LOOK: Readonly<
  Record<
    RiskState,
    { readonly glyph: IconName; readonly mark: string; readonly row: string }
  >
> = {
  prevented: { glyph: "shield", mark: "text-green", row: "border-line" },
  open: { glyph: "x", mark: "text-amber", row: "border-amber/50" },
  yours: { glyph: "person", mark: "text-ink", row: "border-line-strong" },
};

function RiskPair({ row }: { readonly row: RiskRow }) {
  const { glyph, mark, row: edge } = LOOK[row.state];
  const unprevented = row.state === "prevented" ? null : UNPREVENTED[row.state];
  return (
    <li
      data-risk={row.state}
      className={cx(
        "grid min-w-0 grid-cols-1 gap-x-4 gap-y-1.5 rounded-card border bg-paper px-3 py-2.5 @min-[560px]/risks:grid-cols-2",
        edge,
      )}
    >
      <p className="m-0 min-w-0 text-ui font-semibold text-ink [overflow-wrap:anywhere]">
        <Linked text={row.risk} />
      </p>
      <div className="flex min-w-0 items-start gap-2 text-ui text-ink">
        <span className={cx("mt-[3px] flex-none", mark)}>
          <Icon name={glyph} size={14} />
        </span>
        <p className="m-0 min-w-0 [overflow-wrap:anywhere]">
          {unprevented === null ? (
            <span className="sr-only">{PREVENTION}</span>
          ) : (
            <span className={cx("font-semibold", mark)}>{unprevented}</span>
          )}
          {row.prevention === "" ? null : (
            <>
              {unprevented === null ? null : ": "}
              <Linked text={row.prevention} />
            </>
          )}
        </p>
      </div>
    </li>
  );
}

export const DrawnRisks = drawn(Risks, ({ props }) => {
  const rows = risksOf(props.rows);
  if (rows.kind === "wrong")
    return (
      <Trouble words={`Risks could not draw: ${rows.reasons.join("; ")}`} />
    );
  return (
    <div className="@container/risks w-full min-w-0">
      <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
        {rows.value.map((row, at) => (
          <RiskPair key={at} row={row} />
        ))}
      </ul>
    </div>
  );
});
