import { serve } from "../runner/mcp";
import { inventory } from "./agent";
import { trial } from "./garden";
import { activeScenarios } from "./scenarios";

const scenario = activeScenarios.find((s) => s.id === process.env.TEND_EVAL_ID);
const path = process.env.EVAL_LOG_PATH;
if (!scenario || !path) throw new Error("Missing trial settings");
const { tools } = await inventory();
const session = await trial(scenario);
await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_actor, { call }, input) => session.call(call, input),
  },
  session.id,
  "builder",
  session.evidence,
);
