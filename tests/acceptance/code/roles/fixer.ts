import { defineRole, outcomeOf, type RosterEntry, type Tend } from "tend";

export const REVIEW_LOOK_MS = 600_000;

export const FIXER_NOTE = "The Fixer has the review in hand.";

const meOf = (tend: Tend): string | null =>
  tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null;

const reviewerOf = async (tend: Tend): Promise<RosterEntry | null> => {
  const me = meOf(tend);
  if (me === null || (await tend.store.get(`noted-${me}`)) !== null)
    return null;
  return (
    tend
      .roster()
      .entries.find(
        (entry) => entry.parent === me && entry.role === "reviewer",
      ) ?? null
  );
};

const noteReviewer = async (tend: Tend, reviewer: RosterEntry) => {
  const answer = await tend.call("crew.mail", {
    to: reviewer.id,
    body: FIXER_NOTE,
  });
  if (answer.kind === "done")
    await tend.store.put(`noted-${meOf(tend)}`, reviewer.id);
  return outcomeOf(answer);
};

export default defineRole({
  id: "fixer",
  tools: ["crew.mail", "shelf.peek", "shelf.count"],
  listens: [
    {
      id: "review",
      every: REVIEW_LOOK_MS,
      when: reviewerOf,
      then: noteReviewer,
    },
  ],
  skills: [
    {
      name: "fixing",
      description: "How a Fixer works. Read it before you start.",
      body: "Fix what the review found, then mail the reviewer with `crew.mail`.",
    },
  ],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: ["reviewer"],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});
