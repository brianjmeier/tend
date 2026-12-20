import {
  modelsAskAgain,
  type Answer,
  type ModelsAskedAgain,
} from "../../../../packages/protocol/src/index";
import { done, refused } from "../../../../packages/tend/src/answers";
import { derivedAsking } from "../../../../packages/tend/src/derived";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import type { AskedAgain } from "./index";

export const askedAgainAnswer = (asked: AskedAgain): Answer => {
  if (asked.kind === "unasked") return refused("invalid", asked.why);
  return asked.answer.kind === "listed"
    ? done(
        "models",
        asked.answer.models.map((model) => model.id),
      )
    : refused("unreachable", asked.answer.why);
};

export const modelsToolkit = (
  again: (input: ModelsAskedAgain) => Promise<Answer>,
): Toolkit =>
  derivedAsking(
    "models.askAgain",
    "Models",
    "anyRole",
    modelsAskAgain,
    (_tend, asked) =>
      again({
        of: { kind: "garden", garden: asked.garden, machine: asked.machine },
        program: asked.program,
      }),
  );
