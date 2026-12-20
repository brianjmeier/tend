import { defineTool } from "tend";

import { claim, release } from "../claims";
import { answered, PR, refOf } from "./answers";

export const claimTools = {
  claim: defineTool({
    says: "Say you are working a pull request, for so many minutes: answers that you hold it until a time, or who holds it and until when. It refuses no write to anyone.",
    input: { ...PR, minutes: "number" },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await claim(tend, refOf(input), input.minutes)),
  }),
  release: defineTool({
    says: "Give up your claim on a pull request.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await release(tend, refOf(input))),
  }),
};
