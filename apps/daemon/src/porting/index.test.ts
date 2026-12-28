import { describe, expect, test } from "bun:test";

import { BuildId } from "../../../../packages/protocol/src/index";
import type { Broken, CodeChecked } from "../prepare/code";
import {
  portFolder,
  portSubject,
  type AgentEnded,
  type FolderState,
  type PortCall,
  type PortParts,
  type Problem,
  type Stood,
} from "./index";

const FOLDER = "/home/someone/gardens";
const BUILD = BuildId.spelled("0.0.14+0123456789ab");
const SDK =
  "/home/someone/tend/installs/staged/0.0.14+0123456789ab/Tend.app/Contents/Resources/code";

const TROUBLE: Broken = {
  file: "toolkits/orchard/index.ts",
  count: 2,
  first: {
    file: "toolkits/orchard/index.ts",
    at: "12:5",
    code: "TS2353",
    message:
      "Object literal may only specify known properties, and 'field' does not exist in type 'Trouble'.",
  },
};
const START: Broken = {
  file: "roles/orchard.ts",
  count: 1,
  first: {
    file: "roles/orchard.ts",
    at: "4:3",
    code: "TS2353",
    message:
      "Object literal may only specify known properties, and 'repository' does not exist in type 'StartAsked'.",
  },
};

type Folder = {
  tree: string;
  committed: { subject: string; files: readonly string[] }[];
  changed: string[];
  repository: boolean;
  held: string;
};

type Run = {
  readonly parts: PortParts;
  readonly folder: Folder;
  readonly briefs: string[];
  readonly calls: PortCall[];
  readonly asked: (Problem | null)[];
};

const START_TREE = "tree-1";

const run = (
  checks: readonly (CodeChecked | ((folder: Folder) => CodeChecked))[],
  agent: (folder: Folder) => AgentEnded,
  given: Partial<Folder> = {},
  stood: Stood | null = null,
): Run => {
  const folder: Folder = {
    tree: START_TREE,
    committed: [],
    changed: [],
    repository: true,
    held: "",
    ...given,
  };
  const left = [...checks];
  const briefs: string[] = [];
  const calls: PortCall[] = [];
  const asked: (Problem | null)[] = [];
  const state = (): FolderState =>
    folder.repository
      ? {
          kind: "repository",
          tree: folder.tree,
          changed: [...folder.changed],
        }
      : { kind: "not-a-repository", why: `${FOLDER} is not a git repository` };
  const contents = (files: readonly string[]): string =>
    `${files.join()}: ${folder.held}`;
  let agentLeft = contents(folder.changed);
  let agentGiven: readonly string[] = [TROUBLE.file];
  const parts: PortParts = {
    folder: FOLDER,
    build: BUILD,
    candidateSdk: SDK,
    check: async () => {
      const next = left.shift() ?? {
        kind: "unknown",
        why: "checked more often than the test expected",
      };
      return typeof next === "function" ? next(folder) : next;
    },
    sdkChange: async () =>
      "-  readonly field?: string\n-  readonly repository?: string",
    state: async () => state(),
    contents: async (files) => contents(files),
    left: () => agentLeft,
    given: () => agentGiven,
    port: async (brief, files) => {
      briefs.push(brief);
      agentGiven = files;
      const ended = agent(folder);
      agentLeft = contents(folder.changed);
      return ended;
    },
    commit: async (subject, files) => {
      folder.committed.push({ subject, files });
      folder.changed = [];
      return { kind: "committed", commit: "abc1234" };
    },
    ask: async (call, problem) => {
      calls.push(call);
      asked.push(problem);
    },
    stood: async () => stood,
  };
  return { parts, folder, briefs, calls, asked };
};

const breaks = (broken: readonly Broken[]): CodeChecked => ({
  kind: "breaks",
  broken,
  under: { kind: "compared" },
});

