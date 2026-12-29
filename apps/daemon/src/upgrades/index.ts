import { thrownWords } from "../../../../packages/world/src/index";
import { forgetSavedTemplates } from "../boards/index";
import { turnLeaseLists } from "../boards/lease-lists";
import { forgetTrains } from "../boards/old-trains";
import {
  keepListenerDefault,
  renameListenerSwitch,
} from "../settings/kept-listeners";
import { restoreDroppedToolkits } from "../settings/kept-toolkits";
import {
  carryRenames,
  TOOLKIT_RENAMES,
  TOOL_RENAMES,
} from "../settings/renamed-toolkits";
import type { Report } from "../scope/task";
import type { Writer } from "../state/index";
import { moveCommandTurns } from "./command-turns";

export type Upgrade = {
  readonly runs:
    | "as the state opens"
    | "once the roster opens, where Home is"
    | "once Home's writes are gated"
    | "once Home's writes are gated, where Home is";
  readonly failing: "refuses the start" | "waits for the next start";
  readonly unfinished: string;
  readonly step: (writer: Writer) => Promise<void>;
};

export const UPGRADES: readonly Upgrade[] = [
  {
    runs: "as the state opens",
    failing: "waits for the next start",
    unfinished: "the templates main saved could not be removed",
    step: forgetSavedTemplates,
  },
  {
    runs: "as the state opens",
    failing: "waits for the next start",
    unfinished: "the merge trains on kept boards could not be removed",
    step: forgetTrains,
  },
  {
    runs: "as the state opens",
    failing: "waits for the next start",
    unfinished:
      "a renamed toolkit's kept state could not be moved to its new name",
    step: (writer) => carryRenames(writer, TOOLKIT_RENAMES),
  },
  {
    runs: "as the state opens",
    failing: "waits for the next start",
    unfinished:
      "a renamed tool's old name could not be replaced in what is kept",
    step: (writer) => carryRenames(writer, TOOL_RENAMES),
  },
  {
    runs: "as the state opens",
    failing: "refuses the start",
    unfinished: "command turns and their lists could not be moved to Resources",
    step: moveCommandTurns,
  },
  {
    runs: "as the state opens",
    failing: "refuses the start",
    unfinished: "the garden listener settings could not be kept",
    step: renameListenerSwitch,
  },
  {
    runs: "once the roster opens, where Home is",
    failing: "refuses the start",
    unfinished: "Home's Listeners setting could not be kept",
    step: keepListenerDefault,
  },
  {
    runs: "once Home's writes are gated",
    failing: "waits for the next start",
    unfinished:
      "turning a board's lists of leases into Resources could not finish",
    step: turnLeaseLists,
  },
  {
    runs: "once Home's writes are gated, where Home is",
    failing: "waits for the next start",
    unfinished: "Home's toolkit upgrade could not finish",
    step: restoreDroppedToolkits,
  },
];

type Upgraded =
  | { readonly kind: "upgraded" }
  | { readonly kind: "refused"; readonly why: string };

const taken = async (
  writer: Writer,
  upgrades: readonly Upgrade[],
  waiting: (upgrade: Upgrade, error: unknown) => void,
): Promise<Upgraded> => {
  for (const upgrade of upgrades) {
    try {
      await upgrade.step(writer);
    } catch (error) {
      if (upgrade.failing === "refuses the start")
        return {
          kind: "refused",
          why: `${upgrade.unfinished}: ${thrownWords(error)}`,
        };
      waiting(upgrade, error);
    }
  }
  return { kind: "upgraded" };
};

export const upgradedAtStart = (
  writer: Writer,
  upgrades: readonly Upgrade[],
  runs: Upgrade["runs"],
  report: Report,
): Promise<Upgraded> =>
  taken(
    writer,
    upgrades.filter((one) => one.runs === runs),
    (upgrade, error) =>
      report(`${upgrade.unfinished}; Tend will retry on restart`, error),
  );

export type CopyUpgraded =
  | { readonly kind: "upgraded"; readonly unfinished: readonly string[] }
  | { readonly kind: "refused"; readonly why: string };

export const upgradedCopy = async (
  writer: Writer,
  upgrades: readonly Upgrade[],
): Promise<CopyUpgraded> => {
  const unfinished: string[] = [];
  const answer = await taken(writer, upgrades, (upgrade, error) =>
    unfinished.push(`${upgrade.unfinished} (${thrownWords(error)})`),
  );
  return answer.kind === "refused" ? answer : { kind: "upgraded", unfinished };
};
