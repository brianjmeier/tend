import { readingAt } from "./reading-at";
import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { TendyId, ToolkitId } from "./ids";
import {
  onlyWhereTheySit,
  OTHER_HANDS_AS,
  about,
  DRAFT_BYTES,
  DRAFT_TOO_LARGE,
  KEPT_NAMES,
  PROCEDURES,
  startedBy,
  type Address,
  type Addressing,
  type Changes,
  type InputOf,
  type KeptName,
  type ProcedureName,
  type ToolOf,
} from "./procedures";
import { runsOn } from "./transcript";
import type { Subject } from "./view";

const decodes = (decoded: { readonly kind: string }): boolean =>
  decoded.kind === "decoded";

const region = {
  id: "running",
  title: null,
  component: "always-running",
  source: { name: "garden.running", params: {} },
};

describe("an account listing from a machine one build apart", () => {
  test("a listing without the sign-in fields reads as accounts that cannot be signed in from here until that machine is updated, with no sign-in under way", () => {
    const work = {
      kind: "home",
      name: "work",
      home: "/tend/homes/claude-code/work",
      state: "signedOut",
      spent: null,
    };
    const older = [
      {
        program: "claude-code",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        accounts: [
          { kind: "own", spent: null },
          {
            ...work,
            signIn: {
              command:
                "CLAUDE_CONFIG_DIR=/tend/homes/claude-code/work /bin/claude",
              then: "/login",
            },
          },
        ],
      },
    ];
    const decoded = decodeWith(PROCEDURES["accounts.list"].answer, older);
    expect(decoded).toEqual({
      kind: "decoded",
      value: [
        {
          ...older[0],
          accounts: [{ kind: "own", spent: null }, work],
          signsIn: "afterUpdate",
          underWay: [],
        },
      ],
    } as never);
  });
});

const HOSTED = {
  displayName: "builder 1",
  alive: true,
  role: "builder",
  pinned: null,
  ladders: [],
  steps: [],
  worktree: false,
  runsOn: null,
  programs: [],
  facts: [],
  limit: null,
  usage: [],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  continues: false,
};

