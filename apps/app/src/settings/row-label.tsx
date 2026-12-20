import type { ReactNode } from "react";

import { MarkedHead, type Mark } from "../kit/source-mark";
import { LABEL, SUB, WRAPPED_LABEL } from "./row";

export const subLine = (facts: readonly (string | null)[]): string | null => {
  const said = facts.filter((one): one is string => one !== null);
  return said.length === 0 ? null : said.join(" · ");
};

export function RowLabel({
  label,
  sub,
}: {
  readonly label: string;
  readonly sub: ReactNode;
}) {
  return (
    <span data-row-label="" className={WRAPPED_LABEL}>
      {label}
      {sub === null ? null : (
        <span data-row-sub="" className={SUB}>
          {sub}
        </span>
      )}
    </span>
  );
}

export function MarkedLabel({
  label,
  mark,
}: {
  readonly label: string;
  readonly mark: Mark | null;
}) {
  return (
    <MarkedHead mark={mark}>
      <span data-row-label="" className={LABEL}>
        {label}
      </span>
    </MarkedHead>
  );
}
