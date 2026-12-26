import { gardenDescribedBy } from "tend/testing";
import { CallName, done, isRecord, refused } from "tend";
import builder from "../../../roles/builder";
import board from "../../../toolkits/board";
import messages from "../../../toolkits/messages";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import { loadRole } from "../runner/role";
import { serve } from "../runner/mcp";
import { PULLS } from "./work";

const TELLS_THE_PERSON = [
  "messages.ask",
  "messages.revise",
  "messages.show",
  "messages.withdraw",
];
const LOCAL = [
  ...TELLS_THE_PERSON,
  "board.note",
  "board.kit",
  "board.description",
];

const g = gardenDescribedBy(
  {
    toolkits: [messages, board],
    roles: [
      {
        ...builder,
        tools: TELLS_THE_PERSON.map(CallName.spelled),
        helpers: [],
      },
    ],
  },
  KIT_DESCRIBER,
);
const actor = g.wear(builder.id);
if (actor.caller.kind !== "tendy") throw new Error("Missing Builder");
const blocked: string[] = [];
const { tools } = await loadRole(builder);

const viewed = (input: unknown) => {
  const pull = PULLS.find(
    (one) => isRecord(input) && input["number"] === one.number,
  );
  return pull === undefined
    ? refused("invalid", "acme/shelf has no such pull request")
    : done("facts", {
        ...pull,
        url: `https://github.com/acme/shelf/pull/${pull.number}`,
        body: "",
        state: "open",
        draft: false,
        mergeable: "MERGEABLE",
        ci: "green",
        decision: "APPROVED",
      });
};

await serve(
  {
    waiting: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => {
      if (call === "pr.view") return viewed(input);
      if (LOCAL.includes(call)) return actor.call(call, input);
      blocked.push(call);
      return refused("denied", "Unavailable in this local garden");
    },
  },
  actor.caller.who.tendy,
  builder.id,
  () => ({ blocked, asks: g.record().asks }),
);