const edits =
  (files: readonly string[]) =>
  (folder: Folder): AgentEnded => {
    folder.changed.push(...files);
    return { kind: "ended" };
  };

describe("a local agent ports the person's folder to the candidate SDK", () => {
  test("a break the agent fixes is committed as the person's own change, and the update may go on", async () => {
    const { parts, folder, briefs, calls } = run(
      [breaks([TROUBLE, START]), { kind: "fits" }],
      edits([TROUBLE.file, START.file]),
    );
    expect(await portFolder(parts, null)).toEqual({
      kind: "ported",
      commit: "abc1234",
      changed: [TROUBLE.file, START.file],
    });
    expect(folder.committed).toEqual([
      { subject: portSubject(BUILD), files: [TROUBLE.file, START.file] },
    ]);
    expect(folder.changed).toEqual([]);
    expect(calls).toEqual([]);
    expect(briefs).toHaveLength(1);
    for (const words of [
      SDK,
      TROUBLE.file,
      START.file,
      "'field' does not exist",
      "readonly repository?: string",
    ])
      expect(briefs[0]).toContain(words);
  });

  test("a file that changed beside the ones the agent was given holds back the whole commit, and the call names it", async () => {
    const { parts, folder, calls } = run(
      [breaks([TROUBLE]), { kind: "fits" }],
      edits(["secret.env", TROUBLE.file]),
    );
    expect((await portFolder(parts, null)).kind).toBe("asked");
    expect(folder.committed).toEqual([]);
    expect(calls).toMatchObject([
      {
        left: {
          kind: "folder",
          why: expect.stringContaining("secret.env changed too"),
          still: null,
        },
        changed: ["secret.env", TROUBLE.file],
      },
    ]);
  });

  test("files that change while Tend checks what the agent left are not committed, and the call says why", async () => {
    const { parts, folder, calls } = run(
      [
        breaks([TROUBLE]),
        (one) => {
          one.held = "my half-done idea";
          return { kind: "fits" };
        },
      ],
      edits([TROUBLE.file]),
    );
    expect((await portFolder(parts, null)).kind).toBe("asked");
    expect(folder.committed).toEqual([]);
    expect(calls).toEqual([
      {
        folder: FOLDER,
        build: BUILD,
        left: {
          kind: "folder",
          why: "files there have changed since Tend last looked, so it cannot tell your edits from the agent's",
          still: { kind: "unknown", why: "its files changed during the check" },
        },
        changed: [TROUBLE.file],
      },
    ]);
  });

  test("files that changed between the agent's end and the check are not committed either, and the call says that they fit", async () => {
    const { parts, folder, calls } = run([{ kind: "fits" }], edits([]), {
      changed: [TROUBLE.file],
    });
    folder.held = "my half-done idea";
    expect((await portFolder(parts, { kind: "ended" })).kind).toBe("asked");
    expect(folder.committed).toEqual([]);
    expect(calls[0]!.left).toEqual({
      kind: "folder",
      why: "files there have changed since Tend last looked, so it cannot tell your edits from the agent's",
      still: null,
    });
  });

  test("a break the agent cannot fix asks the person with what is left, and leaves its edits uncommitted for review", async () => {
    const { parts, folder, calls } = run(
      [breaks([TROUBLE, START]), breaks([START])],
      edits([TROUBLE.file]),
    );
    const ported = await portFolder(parts, null);
    const call: PortCall = {
      folder: FOLDER,
      build: BUILD,
      left: { kind: "broken", broken: [START] },
      changed: [TROUBLE.file],
    };
    expect(ported).toEqual({ kind: "asked", call });
    expect(calls).toEqual([call]);
    expect(folder.committed).toEqual([]);
    expect(folder.changed).toEqual([TROUBLE.file]);
  });

  test("an agent that fails asks the person once, with the agent's reason and the errors left, and does not try again", async () => {
    const { parts, briefs, calls } = run(
      [breaks([TROUBLE, START]), breaks([START])],
      (folder) => {
        folder.changed.push(TROUBLE.file);
        return {
          kind: "failed",
          why: "it left no result within 20 minutes",
        };
      },
    );
    expect(await portFolder(parts, null)).toEqual({
      kind: "asked",
      call: {
        folder: FOLDER,
        build: BUILD,
        left: {
          kind: "agent",
          why: "it left no result within 20 minutes",
          still: { kind: "broken", broken: [START] },
        },
        changed: [TROUBLE.file],
      },
    });
    expect(briefs).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });

  test("an agent that ends without a result but leaves a folder that fits has ported it", async () => {
    const { parts, folder, calls } = run(
      [breaks([TROUBLE]), { kind: "fits" }],
      (one) => {
        one.changed.push(TROUBLE.file);
        return {
          kind: "failed",
          why: "it left no result within 20 minutes",
        };
      },
    );
    expect(await portFolder(parts, null)).toEqual({
      kind: "ported",
      commit: "abc1234",
      changed: [TROUBLE.file],
    });
    expect(folder.committed).toHaveLength(1);
    expect(calls).toEqual([]);
  });

  test("a folder with uncommitted edits is not handed to the agent: the person is asked first, with the errors", async () => {
    const { parts, folder, briefs, calls } = run(
      [breaks([TROUBLE])],
      edits([TROUBLE.file]),
      { changed: ["notes.md"] },
    );
    const ported = await portFolder(parts, null);
    expect(ported.kind).toBe("asked");
    expect(briefs).toEqual([]);
    expect(folder.committed).toEqual([]);
    expect(calls[0]!.left).toEqual({
      kind: "folder",
      why: `${FOLDER} has changes that are not committed (notes.md), and a port would mix with them: commit or set them aside first`,
      still: { kind: "broken", broken: [TROUBLE] },
    });
  });

  test("a folder that is not a repository is never edited: the person is asked with the errors and why it is left alone", async () => {
    const { parts, briefs, calls } = run(
      [breaks([TROUBLE, START])],
      edits([TROUBLE.file]),
      { repository: false },
    );
    expect((await portFolder(parts, null)).kind).toBe("asked");
    expect(briefs).toEqual([]);
    expect(calls[0]!.left).toEqual({
      kind: "folder",
      why: `${FOLDER} is not a git repository`,
      still: { kind: "broken", broken: [TROUBLE, START] },
    });
  });

  test("a call that already stands for this very problem is kept, and no agent starts", async () => {
    const { parts, briefs, calls } = run(
      [breaks([TROUBLE])],
      edits([TROUBLE.file]),
      {},
      {
        said: "Tend could not port it.",
        worked: true,
        errors: "same",
      },
    );
    expect(await portFolder(parts, null)).toEqual({
      kind: "standing",
      said: "Tend could not port it.",
    });
    expect(briefs).toEqual([]);
    expect(calls).toEqual([]);
  });

  test("what a call stands for is the folder as the round leaves it: its commit, its edits and its errors", async () => {
    const { parts, asked } = run(
      [breaks([TROUBLE, START]), breaks([START])],
      edits([TROUBLE.file]),
    );
    await portFolder(parts, null);
    expect(asked).toEqual([
      {
        state: {
          kind: "repository",
          tree: START_TREE,
          changed: [TROUBLE.file],
        },
        errors: [START],
        worked: true,
      },
    ]);
  });

  const UNSURE: CodeChecked = {
    kind: "breaks",
    broken: [TROUBLE, START],
    under: { kind: "unknown", why: "the running SDK does not read" },
  };

  test("a check that cannot tell what is new under this SDK keeps no errors to compare a later one with", async () => {
    const { parts, asked } = run(
      [breaks([TROUBLE]), UNSURE, UNSURE],
      edits([]),
    );
    await portFolder(parts, null);
    expect(asked[0]).toMatchObject({ errors: null, worked: true });
  });

  test("a check after the agent that cannot tell is run once more before anyone is asked, and its edits are committed when they fit", async () => {
    for (const unsure of [
      UNSURE,
      { kind: "unknown", why: "tsc did not finish within 3 minutes" } as const,
    ]) {
      const { parts, folder, calls } = run(
        [breaks([TROUBLE]), unsure, { kind: "fits" }],
        edits([TROUBLE.file]),
      );
      expect((await portFolder(parts, null)).kind).toBe("ported");
      expect(folder.committed).toHaveLength(1);
      expect(calls).toEqual([]);
    }
  });

  test("errors first known after an agent worked there are asked about with its edits, and no second agent starts", async () => {
    for (const changed of [[], [TROUBLE.file]]) {
      const { parts, briefs, calls } = run(
        [breaks([START])],
        edits([]),
        { changed },
        {
          said: "It is unknown.",
          worked: true,
          errors: "first",
        },
      );
      expect((await portFolder(parts, null)).kind).toBe("asked");
      expect(briefs).toEqual([]);
      expect(calls).toEqual([
        {
          folder: FOLDER,
          build: BUILD,
          left: { kind: "broken", broken: [START] },
          changed,
        },
      ]);
    }
  });

  test("errors first known where no agent worked yet, or others than the agent left, start an agent", async () => {
    const stoods: readonly Stood[] = [
      { said: "It is unknown.", worked: false, errors: "first" },
      { said: "START is left.", worked: true, errors: "other" },
    ];
    for (const stood of stoods) {
      const { parts, briefs } = run(
        [breaks([TROUBLE]), { kind: "fits" }],
        edits([TROUBLE.file]),
        {},
        stood,
      );
      expect((await portFolder(parts, null)).kind).toBe("ported");
      expect(briefs).toHaveLength(1);
    }
  });

  test("a later check that fits commits nothing: whose edits they are by then is not known", async () => {
    for (const errors of ["first", "other", "same"] as const) {
      const { parts, folder } = run(
        [{ kind: "fits" }],
        edits([]),
        { changed: [TROUBLE.file] },
        { said: "It was asked about.", worked: true, errors },
      );
      expect((await portFolder(parts, null)).kind).toBe("fits");
      expect(folder.committed).toEqual([]);
    }
  });

  test("an agent an earlier start of Tend left at work ends its round, and no second agent starts", async () => {
    const { parts, briefs, folder } = run([{ kind: "fits" }], edits([]), {
      changed: [TROUBLE.file],
    });
    expect((await portFolder(parts, { kind: "ended" })).kind).toBe("ported");
    expect(briefs).toEqual([]);
    expect(folder.committed).toHaveLength(1);
  });

  test("the agent is told one way to end: leave its result", async () => {
    const { parts, briefs } = run([breaks([TROUBLE])], edits([]));
    await portFolder(parts, null);
    expect(briefs[0]).toContain("leave your result with garden.leaveResult");
    expect(briefs[0]).not.toContain("end your turn");
  });

  test("a folder that already fits starts no agent and asks nothing", async () => {
    const { parts, briefs, calls } = run(
      [{ kind: "fits" }],
      edits([TROUBLE.file]),
    );
    expect(await portFolder(parts, null)).toEqual({ kind: "fits" });
    expect(briefs).toEqual([]);
    expect(calls).toEqual([]);
  });

  test("a check that cannot tell asks the person instead of guessing", async () => {
    const { parts, briefs, calls } = run(
      [{ kind: "unknown", why: "tsc did not finish within 3 minutes" }],
      edits([TROUBLE.file]),
    );
    expect((await portFolder(parts, null)).kind).toBe("asked");
    expect(briefs).toEqual([]);
    expect(calls[0]!.left).toEqual({
      kind: "unknown",
      why: "tsc did not finish within 3 minutes",
    });
  });
});
