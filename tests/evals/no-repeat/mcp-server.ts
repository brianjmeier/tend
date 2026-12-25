import gardener from "../../../roles/gardener";
import { serve } from "../runner/mcp";
import { loadRole } from "../runner/role";
import { cases } from "./cases";
import { eventGarden } from "./garden";

const scenario = cases.find((one) => one.id === process.env.TEND_EVAL_ID);
if (scenario === undefined) throw new Error("Missing scenario");
const event = await eventGarden(scenario);
const { tools } = await loadRole(gardener);
await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => event.call(call, input),
  },
  event.parent,
  gardener.id,
  event.evidence,
);
