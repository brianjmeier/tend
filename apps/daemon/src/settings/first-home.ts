import { programsRefusal } from "../../../../packages/programs/src/entries";
import {
  DIALING_MACHINE,
  GATE_SAFETY,
  OWN_SIGN_IN,
  ProgramName,
  type Json,
  type ProgramFound,
} from "../../../../packages/protocol/src/index";
import { reviewerLadders } from "../../../../packages/view/src/safety-setup";
import { programEntryOf } from "../../../../packages/view/src/set-up";
import { laddersRefusal } from "../models/ladders";
import { FIRST_RUN, MODELS_LADDERS, PROGRAMS } from "./tend";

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
  const own = {
    program: ProgramName.spelled(adapter),
    credential: OWN_SIGN_IN,
    model: null,
    effort: null,
  };
  // Safety still records its specific reviewer. Ordinary Tendies resolve
  // directly from the connected providers on their machine.
  const maps = reviewerLadders([], own);
  const why = laddersRefusal(maps);
  if (why !== null) return { kind: "refused", why };
  const settings = {
    [PROGRAMS]: programs,
    [MODELS_LADDERS]: maps,
    [GATE_SAFETY]: "reviewing",
    [FIRST_RUN]: "answered",
  };
  return { kind: "ready", home: { machine: DIALING_MACHINE, settings } };
};
