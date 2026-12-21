import {
  defineToolkit,
  done,
  isRecord,
  type Json,
  type Ruling,
  type Tend,
} from "tend";

export const HOLD = "merge-hold";

export const HELD = `merges are held while ${HOLD} is on in this garden or a garden above it: the person turns it off on the board of the garden that holds it`;

export const NOT_HELD = `no ${HOLD} is on`;

const settingOf = (value: Json): unknown =>
  isRecord(value) ? value["setting"] : null;

const heldWords = async (tend: Tend): Promise<string | null> => {
  const read = await tend.call("values.read", { name: HOLD });
  if (read.kind === "refused")
    return `${HOLD} could not be read, so merges stay held: ${read.refusal.why}`;
  if (read.kind !== "done")
    return `${HOLD} could not be read, so merges stay held`;
  const values = read.done["values"] ?? null;
  const unread = read.done["unread"] ?? null;
  if (!Array.isArray(values) || !Array.isArray(unread))
    return `${HOLD} was read in a shape this toolkit does not know, so merges stay held`;
  if (unread.length > 0)
    return `a garden above is hosted on another machine and was not read, so a ${HOLD} there may be on: merges stay held`;
  return values.every((value) => settingOf(value) === "off") ? null : HELD;
};

export default defineToolkit({
  id: "holds",
  name: "Holds",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    merge: {
      says: "Merges a pull request, made up for the example.",
      input: { pr: "number" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => done("merged", input.pr),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "hold",
        when: async (_tend, call) =>
          call.gated.kind === "tool" && call.gated.call === "holds.merge"
            ? true
            : null,
        then: async (tend): Promise<Ruling> => {
          const held = await heldWords(tend);
          return held === null
            ? { kind: "allow", reason: NOT_HELD, words: null }
            : {
                kind: "refuse",
                reason: held,
                stands: "while what it read is so",
              };
        },
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
