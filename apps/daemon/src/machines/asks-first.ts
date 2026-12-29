import {
  flag,
  startingWords,
  TEND_HAND,
  type Refusal,
} from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Link } from "../link/index";
import { forwarded } from "./forwarded";
import type { RouteOptions } from "./route";

export const ASKS_FIRST = "projects.asksFirst";

export const asksNotWords = (machine: MachineId): string =>
  `${machine} still runs an older Tend, which cannot ask you about a project's own settings, so no agent was started. Tend is being updated there. Start it again in a minute; if this stays, update Tend there`;

export const notReadyYetWords = (machine: MachineId): string =>
  `${machine} is not ready yet, so no agent was started there: try again in a moment`;

export type AsksFirst =
  | { readonly kind: "asks" }
  | { readonly kind: "older" }
  | {
      readonly kind: "unsaid";
      readonly refusal: Refusal;
      readonly starts: boolean;
    };

export const asksFirst = async (
  link: Link,
  machine: MachineId,
  { clock, ids }: Pick<RouteOptions, "clock" | "ids">,
  signal: AbortSignal,
): Promise<AsksFirst> => {
  const said = await forwarded(
    link,
    machine,
    ids.mint(),
    ASKS_FIRST,
    {},
    TEND_HAND,
    signal,
    flag,
    { clock, limitMs: null },
  );
  if (said.kind === "answered") return { kind: "asks" };
  const { kind: why } = said.refusal;
  if (why.kind === "unknown") return { kind: "older" };
  const reason = why.kind === "machine" ? why.fault.reason : null;
  const kind: Refusal["kind"] =
    why.kind === "machine"
      ? { ...why, fault: { ...why.fault, procedure: "tendies.start" } }
      : why;
  const starts =
    reason?.kind === "refused" && reason.why === startingWords(ASKS_FIRST);
  return {
    kind: "unsaid",
    starts,
    refusal: {
      kind,
      why: starts ? notReadyYetWords(machine) : said.refusal.why,
    },
  };
};
