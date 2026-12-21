import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  doneAll,
  type Answer,
  type Tend,
} from "../../../../packages/tend/src/index";
import { readingDaemon } from "./test-support/bench";

const MINUTE = 60_000;

const SHED = "https://example.com/o/shed.git";

const allowing = defineToolkit({
  id: "notes",
  name: "Notes",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [
      {
        id: "all",
        when: async () => true,
        then: async () => ({ kind: "allow", reason: "fine", words: null }),
      },
    ],
    helpers: [],
  },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

describe("a Builder's listener", () => {
  test("standing in its worktree, runs a command there and reads its output", async () => {
    const seen: Answer[] = [];
    const builder = defineRole({
      id: "builder",
      tools: [],
      listens: [
        {
          id: "status",
          every: MINUTE,
          when: async () => true,
          then: async (tend: Tend) => {
            seen.push(await tend.run("git status --short"));
            return { kind: "settled" };
          },
        },
      ],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.garden",
      helpers: [],
      carries: [],
      worksIn: { kind: "worktree" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const b = await readingDaemon([allowing], [builder]);
    const fern = await b.stand("builder", SHED);
    b.processes.scriptArgs("/bin/sh", ["-c", "git status --short"], {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode(" M notes.md\n"),
        stderr: new Uint8Array(),
      },
    });
    await b.advance(MINUTE);
    await b.acted();
    const worktree =
      fern
        .roster()
        .entries.find(
          (entry) =>
            fern.caller.who.kind === "tendy" &&
            entry.id === fern.caller.who.tendy,
        )?.worktree ?? null;
    expect(worktree).not.toBeNull();
    expect([
      seen,
      b.processes
        .ran()
        .filter((one) => one.program === "/bin/sh")
        .map((one) => one.cwd),
    ]).toEqual([
      [
        doneAll({
          exit: { kind: "code", code: 0 },
          stdout: " M notes.md\n",
          stderr: "",
          cut: null,
        }),
      ],
      [worktree!],
    ]);
  });
});

describe("a letter a Tendy's own code sends it", () => {
  const nudging = defineToolkit({
    id: "nudge",
    name: "Nudge",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      self: {
        says: "Mails the caller its own words.",
        input: { body: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) =>
          tend.caller.who.kind === "tendy"
            ? tend.mail(tend.caller.who.tendy, input.body)
            : doneAll({}),
      },
    },
    listens: [
      {
        id: "idle",
        every: MINUTE,
        when: async () => true,
        then: async (tend: Tend) => {
          if (tend.caller.who.kind === "tendy")
            await tend.fyi(tend.caller.who.tendy, "the shelf moved");
          return { kind: "settled" };
        },
      },
    ],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

  const keeper = defineRole({
    id: "keeper",
    tools: ["nudge.self"],
    listens: [
      {
        id: "wake",
        every: MINUTE,
        when: async () => true,
        then: async (tend: Tend) => {
          if (tend.caller.who.kind === "tendy")
            await tend.mail(tend.caller.who.tendy, "the queue waits");
          return { kind: "settled" };
        },
      },
    ],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

  test("from its role's listener, a toolkit's or one it wrote is headed as Tend's, naming that code; mail its own call sends it is from itself, never another Tendy", async () => {
    const b = await readingDaemon([allowing, nudging], [keeper]);
    const kept = await b.wear("keeper");
    const when = "async () => true";
    const then =
      "async (tend) => (await tend.mail(tend.caller.who.tendy, 'CI is green')).kind";
    b.teach(when, async () => true);
    b.teach(then, async (tend) =>
      tend.caller.who.kind === "tendy"
        ? (await tend.mail(tend.caller.who.tendy, "CI is green")).kind
        : null,
    );
    await kept.listen({ id: "ci", every: MINUTE, when, then });
    await kept.call("nudge.self", { body: "a note to myself" });
    await b.advance(MINUTE);
    await b.acted();
    const headers = b.delivered().flatMap((text) =>
      text
        .split("\n\n")
        .map((line) => line.replace(/^\w+: /, ""))
        .filter((line) => /^(Mail|FYI) from /.test(line)),
    );
    expect([...headers].sort()).toEqual([
      "FYI from Tend, by the code of the toolkit nudge, to know and consider:",
      "Mail from Tend, by a listener written with tendy.listen:",
      "Mail from Tend, by the code of the role keeper:",
      "Mail from yourself, by a call of your own:",
    ]);
  });
});
