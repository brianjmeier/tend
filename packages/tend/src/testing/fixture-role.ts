import { defineRole, outcomeOf, type Tend } from "tend";

import { databases } from "./fixture-toolkit";

const stillHeld = (tend: Tend): Promise<string | null> => databases.held(tend);

const remind = async (tend: Tend, database: string) => {
  if (tend.caller.who.kind !== "tendy") return { kind: "settled" } as const;
  return outcomeOf(
    await tend.mail(
      tend.caller.who.tendy,
      `You still hold ${database}. Give it back with \`databases.release\` once the tests pass.`,
    ),
  );
};

export default defineRole({
  id: "builder",
  tools: ["databases.lease", "databases.held", "databases.release"],
  listens: [
    {
      id: "remind-to-release",
      every: 3_600_000,
      when: stillHeld,
      then: remind,
    },
  ],
  skills: [
    {
      name: "building",
      description: "How a Builder runs its tests. Read it before you run them.",
      body: "Lease a database with `databases.lease` before you run the tests, and give it back with `databases.release`.",
    },
  ],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: ["reviewer"],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});
