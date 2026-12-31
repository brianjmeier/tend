import { programConnections } from "../models/providers";
import {
  ProgramName,
  type ModelDefault,
} from "../../../../packages/protocol/src/index";
import type { ModelsOptions } from "../models/index";

export const providersOn = (
  programs: readonly string[],
  defaults: () => readonly ModelDefault[] = () => [],
): ModelsOptions["providers"] => ({
  machine: "local",
  entries: (_, accounts) =>
    programs.flatMap((name) =>
      programConnections(
        ProgramName.spelled(name),
        { kind: "one", billing: "subscription" },
        accounts,
        () => [],
      ),
    ),
  defaults,
  families: () => [],
  matches: () => [],
});
