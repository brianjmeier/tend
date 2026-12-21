import {
  defineToolkit,
  done,
  isRecord,
  refused,
  type Json,
  type Tend,
  type TendyId,
} from "tend";

import { approvalCard, type Approval } from "./card";

export type { Approval } from "./card";

export const ONLY_THE_PERSON =
  "only the person approves, with their own press: put the press up on your board with `approval.ask`, saying what is to be approved, and the person presses it";

export const ASKED =
  "The person sees what you asked them to approve, with a press that approves it. When they press it you are told; until then nothing is approved.";

const quoted = (words: string): string =>
  words
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

const itemWords = (item: string, at: number, count: number): string =>
  `${at + 1} of ${count}:\n\n${quoted(item)}`;

export const approvedLetter = (approval: Approval): string =>
  [
    `The person approved this, with their own press:`,
    quoted(approval.what),
    ...approval.items.map((item, at) =>
      itemWords(item, at, approval.items.length),
    ),
  ].join("\n\n");

const sameItems = (
  pressed: Json | undefined,
  items: readonly string[],
): boolean =>
  Array.isArray(pressed) &&
  pressed.length === items.length &&
  items.every((item, at) => pressed[at] === item);

const isApproval = (input: Json, approval: Approval): boolean =>
  isRecord(input) &&
  Object.keys(input).length === 2 &&
  input["what"] === approval.what &&
  sameItems(input["items"], approval.items);

export const approvedOn = async (
  tend: Tend,
  tendy: TendyId,
  approval: Approval,
): Promise<boolean> => {
  const told = await tend.told(tendy);
  if (told.kind === "refused") return false;
  return told.told.pressed.some(
    ({ pressed, ended }) =>
      ended.kind === "ran" &&
      pressed.tool === "approval.approve" &&
      isApproval(pressed.input, approval),
  );
};

const items = {
  type: "array",
  items: "string",
  description:
    "Its parts, each shown on a card of its own, in order: [] when it has none.",
} as const;

export default defineToolkit({
  id: "approval",
  name: "Approval",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    approve: {
      says: "Approves what it is given, for the person alone: an agent puts it up as a press with approval.ask.",
      input: { what: "string", items },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        if (tend.caller.kind !== "person")
          return refused("denied", ONLY_THE_PERSON);
        const approval = { what: input.what, items: input.items };
        const told = await tend.mail(
          tend.caller.garden,
          approvedLetter(approval),
        );
        return told.kind === "refused"
          ? told
          : done("approved", {
              what: approval.what,
              items: [...approval.items],
            });
      },
    },
    ask: {
      says: "Puts up what is to be approved in a region of your board, with a press only the person can press. You are told when they approve it.",
      input: {
        region: "string",
        what: {
          type: "string",
          description:
            "What the person approves, in markdown, as it will be carried out.",
        },
        items,
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const drawn = await tend.draw(
          input.region,
          approvalCard({ what: input.what, items: input.items }),
          "caller",
        );
        return drawn.kind === "done" ? done("asked", ASKED) : drawn;
      },
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
