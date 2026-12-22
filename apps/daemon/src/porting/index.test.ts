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
} from "./index";

const FOLDER = "/home/someone/gardens";
const BUILD = BuildId.spelled("0.0.14+0123456789ab");
const SDK =
  "/home/someone/tend/installs/staged/0.0.14+0123456789ab/Tend.app/Contents/Resources/code";

const TROUBLE: Broken = {
  file: "toolkits/upkeep/index.ts",
  count: 2,
  first: {
    file: "toolkits/upkeep/index.ts",
    at: "12:5",
    code: "TS2353",
    message:
      "Object literal may only specify known properties, and 'field' does not exist in type 'Trouble'.",
  },
};
const START: Broken = {
  file: "roles/upkeep.ts",
  count: 1,
  first: {
    file: "roles/upkeep.ts",
    at: "4:3",
    code: "TS2353",
    message:
      "Object literal may only specify known properties, and 'repository' does not exist in type 'StartAsked'.",
  },
};

type Folder = {
  committed: { subject: string; files: readonly string[] }[];
  changed: string[];
  repository: boolean;
};

type Run = {
  readonly parts: PortParts;
  readonly folder: Folder;
  readonly briefs: string[];
  readonly calls: PortCall[];
};

const run = (
  checks: readonly CodeChecked[],
  agent: (folder: Folder) => AgentEnded,
  folder: Folder = { committed: [], changed: [], repository: true },
): Run => {
  const left = [...checks];
  const briefs: string[] = [];
  const calls: PortCall[] = [];
  const state = (): FolderState =>
    folder.repository
      ? { kind: "repository", changed: [...folder.changed] }
      : { kind: "not-a-repository", why: `${FOLDER} is not a git repository` };
  const parts: PortParts = {
    folder: FOLDER,
    build: BUILD,
    candidateSdk: SDK,
    check: async () =>
      left.shift() ?? {
        kind: "unknown",
        why: "checked more often than the test expected",
      },
    sdkChange: async () =>
      "-  readonly field?: string\n-  readonly repository?: string",
    state: async () => state(),
    port: async (brief) => {
      briefs.push(brief);
      return agent(folder);
    },
    commit: async (subject, files) => {
      folder.committed.push({ subject, files });
      folder.changed = [];
      return { kind: "committed", commit: "abc1234" };
    },
    ask: async (call) => {
      calls.push(call);
    },
  };
  return { parts, folder, briefs, calls };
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
    expect(await portFolder(parts)).toEqual({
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

  test("a break the agent cannot fix asks the person with what is left, and leaves its edits uncommitted for review", async () => {
    const { parts, folder, calls } = run(
      [breaks([TROUBLE, START]), breaks([START])],
      edits([TROUBLE.file]),
    );
    const ported = await portFolder(parts);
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
    expect(await portFolder(parts)).toEqual({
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
    expect(await portFolder(parts)).toEqual({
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
      { committed: [], changed: ["notes.md"], repository: true },
    );
    const ported = await portFolder(parts);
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
      { committed: [], changed: [], repository: false },
    );
    expect((await portFolder(parts)).kind).toBe("asked");
    expect(briefs).toEqual([]);
    expect(calls[0]!.left).toEqual({
      kind: "folder",
      why: `${FOLDER} is not a git repository`,
      still: { kind: "broken", broken: [TROUBLE, START] },
    });
  });

  test("the agent is told one way to end: leave its result", async () => {
    const { parts, briefs } = run([breaks([TROUBLE])], edits([]));
    await portFolder(parts);
    expect(briefs[0]).toContain("leave your result with garden.leaveResult");
    expect(briefs[0]).not.toContain("end your turn");
  });

  test("a folder that already fits starts no agent and asks nothing", async () => {
    const { parts, briefs, calls } = run(
      [{ kind: "fits" }],
      edits([TROUBLE.file]),
    );
    expect(await portFolder(parts)).toEqual({ kind: "fits" });
    expect(briefs).toEqual([]);
    expect(calls).toEqual([]);
  });

  test("a check that cannot tell asks the person instead of guessing", async () => {
    const { parts, briefs, calls } = run(
      [{ kind: "unknown", why: "tsc did not finish within 3 minutes" }],
      edits([TROUBLE.file]),
    );
    expect((await portFolder(parts)).kind).toBe("asked");
    expect(briefs).toEqual([]);
    expect(calls[0]!.left).toEqual({
      kind: "unknown",
      why: "tsc did not finish within 3 minutes",
    });
  });
});
