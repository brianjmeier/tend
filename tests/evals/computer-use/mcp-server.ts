import agent from "../../../roles/agent";
import { serve, turnNow } from "../runner/mcp";
import { loadRole } from "../runner/role";
import { macGarden } from "./garden";
import { scenarios } from "./scenarios";

const scenario = scenarios.find((one) => one.id === process.env.TEND_EVAL_ID);
if (scenario === undefined) throw new Error("Missing scenario");
const mac = await macGarden(scenario);
const { tools } = await loadRole(agent, ["computer"]);
await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => mac.call(turnNow(), call, input),
  },
  mac.me,
  agent.id,
  mac.evidence,
);
