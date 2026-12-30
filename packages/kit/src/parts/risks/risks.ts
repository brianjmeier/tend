import { z } from "zod/v4";

import {
  all,
  given,
  isWords,
  quoted,
  read,
  thisOneIs,
  wrong,
  type Read,
} from "../../given";
import { bothWidths, part } from "../../part";
import { SIGNED } from "./risks.signature";

export const RISK_STATES = ["prevented", "open", "yours"] as const;

export type RiskState = (typeof RISK_STATES)[number];

export const UNPREVENTED: Readonly<
  Record<Exclude<RiskState, "prevented">, string>
> = {
  open: "Not prevented",
  yours: "Yours to judge",
};

export type RiskRow = {
  readonly risk: string;
  readonly prevention: string;
  readonly state: RiskState;
};

const isState = (value: unknown): value is RiskState =>
  (RISK_STATES as readonly unknown[]).includes(value);

const rowOf = (value: unknown, at: number): Read<RiskRow> => {
  const where = `risk ${at + 1}`;
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !isWords(value[0]) ||
    !isWords(value[1]) ||
    !isState(value[2])
  )
    return wrong(
      thisOneIs(
        `${where} is written ["the risk", "what prevents it", "prevented"], with "open" where nothing prevents it or "yours" where the person judges it, and "" for no prevention`,
        value,
      ),
    );
  const [risk, prevention, state] = value as [string, string, RiskState];
  if (risk.trim() === "") return wrong(`${where} says no risk`);
  if (state === "prevented" && prevention.trim() === "")
    return wrong(
      `${where}, ${quoted(risk)}, is prevented and does not say how: say it, or write "open"`,
    );
  if (state === "open" && prevention.trim() !== "")
    return wrong(
      `${where}, ${quoted(risk)}, is open and names a prevention: write "prevented", or leave the prevention ""`,
    );
  return read({ risk, prevention, state });
};

export const risksOf = (value: unknown): Read<readonly RiskRow[]> =>
  Array.isArray(value) && value.length > 0
    ? all(value.map(rowOf))
    : wrong("rows holds at least one risk");

export const Risks = part({
  name: "Risks",
  description:
    'Risks, each paired with what prevents it, worst first. Each row is ["the risk", "what prevents it", state], with a state of "prevented", "open" where nothing prevents it, or "yours" where the person judges it. Write "" for the prevention of an open one. Tend says which are not prevented.',
  props: z.object({
    rows: given(
      risksOf,
      '[["A note could be lost", "Each note is saved twice", "prevented"]]',
    ),
  }),
  controls: {},
  signed: SIGNED,
  sample: bothWidths(
    "stack",
    "risks",
    "risks = Risks([lost, late, frost])",
    'lost = ["A gardener could see a plot that is not theirs.", "Each plot is read only through its own garden, and every other role was refused when tried.", "prevented"]',
    'late = ["A count could be a minute old.", "", "open"]',
    'frost = ["Cannot undo: old plot names are deleted.", "", "yours"]',
  ),
});