describe("the procedures the acceptance run drives", () => {
  test("a Tendy is started with a role under a parent Tendy on a machine, and it answers as every call does: done names the Tendy it started", () => {
    const start = PROCEDURES["tendies.start"];
    expect(
      decodes(
        decodeWith(start.input, {
          role: "builder",
          parent: "t-home",
          name: null,
          brief: "Go.",
          machine: "devbox",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(start.input, {
          role: "builder",
          parent: "t-home",
          brief: "Go.",
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(start.input, {
          role: "builder",
          garden: "payments",
          brief: "Go.",
          machine: "devbox",
        }),
      ),
    ).toBe(false);
    const done = decodeWith(start.answer, {
      kind: "done",
      done: { started: "t-1" },
    });
    const refused = decodeWith(start.answer, {
      kind: "refused",
      refusal: { kind: { kind: "denied" }, why: "no such role" },
    });
    expect([
      decodes(done),
      decodes(refused),
      decodes(decodeWith(start.answer, { kind: "started", tendy: "t-1" })),
    ]).toEqual([true, true, false]);
    expect([
      done.kind === "decoded" && startedBy(done.value),
      refused.kind === "decoded" && startedBy(refused.value),
    ]).toEqual(["t-1" as never, null]);
    expect(Object.hasOwn(PROCEDURES, "home.tendy")).toBe(false);
  });

  test("a start carries a name the person gave or null for Tend to pick one, and a start without the field is refused", () => {
    const start = PROCEDURES["tendies.start"].input;
    const given = {
      role: "builder",
      parent: "t-home",
      brief: "Go.",
      machine: "mac",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    };
    expect([
      decodeWith(start, { ...given, name: "checkout speed" }),
      decodeWith(start, { ...given, name: null }),
    ]).toEqual([
      { kind: "decoded", value: { ...given, name: "checkout speed" } as never },
      { kind: "decoded", value: { ...given, name: null } as never },
    ]);
    expect([
      decodes(decodeWith(start, given)),
      decodes(decodeWith(start, { ...given, name: 7 })),
    ]).toEqual([false, false]);
  });

  test("a start names the reading it reads: the tip, or a commit it keeps; one that names none, or a pin that names no commit, is refused", () => {
    const start = PROCEDURES["tendies.start"].input;
    const given = {
      role: "reviewer",
      parent: "t-home",
      name: null,
      brief: "Read it.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      tells: "starter",
      reach: "all",
    };
    const pinned = {
      kind: "commit",
      commit: "a".repeat(40),
      base: null,
      from: { kind: "remote", refs: ["refs/pull/7/head", "refs/heads/main"] },
    };
    expect([
      decodes(decodeWith(start, given)),
      decodeWith(start, { ...given, reads: { kind: "tip" } }),
      decodeWith(start, { ...given, reads: pinned }),
      decodes(
        decodeWith(start, {
          ...given,
          reads: {
            kind: "commit",
            commit: "main",
            base: null,
            from: { kind: "clone" },
          },
        }),
      ),
    ]).toEqual([
      false,
      { kind: "decoded", value: { ...given, reads: { kind: "tip" } } as never },
      { kind: "decoded", value: { ...given, reads: pinned } as never },
      false,
    ]);
  });

  test("a pin from a Tend that names no base in it is read as one without a base", () => {
    const pin = {
      kind: "commit",
      commit: "a".repeat(40),
      from: { kind: "clone" },
    };
    expect(decodeWith(readingAt, pin)).toEqual({
      kind: "decoded",
      value: { ...pin, base: null } as never,
    });
  });

  test("a start names who its result tells: its starter or nobody; one that names neither is refused", () => {
    const start = PROCEDURES["tendies.start"].input;
    const { tells: _tells, ...given } = {
      role: "builder",
      parent: "t-home",
      name: null,
      brief: "Build it.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    };
    expect([
      decodes(decodeWith(start, { ...given, tells: "starter" })),
      decodes(decodeWith(start, { ...given, tells: "nobody" })),
      decodes(decodeWith(start, given)),
      decodes(decodeWith(start, { ...given, tells: "parent" })),
    ]).toEqual([true, true, false, false]);
  });

  test("the person's words reach a Tendy by the Tendy alone, under the one id the page minted for that send", () => {
    const say = PROCEDURES["tendies.say"];
    expect(
      decodes(
        decodeWith(say.input, {
          tendy: "t-1",
          words: "hello",
          id: "say-1",
          goes: "now",
          files: [],
          pointed: [],
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(say.input, {
          tendy: "t-1",
          words: "hello",
          goes: "now",
          files: [],
          pointed: [],
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(say.input, {
          tendy: "t-1",
          words: "hello",
          id: null,
          goes: "now",
          files: [],
          pointed: [],
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(say.input, {
          tendy: "t-1",
          words: "hello",
          id: " ",
          goes: "now",
          files: [],
          pointed: [],
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(say.input, {
          tendy: "t-1",
          words: "hello",
          id: "say-1",
          goes: "now",
          files: [],
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(say.input, {
          tendy: "t-1",
          words: "hello",
          id: "say-1",
          goes: "now",
          machine: "devbox",
        }),
      ),
    ).toBe(false);
  });

  test("the person says whether words go into a live run now or after it, and a say that leaves it out or names another way is refused", () => {
    const say = PROCEDURES["tendies.say"].input;
    const given = { tendy: "t-1", words: "hello", id: "say-1", files: [] };
    expect([
      decodes(
        decodeWith(say, { ...given, goes: "now", files: [], pointed: [] }),
      ),
      decodes(
        decodeWith(say, { ...given, goes: "after", files: [], pointed: [] }),
      ),
    ]).toEqual([true, true]);
    expect([
      decodes(decodeWith(say, given)),
      decodes(decodeWith(say, { ...given, goes: "steer" })),
      decodes(decodeWith(say, { ...given, goes: null })),
    ]).toEqual([false, false, false]);
  });

  test("a Tendy's draft is read and kept by the Tendy alone, at most 16 KiB of UTF-8, and what the person sent is read as words, newest last", () => {
    const draft = PROCEDURES["tendies.draft"];
    const keep = PROCEDURES["tendies.keepDraft"];
    const sent = PROCEDURES["tendies.sent"];
    expect([
      decodes(decodeWith(draft.input, { tendy: "t-1" })),
      decodes(decodeWith(draft.answer, "half a thought")),
      decodes(decodeWith(draft.answer, null)),
    ]).toEqual([true, true, false]);
    const atBound = "é".repeat(DRAFT_BYTES / 2 - 1);
    expect([
      decodes(decodeWith(keep.input, { tendy: "t-1", draft: "" })),
      decodes(decodeWith(keep.input, { tendy: "t-1", draft: atBound })),
      decodes(decodeWith(keep.input, { tendy: "t-1" })),
    ]).toEqual([true, true, false]);
    expect(
      decodeWith(keep.input, { tendy: "t-1", draft: `${atBound}a` }),
    ).toMatchObject({
      kind: "refused",
      why: expect.stringContaining(DRAFT_TOO_LARGE),
    });
    expect([
      decodes(decodeWith(sent.input, { tendy: "t-1" })),
      decodes(decodeWith(sent.answer, ["first", "second"])),
      decodes(decodeWith(sent.answer, [{ line: "first" }])),
    ]).toEqual([true, true, false]);
  });

  test("one queued message is taken back by its id, and the answer hands its words back or says why not", () => {
    const withdraw = PROCEDURES["tendies.withdraw"];
    expect(
      decodes(decodeWith(withdraw.input, { tendy: "t-1", id: "say-1" })),
    ).toBe(true);
    expect(decodes(decodeWith(withdraw.input, { tendy: "t-1" }))).toBe(false);
    expect(
      decodes(
        decodeWith(withdraw.answer, {
          kind: "taken",
          words: "and the honey",
          files: [],
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(withdraw.answer, {
          kind: "refused",
          refusal: {
            kind: { kind: "invalid" },
            why: "That message is no longer queued",
          },
        }),
      ),
    ).toBe(true);
    expect(decodes(decodeWith(withdraw.answer, { kind: "taken" }))).toBe(false);
  });

  test("one queued message is steered into the live run by its id, and it answers as every call does", () => {
    const steer = PROCEDURES["tendies.steer"];
    expect(
      decodes(decodeWith(steer.input, { tendy: "t-1", id: "say-1" })),
    ).toBe(true);
    expect(decodes(decodeWith(steer.input, { tendy: "t-1", words: "x" }))).toBe(
      false,
    );
    expect(
      decodes(
        decodeWith(steer.answer, { kind: "done", done: { steered: "t-1" } }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(steer.answer, {
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "No turn is running" },
        }),
      ),
    ).toBe(true);
  });

  test("a Tendy's conversation is compacted by the Tendy's id alone, and it answers as every call does", () => {
    const compact = PROCEDURES["tendies.compact"];
    expect(decodes(decodeWith(compact.input, { tendy: "t-1" }))).toBe(true);
    expect(
      decodes(decodeWith(compact.input, { tendy: "t-1", keep: "the plan" })),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(compact.answer, {
          kind: "done",
          done: { compacting: "t-1" },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(compact.answer, {
          kind: "refused",
          refusal: {
            kind: { kind: "invalid" },
            why: "Wait for the conversation to settle before compacting it.",
          },
        }),
      ),
    ).toBe(true);
  });

  test("a transcript is read a page at a time from a cursor, newest first with none, and a row is the person's words, the agent's words, a tool call, a letter or a note, and nothing else", () => {
    const transcript = PROCEDURES["tendies.transcript"];
    expect(
      decodes(decodeWith(transcript.input, { tendy: "t-1", at: null })),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(transcript.input, {
          tendy: "t-1",
          at: { kind: "after", row: 3 },
        }),
      ),
    ).toBe(true);
    expect(decodes(decodeWith(transcript.input, { tendy: "t-1" }))).toBe(false);
    const page = (row: unknown) => ({
      rows: [{ n: 0, at: "2026-11-14T09:00:00.000Z", row }],
      older: null,
      newer: null,
    });
    const tool = (outcome: unknown) => ({
      kind: "tool",
      tool: "crew.mail",
      called: { kind: "tend" },
      input: { kind: "unsaid" },
      output: "",
      outcome,
      cut: { kind: "whole" },
      edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
    });
    expect(
      decodes(
        decodeWith(
          transcript.answer,
          page(tool({ kind: "blocked", why: "the gate refused it" })),
        ),
      ),
    ).toBe(true);
    expect(
      decodes(decodeWith(transcript.answer, page(tool({ kind: "maybe" })))),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(
          transcript.answer,
          page({
            kind: "mail",
            from: { kind: "person" },
            words: "hi",
            about: { kind: "nothing" },
          }),
        ),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(
          transcript.answer,
          page({ kind: "note", words: "Stopped.", detail: null }),
        ),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(transcript.answer, page({ kind: "thinking", words: "hm" })),
      ),
    ).toBe(false);
  });

  test("a tool call names the call, toolkit.tool, and its input; who calls is the caller, not a field", () => {
    const call = PROCEDURES["tools.call"].input;
    expect(
      decodes(decodeWith(call, { call: "shelf.put", input: { item: "jam" } })),
    ).toBe(true);
    expect(
      decodes(decodeWith(call, { tool: "shelf.put", input: { item: "jam" } })),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(call, {
          call: "shelf.put",
          input: { item: "jam" },
          as: { kind: "person" },
        }),
      ),
    ).toBe(false);
  });

  test("a toolkit's own tool run on a machine names the machine, the toolkit asking, the call and its input; it addresses the machine named, is never kept, and answers as every call does", () => {
    const run = PROCEDURES["tools.run"];
    const asked = {
      machine: "devbox",
      within: ToolkitId.spelled("tunnels"),
      call: "tunnels.openHere",
      input: { port: 3000, by: "t-1" },
    };
    expect(decodeWith(run.input, asked)).toEqual({
      kind: "decoded",
      value: asked,
    });
    expect([
      decodeWith(run.input, { call: "tunnels.openHere", input: null }).kind,
      decodeWith(run.input, {
        machine: "devbox",
        call: "tunnels.openHere",
        input: null,
      }).kind,
      decodeWith(run.input, { ...asked, tool: "tunnels" }).kind,
      decodeWith(run.input, { ...asked, as: { kind: "tend" } }).kind,
    ]).toEqual(["refused", "refused", "refused", "refused"]);
    expect([run.addresses(asked), run.silent]).toEqual([
      { kind: "machine", machine: "devbox" },
      "refused",
    ]);
    expect([
      decodeWith(run.answer, {
        kind: "done",
        done: { url: "http://localhost:3000" },
      }).kind,
      decodeWith(run.answer, {
        kind: "refused",
        refusal: { kind: { kind: "denied" }, why: "no" },
      }).kind,
    ]).toEqual(["decoded", "decoded"]);
  });

  test("a program's own call is judged by its tool, input, kind, subject and folder, and the gate answers allow or refuse with a reason, nothing else", () => {
    const judge = PROCEDURES["gate.judge"];
    const call = {
      tool: "Read",
      input: { file_path: "/w/a.ts" },
      call: "read",
      subject: "/w/a.ts",
      cwd: "/w",
    };
    expect(decodes(decodeWith(judge.input, call))).toBe(true);
    expect(decodes(decodeWith(judge.input, { ...call, call: "shell" }))).toBe(
      false,
    );
    expect(decodes(decodeWith(judge.input, { ...call, subject: null }))).toBe(
      true,
    );
    expect(decodes(decodeWith(judge.input, { ...call, tendy: "t-1" }))).toBe(
      false,
    );
    expect(decodes(decodeWith(judge.answer, { kind: "allow" }))).toBe(true);
    expect(
      decodes(decodeWith(judge.answer, { kind: "refuse", reason: "no" })),
    ).toBe(true);
    expect(decodes(decodeWith(judge.answer, { kind: "refuse" }))).toBe(false);
    expect(
      decodes(decodeWith(judge.answer, { kind: "pending", check: "check-1" })),
    ).toBe(false);
  });

  test("a board proposal carries one edit the template takes; one is dropped by its id, and a board's proposals are discarded or locked whole", () => {
    const propose = PROCEDURES["boards.propose"];
    expect(
      decodes(
        decodeWith(propose.input, {
          board: { kind: "home" },
          edit: { kind: "add", region },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(propose.input, {
          board: { kind: "home" },
          edit: { kind: "add", region: { ...region, component: "chart" } },
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(propose.input, {
          board: { kind: "home" },
          edit: { kind: "paint", region: "running" },
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(propose.answer, {
          kind: "refused",
          reasons: ["The board already holds 24 waiting proposals."],
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(PROCEDURES["boards.drop"].input, {
          board: { kind: "home" },
          proposal: "proposal-1",
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(PROCEDURES["boards.drop"].input, {
          board: { kind: "home" },
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(PROCEDURES["boards.discard"].input, {
          board: { kind: "home" },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(PROCEDURES["boards.lock"].input, {
          board: { kind: "home" },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(PROCEDURES["boards.keep"].input, {
          board: { kind: "home" },
          proposal: "proposal-1",
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(PROCEDURES["boards.keep"].input, {
          board: { kind: "home" },
        }),
      ),
    ).toBe(false);
    for (const name of [
      "boards.drop",
      "boards.keep",
      "boards.discard",
      "boards.lock",
    ] as const) {
      expect(
        decodes(decodeWith(PROCEDURES[name].answer, { kind: "changed" })),
      ).toBe(true);
      expect(
        decodes(
          decodeWith(PROCEDURES[name].answer, {
            kind: "refused",
            reasons: ['There is no proposal "proposal-9".'],
          }),
        ),
      ).toBe(true);
      expect(
        decodes(decodeWith(PROCEDURES[name].answer, { kind: "kept" })),
      ).toBe(false);
    }
  });

  test("one page's words are read by its Tendy and its id, and answer with the revision they are", () => {
    const read = PROCEDURES["boards.page"];
    expect(
      decodes(decodeWith(read.input, { tendy: "t-moss", page: "notes" })),
    ).toBe(true);
    expect(decodes(decodeWith(read.input, { board: { kind: "home" } }))).toBe(
      false,
    );
    expect(
      decodes(
        decodeWith(read.answer, {
          revision: 4,
          body: { kind: "markdown", markdown: "# Plan" },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(read.answer, {
          revision: -1,
          body: { kind: "html", html: "<p>x</p>" },
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(read.answer, { body: { kind: "html", html: "<p>x</p>" } }),
      ),
    ).toBe(false);
    expect("boards.pages" in PROCEDURES).toBe(false);
  });

  test("a setting is written by the person, and answers as every call does: done, or refused with why; no template is written over the wire", () => {
    const refused = {
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: "no such setting" },
    };
    const answer = PROCEDURES["settings.write"].answer;
    expect([
      decodes(
        decodeWith(answer, { kind: "done", done: { written: "gate.safety" } }),
      ),
      decodes(decodeWith(answer, refused)),
      decodes(decodeWith(answer, { written: "gate.safety" })),
    ]).toEqual([true, true, false]);
    expect(
      ["templates.list", "templates.write"].filter(
        (name) => name in PROCEDURES,
      ),
    ).toEqual([]);
  });

  test("a secret is replaced by its id and its words, never cleared with null but removed by its id alone, and both answer as every call does", () => {
    const secret = PROCEDURES["settings.secret"];
    expect(
      decodes(decodeWith(secret.input, { id: "hours.token", value: "words" })),
    ).toBe(true);
    expect(
      decodes(decodeWith(secret.input, { id: "hours.token", value: null })),
    ).toBe(false);
    expect(decodes(decodeWith(secret.input, { id: "hours.token" }))).toBe(
      false,
    );
    expect(
      decodes(decodeWith(secret.input, { id: "hours.token", value: 4 })),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(secret.input, {
          tendy: "t-home",
          id: "hours.token",
          value: "words",
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(secret.answer, {
          kind: "done",
          done: { kept: "hours.token" },
        }),
      ),
    ).toBe(true);
    const removing = PROCEDURES["settings.removeSecret"];
    expect([
      decodes(decodeWith(removing.input, { id: "hours.token" })),
      decodes(
        decodeWith(removing.input, { id: "hours.token", value: "words" }),
      ),
      decodes(decodeWith(removing.input, {})),
    ]).toEqual([true, false, false]);
    expect(
      decodes(
        decodeWith(removing.answer, {
          kind: "done",
          done: { removed: "hours.token" },
        }),
      ),
    ).toBe(true);
    expect(KEPT_NAMES.includes("settings.removeSecret" as KeptName)).toBe(
      false,
    );
  });

  test("a Tendy asks for secrets by a garden and their ids, and a set names a secret by the handle the person's answer gave, never by a value beside it; neither secrets.ask nor settings.secret is ever kept to be asked again", () => {
    const asking = PROCEDURES["secrets.ask"].input;
    const change = PROCEDURES["settings.change"].input;
    const decoded = decodeWith(change, {
      garden: "home",
      changes: [
        { id: "automations", value: "on", was: null },
        { id: "tickets.linear.token", secret: "secret-1" },
      ],
    });
    expect([
      decodes(
        decodeWith(asking, { garden: "home", ids: ["tickets.linear.token"] }),
      ),
      decodes(decodeWith(asking, { garden: "home" })),
    ]).toEqual([true, false]);
    expect(decoded.kind === "decoded" ? decoded.value.changes : null).toEqual([
      { id: "automations", value: "on", was: null },
      { id: "tickets.linear.token", secret: "secret-1" },
    ] as never);
    expect(
      decodes(
        decodeWith(change, {
          garden: "home",
          changes: [
            {
              id: "tickets.linear.token",
              secret: "secret-1",
              value: "lin-made-up",
            },
          ],
        }),
      ),
    ).toBe(false);
    expect([
      KEPT_NAMES.includes("secrets.ask" as KeptName),
      KEPT_NAMES.includes("settings.secret" as KeptName),
    ]).toEqual([false, false]);
  });

  test("a Tendy's hosting names the route it runs on, null when it never launched; a route's model is null when the program chooses its own", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const { runsOn: _, ...facts } = {
      ...HOSTED,
      programs: [
        { name: "claude-code", kind: "claude-code", shown: "Claude Code" },
      ],
    };
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          runsOn: { program: "claude-code", model: "opus", effort: "high" },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          runsOn: { program: "claude-code", model: null, effort: null },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(decodeWith(hosting, { ...facts, runsOn: null, programs: [] })),
    ).toBe(true);
    expect(
      decodes(decodeWith(hosting, { ...facts, model: null, effort: null })),
    ).toBe(false);
    expect(decodes(decodeWith(hosting, facts))).toBe(false);
  });

  test("a hosting from a daemon before usage readings reads as none, and its usage warning, once carried as the limit, reads as the one reading with no limit", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const { usage: _, ...before } = HOSTED;
    const read = (value: object) => {
      const decoded = decodeWith(hosting, value);
      return decoded.kind === "decoded"
        ? [decoded.value.limit, decoded.value.usage]
        : decoded.kind;
    };
    const warning = {
      window: "seven_day",
      utilization: 0.82,
      resets: "2026-10-30T11:20:00.000Z",
    };
    expect([
      read(before),
      read({ ...before, limit: { kind: "warning", ...warning } }),
    ]).toEqual([
      [null, []],
      [null, [warning]],
    ]);
  });

  test("the route a Tendy runs on names the account it stands on; one from a build before that said none reads as no account told", () => {
    const runsOnOf = (value: unknown): unknown => {
      const read = decodeWith(runsOn, value);
      return read.kind === "decoded" ? read.value : read.kind;
    };
    expect(
      runsOnOf({
        program: "claude-code",
        credential: { kind: "home", name: "seat one" },
        model: "opus",
        modelShown: "Opus 5.5",
        effort: "high",
      }),
    ).toEqual({
      program: "claude-code",
      credential: { kind: "home", name: "seat one" },
      model: "opus",
      modelShown: "Opus 5.5",
      effort: "high",
    });
    expect(
      runsOnOf({
        program: "claude-code",
        credential: { kind: "own" },
        model: null,
        modelShown: null,
        effort: null,
      }),
    ).toEqual({
      program: "claude-code",
      credential: { kind: "own" },
      model: null,
      modelShown: null,
      effort: null,
    });
    expect(
      runsOnOf({ program: "claude-code", model: "opus", effort: "high" }),
    ).toEqual({
      program: "claude-code",
      credential: null,
      model: "opus",
      modelShown: "opus",
      effort: "high",
    });
  });

  test("the route a Tendy runs on names its model as people read it; one from a build before that named none reads as the model's short name", () => {
    const runsOnOf = (value: unknown): unknown => {
      const read = decodeWith(runsOn, value);
      return read.kind === "decoded" ? read.value : read.kind;
    };
    const before = { program: "pi", credential: { kind: "own" }, effort: null };
    expect([
      runsOnOf({ ...before, model: "anthropic/claude-opus-5-5-20261101" }),
      runsOnOf({ ...before, model: null }),
      runsOnOf({ ...before, model: "opus", modelShown: 5 }),
    ]).toEqual([
      {
        ...before,
        model: "anthropic/claude-opus-5-5-20261101",
        modelShown: "claude-opus-5-5",
      },
      { ...before, model: null, modelShown: null },
      "refused",
    ]);
  });

  test("a Tendy's hosting lists its fallback steps in order, each with its program, account, model as people read it, and whether it runs now, is spent until a time, is free or runs elsewhere", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const { steps: _, ...facts } = HOSTED;
    const step = {
      program: "pi",
      credential: { kind: "home", name: "work" },
      model: "sonnet",
      modelShown: "Sonnet",
      effort: "high",
      state: "spent",
      frees: "2026-10-30T11:20:00.000Z",
    };
    const read = (steps: unknown): boolean =>
      decodes(decodeWith(hosting, { ...facts, steps }));
    expect([
      read([
        step,
        { ...step, state: "now", frees: null },
        { ...step, state: "free", frees: null },
        {
          ...step,
          state: "elsewhere",
          model: null,
          modelShown: null,
          effort: null,
          frees: null,
        },
      ]),
      read([{ ...step, state: "next" }]),
      read([{ ...step, credential: undefined }]),
      read(undefined),
    ]).toEqual([true, false, false, false]);
  });

  test("what may be picked carries each map's cards in order; one from a build before that sent none reads as no cards told, and one from a build before bans as none banned", () => {
    const picksOf = (value: unknown): unknown => {
      const read = decodeWith(PROCEDURES["tendies.picks"].answer, value);
      return read.kind === "decoded" ? read.value : read.kind;
    };
    const cards = [
      {
        program: "claude-code",
        credential: { kind: "home", name: "seat one" },
      },
      { program: "pi", credential: { kind: "own" } },
    ];
    expect(
      picksOf({
        entries: [],
        ladders: ["agents"],
        maps: [{ name: "agents", cards }],
        banned: ["lamp-large"],
      }),
    ).toEqual({
      entries: [],
      ladders: ["agents"],
      maps: [{ name: "agents", cards }],
      banned: ["lamp-large"],
    });
    expect(
      picksOf({
        entries: [],
        ladders: ["agents"],
        maps: [{ name: "agents", cards }],
      }),
    ).toEqual({
      entries: [],
      ladders: ["agents"],
      maps: [{ name: "agents", cards }],
      banned: [],
    });
    expect(picksOf({ entries: [], ladders: ["agents"] })).toEqual({
      entries: [],
      ladders: ["agents"],
      maps: [],
      banned: [],
    });
  });

  test("a Tendy's hosting lists the garden's programs, each by its name and its kind, and is refused without them", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const { programs: _, ...facts } = HOSTED;
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          programs: [
            { name: "claude", kind: "claude-code", shown: "Claude Code" },
            { name: "work-pi", kind: "pi", shown: "Pi" },
          ],
        }),
      ),
    ).toBe(true);
    expect(decodes(decodeWith(hosting, facts))).toBe(false);
    expect(
      decodes(
        decodeWith(hosting, { ...facts, programs: [{ name: "claude" }] }),
      ),
    ).toBe(false);
    expect(
      decodes(decodeWith(hosting, { ...facts, programKind: "claude-code" })),
    ).toBe(false);
  });

  test("a Tendy's hosting says whether its program steers and compacts, and the commands it lists, each named with its description or none", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const { can: _, commands: __, ...facts } = HOSTED;
    const can = { steer: true, compact: false };
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          can,
          commands: [
            {
              name: "reload",
              description: "Reload the extensions",
              kind: "command",
            },
            { name: "review", description: null, kind: "unsaid" },
          ],
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          can,
          commands: [{ name: "review", description: null }],
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(hosting, { ...facts, can: { steer: true }, commands: [] }),
      ),
    ).toBe(false);
    expect(decodes(decodeWith(hosting, { ...facts, commands: [] }))).toBe(
      false,
    );
    expect(decodes(decodeWith(hosting, { ...facts, can }))).toBe(false);
  });

  test("a program's command says whether it is a skill Tend gave it, a skill of its own, another command, or the program does not say", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const { commands: _, ...facts } = {
      ...HOSTED,
      can: { steer: true, compact: true },
    };
    const said = (kind: string) =>
      decodes(
        decodeWith(hosting, {
          ...facts,
          commands: [{ name: "skill:gardening", description: null, kind }],
        }),
      );
    expect(
      ["tendSkill", "ownSkill", "command", "unsaid", "skill"].map(said),
    ).toEqual([true, true, true, true, false]);
  });

  test("a Tendy's hosting carries its program's widgets, each above or below the box with its lines, and whether a turn of it was interrupted", () => {
    const hosting = PROCEDURES["tendies.hosting"].answer;
    const {
      widgets: _,
      continues: __,
      ...facts
    } = { ...HOSTED, can: { steer: true, compact: true } };
    const plan = {
      key: "plan",
      placement: "above",
      lines: ["Plan (2 steps)", "✓ read", "○ build"],
    };
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          widgets: [plan, { key: "clock", placement: "below", lines: [] }],
          continues: true,
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          widgets: [{ ...plan, placement: "aboveEditor" }],
          continues: false,
        }),
      ),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(hosting, {
          ...facts,
          widgets: [{ ...plan, lines: null }],
          continues: false,
        }),
      ),
    ).toBe(false);
    expect(decodes(decodeWith(hosting, { ...facts, widgets: [] }))).toBe(false);
    expect(decodes(decodeWith(hosting, { ...facts, continues: false }))).toBe(
      false,
    );
  });

  test("the person carries an interrupted turn on by the Tendy alone, answered by the daemon that runs it and refused with the link down", () => {
    const carried = PROCEDURES["tendies.continue"];
    expect(decodes(decodeWith(carried.input, { tendy: "t-1" }))).toBe(true);
    expect(
      decodes(decodeWith(carried.input, { tendy: "t-1", words: "go on" })),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(carried.answer, {
          kind: "done",
          done: { continued: "t-1" },
        }),
      ),
    ).toBe(true);
    expect([
      carried.addresses({ tendy: TendyId.spelled("t-1") }),
      carried.silent,
    ]).toEqual([{ kind: "tendy", tendy: TendyId.spelled("t-1") }, "refused"]);
  });

  test("nothing picks a supervisor: tendies.supervise is no procedure, and a Tendy's hosting carries no word of being supervised", () => {
    const facts = {
      displayName: "builder 1",
      alive: true,
      role: "builder",
      pinned: null,
      ladders: [],
      steps: [],
      worktree: false,
      runsOn: null,
      programs: [],
    };
    expect([
      "tendies.supervise" in PROCEDURES,
      decodes(
        decodeWith(PROCEDURES["tendies.hosting"].answer, {
          ...facts,
          supervised: true,
        }),
      ),
    ]).toEqual([false, false]);
  });

  test("the person stops a Tendy by the Tendy alone, and hears the words taken back, or why it was refused", () => {
    const stop = PROCEDURES["tendies.stop"];
    expect(decodes(decodeWith(stop.input, { tendy: "t-1" }))).toBe(true);
    expect(
      decodes(
        decodeWith(stop.answer, {
          kind: "stopped",
          withdrawn: [{ words: "and the honey", files: [] }],
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(stop.answer, {
          kind: "refused",
          refusal: { kind: { kind: "gone" }, why: "builder 1 has ended" },
        }),
      ),
    ).toBe(true);
    expect(decodes(decodeWith(stop.answer, { kind: "stopped" }))).toBe(false);
  });

  test("the person lets a stopped Tendy go on by the Tendy alone, and it answers as every call does", () => {
    const resume = PROCEDURES["tendies.resume"];
    expect(decodes(decodeWith(resume.input, { tendy: "t-1" }))).toBe(true);
    expect(
      decodes(
        decodeWith(resume.answer, { kind: "done", done: { resumed: "t-1" } }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(resume.answer, {
          kind: "refused",
          refusal: {
            kind: { kind: "unknown", closest: [] },
            why: "no Tendy t-1 is on the roster",
          },
        }),
      ),
    ).toBe(true);
  });

  test("what a Tendy was told is read by the Tendy alone, and answers its brief and the person's lines, or why it was refused", () => {
    const told = PROCEDURES["tendies.told"];
    expect(decodes(decodeWith(told.input, { tendy: "t-1" }))).toBe(true);
    expect(
      decodes(decodeWith(told.input, { tendy: "t-1", by: { kind: "tend" } })),
    ).toBe(false);
    expect(
      decodes(
        decodeWith(told.answer, {
          kind: "told",
          told: {
            brief: null,
            said: [
              {
                line: "stock the shelf",
                answered: null,
                at: "2026-11-16T09:00:00.000Z",
              },
            ],
          },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(
        decodeWith(told.answer, {
          kind: "refused",
          refusal: {
            kind: { kind: "gone" },
            why: "builder 1 has ended on devbox",
          },
        }),
      ),
    ).toBe(true);
    expect(
      decodes(decodeWith(told.answer, { kind: "told", told: { brief: null } })),
    ).toBe(false);
  });

  test("a Tendy takes another role by naming it", () => {
    const take = PROCEDURES["tendies.takeRole"].input;
    expect(decodes(decodeWith(take, { tendy: "t-1", role: "fixer" }))).toBe(
      true,
    );
    expect(
      decodes(decodeWith(take, { tendy: "t-1", role: "fixer", keep: true })),
    ).toBe(false);
  });
});

const fixture = async (name: string): Promise<unknown> =>
  JSON.parse(
    await Bun.file(new URL(`../fixtures/${name}.json`, import.meta.url)).text(),
  );

const addressOf = <N extends ProcedureName>(
  name: N,
  input: InputOf<N>,
): Addressing =>
  (PROCEDURES[name].addresses as (input: InputOf<N>) => Addressing)(input);

const DAEMON: Address = { kind: "daemon" };
const ROOT: Addressing = { kind: "root" };
const CALLER: Address = { kind: "caller" };
const tendy = (id: string): Address => ({ kind: "tendy", tendy: id as never });
const machine = (id: string): Address => ({ kind: "machine", machine: id });
const kept = (
  what: "ask" | "thread" | "run" | "check" | "capture",
  id: string,
): Address => ({ kind: "kept", what, id });

const ADDRESSED: Readonly<Record<ProcedureName, Addressing>> = {
  "settings.list": DAEMON,
  "settings.write": tendy("home"),
  "settings.read": tendy("home"),
  "settings.change": tendy("home"),
  "settings.carry": CALLER,
  "settings.withdraw": CALLER,
  "secrets.ask": tendy("home"),
  "secrets.signIn": CALLER,
  "settings.add": tendy("home"),
  "settings.listHere": DAEMON,
  "settings.writeHere": DAEMON,
  "settings.changeHere": DAEMON,
  "settings.secret": DAEMON,
  "settings.removeSecret": DAEMON,
  "palette.history": DAEMON,
  "palette.record": DAEMON,
  "updates.commit": DAEMON,
  "updates.port": DAEMON,
  "machines.links": DAEMON,
  "machines.held": CALLER,
  "machines.repositories": machine("mac"),
  "machines.press": DAEMON,
  "machines.hosts": DAEMON,
  "machines.signIn.begin": DAEMON,
  "machines.signIn.complete": DAEMON,
  "machines.signIn.status": DAEMON,
  "machines.signIn.cancel": DAEMON,
  "machines.signIn.underWay": DAEMON,
  "machines.programs": machine("mac"),
  "settings.listOn": machine("devbox"),
  "settings.writeOn": machine("devbox"),
  "settings.changeOn": machine("devbox"),
  "accounts.list": machine("mac"),
  "accounts.add": machine("mac"),
  "accounts.remove": machine("mac"),
  "accounts.schedule": machine("mac"),
  "accounts.signIn.begin": machine("mac"),
  "accounts.signIn.complete": machine("mac"),
  "accounts.signIn.status": machine("mac"),
  "accounts.signIn.cancel": machine("mac"),
  "mcpProxy.list": machine("mac"),
  "mcpProxy.tools": machine("mac"),
  "mcpProxy.signIn.begin": machine("mac"),
  "mcpProxy.signIn.complete": machine("mac"),
  "mcpProxy.signOut": machine("mac"),
  "mcpProxy.client.keep": machine("mac"),
  "overlay.glance": DAEMON,
  "overlay.tell": DAEMON,
  "overlay.speak": DAEMON,
  "overlay.allow": DAEMON,
  "overlay.listen": DAEMON,
  "overlay.heard": DAEMON,
  "overlay.here": DAEMON,
  "overlay.there": DAEMON,
  "overlay.screen": ROOT,
  "overlay.forget": ROOT,
  "tendies.homeOnHaiku": ROOT,
  "tendies.putHomeOnHaiku": ROOT,
  "overlay.look": { kind: "machine", machine: "local" },
  "overlay.say": ROOT,
  "phone.say": ROOT,
  "phone.do": ROOT,
  "phone.errands": ROOT,
  "phone.errandEnded": ROOT,
  "code.draft": tendy("t-builder-1"),
  "code.review": DAEMON,
  "code.decide": DAEMON,
  "code.yours": machine("mac"),
  "plugins.look": DAEMON,
  "plugins.press": DAEMON,
  "phone.state": machine("mac"),
  "phone.pair": machine("mac"),
  "phone.devices": machine("mac"),
  "phone.revoke": machine("mac"),
  "phone.rekey": machine("mac"),
  "phone.approve": machine("mac"),
  "phone.decline": machine("mac"),
  "phone.push": DAEMON,
  "person.activity": DAEMON,
  "shares.receive": ROOT,
  "shares.begin": ROOT,
  "shares.append": ROOT,
  "shares.complete": ROOT,
  "shares.stop": ROOT,
  "shares.media": ROOT,
  "phone.unpair": DAEMON,
  "stored.read": DAEMON,
  "stored.write": DAEMON,
  "stored.next": DAEMON,
  "folders.list": machine("mac"),
  "folders.look": machine("mac"),
  "memory.configure": machine("mac"),
  "boards.saveFilter": ROOT,
  "boards.filter": tendy("t-quiet-heron"),
  "boards.drawn": tendy("t-quiet-heron"),
  "boards.presence": ROOT,
  "boards.look": ROOT,
  "boards.captureListen": ROOT,
  "boards.captureAnswer": kept("capture", "cap-1"),
  "boards.page": tendy("t-quiet-heron"),
  "boards.phonePage": tendy("t-quiet-heron"),
  "boards.pageFile": tendy("t-quiet-heron"),
  "boards.press": ROOT,
  "boards.tell": ROOT,
  "boards.again": ROOT,
  "words.find": tendy("home"),
  "words.open": tendy("home"),
  "words.press": tendy("home"),
  "gardens.press": tendy("t-quiet-heron"),
  "boards.fields": ROOT,
  "boards.view": tendy("home"),
  "boards.propose": ROOT,
  "boards.drop": ROOT,
  "boards.keep": ROOT,
  "boards.erase": tendy("t-quiet-heron"),
  "boards.layout": tendy("t-quiet-heron"),
  "boards.place": tendy("t-quiet-heron"),
  "boards.discard": ROOT,
  "boards.lock": ROOT,
  "roles.list": DAEMON,
  "roles.words": DAEMON,
  "tendies.list": DAEMON,
  "tendies.archived": DAEMON,
  "tendies.restore": tendy("t-builder-1"),
  "tendies.forget": tendy("t-builder-1"),
  "tendies.unstall": tendy("t-builder-1"),
  "tendies.start": machine("mac"),
  "tendies.startHome": machine("mac"),
  "tendies.moveHome": ROOT,
  "tendies.stopMove": ROOT,
  "tendies.claimHome": DAEMON,
  "tendies.end": tendy("t-builder-1"),
  "tendies.say": tendy("t-builder-1"),
  "tendies.draft": tendy("t-builder-1"),
  "tendies.keepDraft": tendy("t-builder-1"),
  "tendies.heldDraft": tendy("t-builder-1"),
  "tendies.replaceDraft": tendy("t-builder-1"),
  "tendies.sent": tendy("t-builder-1"),
  "tendies.transcript": tendy("t-builder-1"),
  "tendies.find": tendy("t-builder-1"),
  "tendies.whole": tendy("t-builder-1"),
  "tendies.above": tendy("t-builder-1"),
  "tendies.takeRole": tendy("t-builder-1"),
  "tendies.rename": tendy("t-builder-1"),
  "tendies.move": tendy("t-builder-1"),
  "tendies.answerMove": tendy("t-builder-1"),
  "tendies.order": tendy("t-builder-1"),
  "tendies.snooze": tendy("t-builder-1"),
  "tendies.startOver": tendy("t-builder-1"),
  "tendies.bringBack": tendy("t-builder-1"),
  "tendies.goBack": tendy("t-builder-1"),
  "tendies.pin": tendy("t-juniper"),
  "tendies.unpin": tendy("t-juniper"),
  "tendies.stop": tendy("t-quiet-heron"),
  "tendies.withdraw": tendy("t-quiet-heron"),
  "tendies.steer": tendy("t-quiet-heron"),
  "tendies.compact": tendy("t-quiet-heron"),
  "tendies.resume": tendy("t-quiet-heron"),
  "tendies.continue": tendy("t-quiet-heron"),
  "tendies.state": tendy("t-quiet-heron"),
  "tendies.told": tendy("t-quiet-heron"),
  "tendies.landed": tendy("t-quiet-heron"),
  "tendies.hosting": tendy("t-quiet-heron"),
  "tendies.picks": machine("mac"),
  "tendy.options": tendy("t-quiet-heron"),
  "tendy.pick": tendy("t-quiet-heron"),
  "models.startsOn": machine("mac"),
  "models.askAgain": machine("mac"),
  "tendies.holdings": tendy("t-quiet-heron"),
  "tendies.settings": tendy("t-quiet-heron"),
  "tendies.carried": tendy("t-quiet-heron"),
  "tendies.starts": tendy("t-quiet-heron"),
  "tendies.storage": DAEMON,
  "reports.kept": DAEMON,
  "asks.list": DAEMON,
  "asks.answer": kept("ask", "ask-7"),
  "asks.answeredFrom": kept("ask", "ask-7"),
  "asks.dismiss": kept("ask", "ask-7"),
  "asks.undo": kept("ask", "ask-7"),
  "refusals.list": DAEMON,
  "refusals.dismiss": kept("check", "check-31"),
  "files.write": tendy("t-quiet-heron"),
  "files.begin": tendy("t-quiet-heron"),
  "files.append": tendy("t-quiet-heron"),
  "files.complete": tendy("t-quiet-heron"),
  "files.stop": tendy("t-quiet-heron"),
  "files.discard": tendy("t-quiet-heron"),
  "files.given": machine("devbox"),
  "files.read": machine("devbox"),
  "downloads.list": DAEMON,
  "downloads.retry": DAEMON,
  "downloads.again": DAEMON,
  "runs.list": DAEMON,
  "runs.cancel": kept("run", "run-4"),
  "workflows.run": DAEMON,
  "workflows.view": kept("run", "run-4"),
  "comments.send": tendy("t-quiet-heron"),
  "comments.reply": kept("thread", "t-1"),
  "comments.resolve": kept("thread", "t-1"),
  "comments.delete": kept("thread", "t-1"),
  "comments.clear": tendy("t-quiet-heron"),
  "tools.call": CALLER,
  "tools.run": machine("mac"),
  "gate.judge": CALLER,
  "tools.published": DAEMON,
  "daemon.report": machine("mac"),
  "resources.read": machine("mac"),
  "resources.press": machine("mac"),
  "worktrees.giveUp": machine("mac"),
  "worktrees.saved": machine("mac"),
  "worktrees.drop": machine("mac"),
  "mail.deliver": tendy("t-quiet-heron"),
  "waiting.drop": DAEMON,
  "terminals.open": tendy("t-builder-1"),
  "terminals.read": tendy("t-builder-1"),
  "terminals.write": tendy("t-builder-1"),
  "terminals.resize": tendy("t-builder-1"),
  "terminals.close": tendy("t-builder-1"),
  "models.recents": DAEMON,
  "models.recent": DAEMON,
};

describe("what each procedure addresses", () => {
  test("every procedure, given its fixture input, addresses one Tendy, the root Tendy, one machine, the caller, a thing a daemon keeps, or the daemon it is asked of", async () => {
    const inputs = (await fixture("procedure-inputs")) as Record<
      string,
      unknown
    >;
    const names = Object.keys(PROCEDURES) as ProcedureName[];
    expect(Object.keys(ADDRESSED).sort()).toEqual([...names].sort());
    const read = names.map((name) => {
      const input = decodeWith(PROCEDURES[name].input as never, inputs[name]);
      return [
        name,
        input.kind === "decoded"
          ? addressOf(name, input.value as never)
          : input,
      ] as const;
    });
    expect(read).toEqual(names.map((name) => [name, ADDRESSED[name]] as const));
  });

  test("a board subject that names a Tendy addresses that Tendy; Home's board addresses the root Tendy, wherever it runs; one that names no board addresses the daemon", () => {
    const subjects: readonly Subject[] = [
      { kind: "tendy", tendy: TendyId.spelled("t-moss") },
      { kind: "home" },
      { kind: "settings" },
      { kind: "archive" },
    ];
    expect(
      subjects.map((board) =>
        addressOf("boards.press", {
          board,
          region: "canvas" as never,
          at: 0,
          label: "Approve",
          tool: "plan.approve",
          input: null,
        }),
      ),
    ).toEqual([tendy("t-moss"), ROOT, DAEMON, DAEMON]);
    expect(
      subjects.map((board) => addressOf("boards.lock", { board })),
    ).toEqual([tendy("t-moss"), ROOT, DAEMON, DAEMON]);
  });
});

describe("mail is a procedure of the table", () => {
  const deliver = PROCEDURES["mail.deliver"];
  const letter = {
    to: "t-moss",
    from: "Fern",
    body: "The shelf is ready.",
    key: "k-1",
    about: { kind: "nothing" },
  };

  test("a letter names its recipient by id, its sender's words, the body and the key its caller gave or none, and it addresses the recipient", () => {
    const read = [letter, { ...letter, key: null }].map((one) =>
      decodeWith(deliver.input, one),
    );
    expect(read).toEqual([
      { kind: "decoded", value: letter as never },
      { kind: "decoded", value: { ...letter, key: null } as never },
    ]);
    expect(
      read.map(
        (one) => one.kind === "decoded" && addressOf("mail.deliver", one.value),
      ),
    ).toEqual([tendy("t-moss"), tendy("t-moss")]);
  });

  test("a letter that leaves its key out, or one that states a hand or who sent it, is refused: the key is stated even when it is none, the hand is the call's own, and the daemon that delivers it writes the sender's words", () => {
    const { key: _key, ...keyless } = letter;
    const stating = [
      { ...letter, from: { kind: "tend" } },
      { ...letter, sender: "Tend" },
    ];
    expect(
      [keyless, ...stating].map((one) => decodeWith(deliver.input, one).kind),
    ).toEqual(["refused", "refused", "refused"]);
  });

  test("its answer is an answer: done, queued or refused", () => {
    const answers = [
      { kind: "done", done: { mailed: "t-moss" } },
      {
        kind: "queued",
        condition: {
          waitsFor: "t-moss to have a run on devbox",
          on: { kind: "tendy" },
        },
      },
      {
        kind: "refused",
        refusal: { kind: { kind: "gone" }, why: "t-moss has ended" },
      },
    ];
    expect(answers.map((one) => decodeWith(deliver.answer, one).kind)).toEqual([
      "decoded",
      "decoded",
      "decoded",
    ]);
  });
});

describe("what a link that gives no answer means", () => {
  const names = Object.keys(PROCEDURES) as ProcedureName[];
  const KEPT: readonly KeptName[] = [
    "settings.write",
    "overlay.say",
    "phone.say",
    "boards.propose",
    "boards.drop",
    "boards.keep",
    "tendies.end",
    "tendies.say",
    "tendies.takeRole",
    "tendies.rename",
    "tendies.move",
    "tendies.answerMove",
    "tendies.order",
    "tendies.snooze",
    "tendies.pin",
    "tendies.unpin",
    "asks.answer",
    "asks.dismiss",
    "comments.send",
    "comments.reply",
    "comments.resolve",
    "comments.delete",
    "comments.clear",
    "mail.deliver",
  ];

  test("every entry says refused or kept, and the twenty that change something on a Tendy and can wait say kept, in the order of the table: a kept call is asked again under the id it was first sent under and the daemon that receives it applies it once per id", () => {
    const said = names.map((name) => [name, PROCEDURES[name].silent] as const);
    expect(
      said.filter(([, silent]) => silent !== "refused" && silent !== "kept"),
    ).toEqual([]);
    expect(
      said.filter(([, silent]) => silent === "kept").map(([name]) => name),
    ).toEqual([...KEPT]);
    expect(KEPT_NAMES).toEqual(KEPT);
  });

  test("what acts on the turn that runs now, wipes a conversation, starts a Tendy or Home, restores or forgets, or drops what waits, is refused with the link down", () => {
    const refusedOnes: readonly ProcedureName[] = [
      "tendies.stop",
      "tendies.withdraw",
      "tendies.steer",
      "tendies.compact",
      "tendies.resume",
      "tendies.continue",
      "tendies.startOver",
      "tendies.bringBack",
      "tendies.goBack",
      "tendies.start",
      "tendies.startHome",
      "tendies.restore",
      "tendies.forget",
      "tendies.unstall",
      "waiting.drop",
    ];
    expect(refusedOnes.map((name) => [name, PROCEDURES[name].silent])).toEqual(
      refusedOnes.map((name) => [name, "refused"]),
    );
  });

  test("a press that judges what is proposed at the moment it lands, and names none of it, is refused with the link down: asked again later it would take proposals the person never saw", () => {
    const judging: readonly ProcedureName[] = ["boards.discard", "boards.lock"];
    expect(judging.map((name) => [name, PROCEDURES[name].silent])).toEqual(
      judging.map((name) => [name, "refused"]),
    );
  });
});

describe("what a call changes, by what the next call reads", () => {
  const names = Object.keys(PROCEDURES) as ProcedureName[];
  const changing = (changes: Changes): readonly ProcedureName[] =>
    names.filter((name) => PROCEDURES[name].changes === changes);

  test("what changes nothing the next call reads is named here, so nothing joins it unseen, and only a toolkit's tool changes what that tool does", () => {
    expect([
      changing("nothingTheNextCallReads"),
      changing("asItsTool"),
    ]).toEqual([
      [
        "accounts.signIn.begin",
        "accounts.signIn.cancel",
        "mcpProxy.signIn.begin",
        "mcpProxy.signIn.complete",
        "mcpProxy.signOut",
        "mcpProxy.client.keep",
        "overlay.screen",
        "overlay.forget",
        "overlay.say",
        "phone.pair",
        "phone.revoke",
        "phone.rekey",
        "phone.approve",
        "phone.decline",
        "phone.say",
        "phone.errandEnded",
        "shares.begin",
        "shares.append",
        "shares.complete",
        "shares.stop",
        "boards.saveFilter",
        "boards.tell",
        "boards.again",
        "gardens.press",
        "boards.view",
        "boards.propose",
        "boards.drop",
        "boards.keep",
        "boards.erase",
        "boards.layout",
        "boards.place",
        "boards.discard",
        "boards.lock",
        "tendies.unstall",
        "tendies.say",
        "tendies.keepDraft",
        "tendies.replaceDraft",
        "tendies.order",
        "tendies.startOver",
        "tendies.bringBack",
        "tendies.goBack",
        "tendy.pick",
        "tendies.pin",
        "tendies.unpin",
        "tendies.stop",
        "tendies.withdraw",
        "tendies.steer",
        "tendies.compact",
        "tendies.resume",
        "tendies.continue",
        "asks.answeredFrom",
        "files.write",
        "files.begin",
        "files.append",
        "files.complete",
        "files.stop",
        "files.discard",
        "comments.send",
        "comments.reply",
        "comments.resolve",
        "comments.delete",
        "comments.clear",
        "mail.deliver",
        "terminals.open",
        "terminals.write",
        "terminals.resize",
        "terminals.close",
      ],
      ["tools.run"],
    ]);
  });

  test("an answer can rename, snooze or delete a Tendy, and a dismissal closes an ask a save is decided by, so the next call reads both", () => {
    expect([
      PROCEDURES["asks.answer"].changes,
      PROCEDURES["asks.dismiss"].changes,
    ]).toEqual(["whatTheNextCallReads", "whatTheNextCallReads"]);
  });

  test("a tool changes nothing exactly when it says it only reads", () => {
    const tools: Readonly<Record<string, { readonly tool: ToolOf | null }>> =
      PROCEDURES;
    expect(
      names.filter((name) => {
        const tool = tools[name]!.tool;
        return (
          tool !== null &&
          tool.onlyReads !== (PROCEDURES[name].changes === "nothing")
        );
      }),
    ).toEqual([]);
  });
});

describe("a call that waits is dropped by its id", () => {
  const drop = PROCEDURES["waiting.drop"];

  test("it names the call by the id it waits under, and nothing else", () => {
    expect(decodeWith(drop.input, { id: "call-7" })).toEqual({
      kind: "decoded",
      value: { id: "call-7" },
    });
    expect([
      decodeWith(drop.input, {}).kind,
      decodeWith(drop.input, { id: "call-7", machine: "devbox" }).kind,
    ]).toEqual(["refused", "refused"]);
  });

  test("it answers as every call does: done, or refused with why", () => {
    const answers = [
      { kind: "done", done: { dropped: "call-7" } },
      {
        kind: "refused",
        refusal: {
          kind: { kind: "unknown", closest: [] },
          why: "no call waits under call-7",
        },
      },
    ];
    expect(answers.map((one) => decodeWith(drop.answer, one).kind)).toEqual([
      "decoded",
      "decoded",
    ]);
  });
});

describe("what a call addresses reads back as it was written", () => {
  test("each kind of address decodes, and one of no kind the table gives is refused", () => {
    const written: readonly Address[] = [
      DAEMON,
      CALLER,
      tendy("t-moss"),
      machine("devbox"),
      kept("thread", "th-1"),
    ];
    expect(written.map((one) => decodeWith(about, one))).toEqual(
      written.map((one) => ({ kind: "decoded", value: one })),
    );
    expect([
      decodeWith(about, { kind: "garden", garden: "x" }).kind,
      decodeWith(about, { kind: "kept", what: "letter", id: "x" }).kind,
    ]).toEqual(["refused", "refused"]);
  });
});

describe("a press the window sends", () => {
  test("names which press of which region it is, with the tool and input the window drew for it; one naming only an action id, as before, is not read", () => {
    const sent = {
      board: { kind: "tendy", tendy: "t-moss" },
      region: "canvas",
      at: 2,
      label: "Approve",
      tool: "plan.approve",
      input: { plan: "p-1" },
    };
    expect(decodeWith(PROCEDURES["boards.press"].input, sent)).toEqual({
      kind: "decoded",
      value: sent as never,
    });
    expect([
      decodeWith(PROCEDURES["boards.press"].input, {
        board: { kind: "home" },
        action: "plan.approve",
        input: null,
      }).kind,
      decodeWith(PROCEDURES["boards.press"].input, { ...sent, at: -1 }).kind,
    ]).toEqual(["refused", "refused"]);
  });
});

describe("what the window reads of a press's open fields", () => {
  test("asks the daemon that hosts the board which fields a tool takes, and reads each field's name, whether it is needed, its words and what it takes", () => {
    const asked = {
      board: { kind: "tendy", tendy: "t-moss" },
      tool: "pr.merge",
    };
    const fields = [
      {
        name: "method",
        required: true,
        says: "How to merge.",
        takes: { kind: "choice", of: ["squash", "rebase"] },
      },
      { name: "note", required: false, says: null, takes: { kind: "text" } },
      { name: "count", required: true, says: null, takes: { kind: "number" } },
      { name: "draft", required: true, says: null, takes: { kind: "toggle" } },
      { name: "labels", required: false, says: null, takes: { kind: "json" } },
    ];
    expect([
      decodeWith(PROCEDURES["boards.fields"].input, asked),
      addressOf("boards.fields", asked as never),
    ]).toEqual([{ kind: "decoded", value: asked as never }, tendy("t-moss")]);
    expect([
      decodeWith(PROCEDURES["boards.fields"].answer, fields),
      decodeWith(PROCEDURES["boards.fields"].answer, null),
    ]).toEqual([
      { kind: "decoded", value: fields as never },
      { kind: "decoded", value: null },
    ]);
  });
});

describe("where a call in the person's hand counts from", () => {
  const names = Object.keys(PROCEDURES) as ProcedureName[];

  test("what changes something and is taken from any machine in some hand is named here by what it does, so nothing joins or leaves it unseen; everything else that changes something counts only from the machine they sit at", () => {
    const taken: Record<string, ProcedureName[]> = {};
    for (const name of names) {
      const { changes, personAt } = PROCEDURES[name];
      if (changes !== "nothing" && personAt !== "theirMachine")
        (taken[personAt] ??= []).push(name);
    }
    expect(taken).toEqual({
      judgedWhereItLands: [
        "settings.write",
        "settings.change",
        "settings.add",
        "phone.do",
        "tendies.end",
        "tendies.move",
        "tendies.answerMove",
        "tendies.withdraw",
        "asks.answer",
        "asks.dismiss",
      ],
      arranges: [
        "boards.saveFilter",
        "boards.look",
        "boards.view",
        "boards.place",
        "tendies.rename",
        "tendies.order",
      ],
      stopsOrResumes: [
        "tendies.unstall",
        "tendies.snooze",
        "tendies.stop",
        "tendies.compact",
        "tendies.resume",
        "tendies.continue",
      ],
      talks: [
        "tendies.say",
        "tendies.keepDraft",
        "tendies.replaceDraft",
        "tendies.steer",
        "asks.answeredFrom",
        "asks.undo",
        "files.write",
        "files.begin",
        "files.append",
        "files.complete",
        "comments.send",
        "comments.reply",
      ],
      removes: [
        "boards.drop",
        "boards.erase",
        "boards.discard",
        "files.stop",
        "files.discard",
        "comments.resolve",
        "comments.delete",
        "comments.clear",
      ],
      mailsATendy: ["mail.deliver"],
      runsAToolkitsTool: ["tools.run"],
      startsATendyHere: ["tendies.start"],
      picksWhatIsOffered: [
        "tendy.pick",
        "tendies.pin",
        "tendies.unpin",
        "models.askAgain",
      ],
    });
  });

  test("the person's own hand counts only from the machine they sit at for what another hand still reaches", () => {
    expect(OTHER_HANDS_AS.map((one) => onlyWhereTheySit(one))).toEqual(
      OTHER_HANDS_AS.map(() => true),
    );
    expect(
      (["talks", "removes", "anyMachine"] as const).map(onlyWhereTheySit),
    ).toEqual([false, false, false]);
  });

  test("what only reads is taken from any machine, but for what is said, shown or typed where they sit", () => {
    expect(
      names.filter(
        (name) =>
          PROCEDURES[name].changes === "nothing" &&
          PROCEDURES[name].personAt === "theirMachine",
      ),
    ).toEqual([
      "overlay.glance",
      "overlay.heard",
      "overlay.there",
      "phone.state",
      "phone.errands",
      "words.open",
      "terminals.read",
    ]);
  });
});
