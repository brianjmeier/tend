import { defineTool } from "tend";

import {
  trainAdd,
  trainEdge,
  trainOff,
  trainRead,
  trainUnedge,
  MOST_STEPS,
} from "../train";
import { placeTrain } from "../train-graph";
import { answered, PR, refOf } from "./answers";

const EDGE_END = { type: "object", properties: PR } as const;

export const trainTools = {
  train: defineTool({
    says: "This garden's train: the pull requests on it, who added each and whether it waits for the person to merge it, and its edges, each with its kind, its steps and who drew it. When what pr keeps for a pull request on it does not read, unread says which, since no arrow into it can be shown.",
    input: {},
    onlyReads: true,
    calledBy: "anyone",
    call: async (tend) => answered(await trainRead(tend)),
  }),
  trainAdd: defineTool({
    says: "Put an open pull request tended in this garden on its train. It waits for the person to merge it. A pull request rides one train, and the train holds 40 at most.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => {
      const added = await trainAdd(tend, refOf(input));
      if (added.kind === "done") await placeTrain(tend);
      return answered(added);
    },
  }),
  trainEdge: defineTool({
    says: `Draw an edge on this garden's train from one pull request on it to another. after: the second waits for the first until it merges, as pr.waitFor #<first> would. stacked: the second's base is the first's branch, seen on GitHub, and blocks nothing. steps: up to ${MOST_STEPS} calls, each {call, input}, kept with the edge for when the first merges; a call that merges or releases a merge is never a step. No edge closes a loop.`,
    input: {
      from: EDGE_END,
      to: EDGE_END,
      kind: { type: "string", enum: ["after", "stacked"] },
      steps: {
        type: "array",
        items: {
          type: "object",
          properties: {
            call: "string",
            input: { type: "schema", schema: { type: "object" } },
          },
        },
      },
    },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(
        await trainEdge(
          tend,
          refOf(input.from),
          refOf(input.to),
          input.kind,
          input.steps,
        ),
      ),
  }),
  trainUnedge: defineTool({
    says: "Remove an edge from this garden's train. An after edge's wait goes with it unless another reason holds it: a pr.waitFor or a wait kept from before Tend recorded why; then stillWaits says who holds it. Only the person, the one that drew it, or the Tendy that started that one removes it.",
    input: { from: EDGE_END, to: EDGE_END },
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) =>
      answered(await trainUnedge(tend, refOf(input.from), refOf(input.to))),
  }),
  trainOff: defineTool({
    says: "Take a pull request off this garden's train with every edge that touches it, and the waits only those after edges set; stillWaits says who holds a wait another reason keeps. Refused when it was put on the train, or one of those after edges was drawn, by a hand you do not speak for.",
    input: PR,
    onlyReads: false,
    calledBy: "anyone",
    call: async (tend, input) => answered(await trainOff(tend, refOf(input))),
  }),
};
