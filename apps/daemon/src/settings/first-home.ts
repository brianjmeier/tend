import { programsRefusal } from "../../../../packages/programs/src/entries";
import {
  DIALING_MACHINE,
  GATE_SAFETY,
  REVIEWER_CHOICE,
  OWN_SIGN_IN,
  ProgramName,
  type Json,
  type ProgramFound,
} from "../../../../packages/protocol/src/index";

import { programEntryOf } from "../../../../packages/view/src/set-up";

import { FIRST_RUN, PROGRAMS } from "./tend";

export type FirstHome = {
  readonly machine: string;
  readonly settings: Readonly<Record<string, Json>>;
};

type Prepared =
  | { readonly kind: "ready"; readonly home: FirstHome }
  | { readonly kind: "refused"; readonly why: string };

export const firstHome = (
  found: readonly ProgramFound[],
  adapter: string,
  billingFor: (adapter: string) => "subscription" | "managed",
): Prepared => {
  const entry = found.find((one) => one.adapter === adapter);
  if (entry?.kind !== "found")
    return {
      kind: "refused",
      why: "That program is no longer available on this computer. Check again to choose a program.",
    };
  const programs = [programEntryOf([], adapter, DIALING_MACHINE, entry.path)];
  const invalid = programsRefusal(programs);
  if (invalid !== null) return { kind: "refused", why: invalid };
  const settings = {
    [PROGRAMS]: programs,
    [REVIEWER_CHOICE]: {
      model: null,
      effort: null,
      lock:
        billingFor(adapter) === "subscription"
          ? {
              machine: DIALING_MACHINE,
              account: {
                program: ProgramName.spelled(adapter),
                credential: OWN_SIGN_IN,
              },
              instance: null,
            }
          : null,
    },
    [GATE_SAFETY]: "reviewing",
    [FIRST_RUN]: "answered",
  };
  return { kind: "ready", home: { machine: DIALING_MACHINE, settings } };
};
