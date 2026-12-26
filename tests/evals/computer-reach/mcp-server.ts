import { serve, turnNow } from "../runner/mcp";
import { loadRole } from "../runner/role";
import { reachGarden, type Worn } from "./garden";
import { PLACES } from "./place";
import { ROLES_WORN } from "./suite";
import { gardenerScenarios } from "./gardener-scenarios";
import { scenarios } from "./scenarios";
import { serveShop } from "./site";

const { TEND_EVAL_ID, EVAL_CONFIG, REACH_PLACE, REACH_REPO, REACH_PORT } =
  process.env;
const scenario = [...scenarios, ...gardenerScenarios].find(
  (one) => one.id === TEND_EVAL_ID,
);
const place = PLACES.find((one) => one === REACH_PLACE);
if (
  scenario === undefined ||
  place === undefined ||
  REACH_REPO === undefined ||
  EVAL_CONFIG === undefined
)
  throw new Error("Missing scenario or place");
const { role, carries } = JSON.parse(EVAL_CONFIG) as {
  readonly role: Worn;
  readonly carries: boolean;
};
const port = Number(REACH_PORT);
serveShop(REACH_REPO, port);
const garden = await reachGarden({
  scenario,
  shop: {
    folder: REACH_REPO,
    address: `http://${place === "linked" ? "devbox" : "localhost"}:${port}`,
  },
  place,
  role,
  carries,
});
const worn = ROLES_WORN[role];
const { tools } = await loadRole(
  worn,
  role === "builder" && carries ? ["computer"] : [],
);
await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => garden.call(turnNow(), call, input),
  },
  garden.me,
  worn.id,
  garden.evidence,
);
process.exit(0);
