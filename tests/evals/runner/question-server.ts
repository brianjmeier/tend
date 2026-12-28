import { gardenDescribedBy } from "tend/testing";
import { refused, type Answer, type Json } from "tend";
import builder from "../../../roles/builder";
import board from "../../../toolkits/board";
import garden from "../../../toolkits/garden";
import messages from "../../../toolkits/messages";
import tendy from "../../../toolkits/tendy";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { loadRole } from "./role";
import { serve } from "./mcp";

const local = new Set([
  "messages.ask",
  "messages.revise",
  "messages.show",
  "messages.withdraw",
  "board.note",
  "board.kit",
  "board.description",
  "tendy.standing",
  "garden.leaveResult",
  "garden.about",
  "garden.peers",
]);

export function questionGarden() {
  const g = gardenDescribedBy(
    { toolkits: [messages, board, garden, tendy], roles: [builder] },
    KIT_DESCRIBER,
  );
  const actor = g.wear(builder.id);
  const blocked: string[] = [];
  return {
    actor,
    blocked,
    snapshot: () => {
      const { asks } = g.record();
      const open = actor.openAsks();
      if (open.kind !== "asks") throw new Error(open.why);
      return {
        blocked,
        asks,
        closed: asks.filter(
          (one) =>
            one.wants.kind === "answer" &&
            !open.asks.some((item) => item.ask === one.id),
        ).length,
      };
    },
  };
}

export async function serveQuestions(
  fixtures: Record<string, (input: Json) => Answer>,
) {
  const { actor, blocked, snapshot } = questionGarden();
  if (actor.caller.who.kind !== "tendy") throw new Error("Missing Builder");
  const { tools } = await loadRole(builder);
  await serve(
    {
      coming: () => null,
      list: async () => tools,
      call: async (_, { call }, input) => {
        if (local.has(call)) return actor.call(call, input);
        if (Object.hasOwn(fixtures, call)) return fixtures[call]!(input);
        blocked.push(call);
        return refused("denied", "Unavailable in this local garden");
      },
    },
    actor.caller.who.tendy,
    builder.id,
    snapshot,
  );
}
