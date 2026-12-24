import { thrownWords } from "../../../../packages/world/src/index";
import { forgetSavedTemplates } from "../boards/index";
import { turnLeaseLists } from "../boards/lease-lists";
import { keepAutomations } from "../settings/kept-automations";
import { restoreDroppedToolkits } from "../settings/kept-toolkits";
import { renameToolkits } from "../settings/renamed-toolkits";
import type { Writer } from "../state/index";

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

// Each step looks at the state before it changes anything, so it does its work once, from whatever build the data comes from.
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
    unfinished:
      "a renamed toolkit's kept state could not be moved to its new name",
    step: renameToolkits,
  },
  {
    runs: "once the roster opens, where Home is",
    failing: "refuses the start",
    unfinished: "Home's Automations setting could not be kept",
    step: keepAutomations,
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

export type Upgraded =
  | { readonly kind: "upgraded" }
  | { readonly kind: "refused"; readonly why: string };

const unfinishedWords = (upgrade: Upgrade, error: unknown): string =>
  `${upgrade.unfinished}: ${thrownWords(error)}`;

export const upgradedAtStart = async (
  writer: Writer,
  upgrades: readonly Upgrade[],
  runs: Upgrade["runs"],
  report: (what: string, error: unknown) => void,
): Promise<Upgraded> => {
  for (const upgrade of upgrades.filter((one) => one.runs === runs)) {
    try {
      await upgrade.step(writer);
    } catch (error) {
      if (upgrade.failing === "refuses the start")
        return { kind: "refused", why: unfinishedWords(upgrade, error) };
      report(`${upgrade.unfinished}; Tend will retry on restart`, error);
    }
  }
  return { kind: "upgraded" };
};

// A copy cannot tell where Home will be when the build starts, so it takes every step.
export const upgradedCopy = async (
  writer: Writer,
  upgrades: readonly Upgrade[],
): Promise<Upgraded> => {
  for (const upgrade of upgrades) {
    try {
      await upgrade.step(writer);
    } catch (error) {
      return { kind: "refused", why: unfinishedWords(upgrade, error) };
    }
  }
  return { kind: "upgraded" };
};
