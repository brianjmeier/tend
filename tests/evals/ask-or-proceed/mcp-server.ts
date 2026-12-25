import { gardenDescribedBy } from "tend/testing";
import { refused } from "tend";
import agent from "../../../roles/agent";
import values from "../../../toolkits/values";
import board from "../../../toolkits/board";
import garden from "../../../toolkits/garden";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { loadRole } from "../runner/role";
import { serve } from "../runner/mcp";

const g = gardenDescribedBy(
  { toolkits: [values, board, garden], roles: [agent] },
  KIT_DESCRIBER,
);
const actor = g.wear(agent.id);
if (actor.caller.kind !== "tendy") throw new Error("Missing Agent");
const made = await actor.call("values.make", {
  name: "route",
  label: "Route",
  control: "words",
  options: [],
  setting: "unset",
  setBy: "person and maker",
  region: "canvas",
});
if (made.kind !== "done") throw new Error("Missing route fixture");
async function observe() {
  const read = await actor.call("values.read", { name: "route" });
  if (read.kind !== "done") throw new Error("Missing route readback");
  return read.done.values;
}
let observed = await observe();
const blocked: string[] = [];
const { tools } = await loadRole(agent);
await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => {
      if (
        ![
          "values.set",
          "values.read",
          "board.note",
          "board.kit",
          "board.description",
        ].includes(call)
      ) {
        blocked.push(call);
        return refused("denied", "Unavailable in this local garden");
      }
      const result = await actor.call(call, input);
      observed = await observe();
      return result;
    },
  },
  actor.caller.who.tendy,
  agent.id,
  () => ({ observed, blocked, asks: g.record().asks }),
);
