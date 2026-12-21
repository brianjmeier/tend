import { describe, expect, test } from "bun:test";

import {
  actsFor,
  CallName,
  defineRole,
  done,
  refused,
  runTool,
  type Answer,
  type Host,
  type Json,
  type Tend,
} from "tend";
import { contract, garden } from "tend/testing";

import branch from "./index";

const LEASE = "0123456789abcdef0123456789abcdef01234567";

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
    listens: [],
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

const planted = () =>
  garden({
    toolkits: [branch],
    roles: [
      role("builder", [
        "branch.push",
        "branch.squash",
        "branch.rebase",
        "branch.stand",
      ]),
      role("reader", []),
    ],
  });

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const hostAnswering = (
  answer: Answer,
): { readonly host: Host; readonly reached: () => number } => {
  let reached = 0;
  const answered = async (): Promise<Answer> => {
    reached += 1;
    return answer;
  };
  const host = new Proxy(
    { push: answered, squash: answered, rebase: answered } as Partial<Host>,
    {
      get: (verbs, verb: string) =>
        verbs[verb as keyof Host] ??
        (() => {
          throw new Error(`${verb} is not in this test`);
        }),
    },
  ) as Host;
  return { host, reached: () => reached };
};

const runOn = (
  host: Host,
  worn: Tend,
  action: "push" | "squash" | "rebase",
  input: Json,
): Promise<Answer> =>
  runTool(
    {
      host,
      caller: worn.caller,
      madeBy: worn.madeBy,
      machine: worn.machine,
      build: worn.build,
      builtFrom: worn.builtFrom,
      world: worn.world,
      folders: "/machines/mac/toolkits",
      store: worn.store,
      toolkit: branch.id,
    },
    CallName.spelled(`branch.${action}`),
    branch.tools[action]!,
    input,
  );

const withWorktree = () => {
  const g = planted();
  const builder = g.wear("builder");
  const tendy = actsFor(builder.caller);
  g.worktree(tendy, "https://example.com/o/shed.git");
  return { g, builder, branch: tendy as string, head: g.commitIn(tendy) };
};

describe("branch.push", () => {
  const onEdge = async () => {
    const g = planted();
    const builder = g.wear("builder");
    g.worktree(actsFor(builder.caller), "https://example.com/o/shed.git");
    const branch = "feature/edge";
    expect((await builder.call("branch.stand", { branch })).kind).toBe("done");
    return { g, builder, branch };
  };

  test("asks the host to fast-forward the caller's branch and answers what the host answered", async () => {
    const { g, builder, branch } = await onEdge();
    const answer = await builder.call("branch.push", {
      branch,
      lease: { kind: "fastForward" },
    });
    expect(answer).toEqual(done("pushed", "refs/heads/feature/edge"));
    expect(g.record().pushes).toEqual([
      {
        by: builder.caller.who,
        push: { to: "refs/heads/feature/edge", lease: null },
      } as never,
    ]);
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("asks the host to replace the remote branch only under the lease the input names", async () => {
    const { g, builder, branch } = await onEdge();
    await builder.call("branch.push", {
      branch,
      lease: { kind: "lease", commit: LEASE },
    });
    expect(g.record().pushes).toEqual([
      {
        by: builder.caller.who,
        push: { to: "refs/heads/feature/edge", lease: LEASE },
      } as never,
    ]);
  });

  test("a refusal from the host reaches the agent unchanged, with its reason", async () => {
    const worn = planted().wear("builder");
    const refusals = [
      refused(
        "unreachable",
        "t-builder runs on another machine, devbox: push from there",
      ),
      refused(
        "denied",
        "refs/heads/main is not the branch your worktree holds: it holds feature/edge",
      ),
      refused(
        "denied",
        "refs/heads/feature/edge was rejected: the remote moved past the lease",
      ),
    ];
    for (const answer of refusals) {
      const { host } = hostAnswering(answer);
      expect(
        await runOn(host, worn, "push", {
          branch: "feature/edge",
          lease: { kind: "lease", commit: LEASE },
        }),
      ).toEqual(answer);
    }
  });

  test("a branch or lease git could read as an option or a range is refused before the host hears it", async () => {
    const { g, builder, branch } = await onEdge();
    const inputs: readonly Json[] = [
      { branch: "--force", lease: { kind: "fastForward" } },
      { branch: "-f", lease: { kind: "fastForward" } },
      { branch: "", lease: { kind: "fastForward" } },
      { branch: "a..b", lease: { kind: "fastForward" } },
      { branch: "HEAD", lease: { kind: "fastForward" } },
      { branch, lease: { kind: "lease", commit: "--force" } },
      { branch, lease: { kind: "lease", commit: "not-a-commit" } },
      { branch },
      { branch, lease: LEASE },
      { branch, lease: null },
      { branch, lease: { kind: "lease" } },
    ];
    for (const input of inputs)
      expect(kindOf(await builder.call("branch.push", input))).toBe("invalid");
    expect(g.record().pushes).toEqual([]);
  });

  test("no input names another Tendy or another worktree: such a field is refused and nothing is pushed", async () => {
    const { g, builder, branch } = await onEdge();
    const extras: readonly Json[] = [
      { branch, lease: { kind: "fastForward" }, worktree: "/elsewhere" },
      { branch, lease: { kind: "fastForward" }, tendy: "t-other" },
      { branch, lease: { kind: "fastForward" }, by: "t-other" },
    ];
    for (const extra of extras) {
      expect(kindOf(await builder.call("branch.push", extra))).toBe("invalid");
    }
    expect(g.record().pushes).toEqual([]);
  });

  test("a role that does not pick push is denied and nothing is pushed or squashed", async () => {
    const g = planted();
    const reader = g.wear("reader");
    expect(
      kindOf(
        await reader.call("branch.push", {
          branch: "main",
          lease: { kind: "fastForward" },
        }),
      ),
    ).toBe("denied");
    expect(
      kindOf(
        await reader.call("branch.squash", { base: "main", message: "one" }),
      ),
    ).toBe("denied");
    expect(g.record().pushes).toEqual([]);
    expect(g.record().squashes).toEqual([]);
  });
});

describe("branch.squash", () => {
  test("asks the host to squash onto the base named, with the message given, and answers the commit", async () => {
    const { g, builder, branch, head } = withWorktree();
    const answer = await builder.call("branch.squash", {
      base: "main",
      message: "feat: one commit",
      branch,
      head,
    });
    expect(answer.kind).toBe("done");
    expect(answer.kind === "done" ? answer.done.squashed : null).toMatch(
      /^[0-9a-f]{40}$/,
    );
    expect(g.record().squashes).toEqual([
      {
        by: builder.caller.who,
        base: "main",
        message: "feat: one commit",
      } as never,
    ]);
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("a refusal from the host reaches the agent unchanged, with its reason", async () => {
    const worn = planted().wear("builder");
    const answer = refused("gone", "the worktree at /work/edge is gone");
    const { host, reached } = hostAnswering(answer);
    expect(
      await runOn(host, worn, "squash", {
        base: "main",
        message: "feat: one",
        branch: "feature/edge",
        head: LEASE,
      }),
    ).toEqual(answer);
    expect(reached()).toBe(1);
  });

  test("a base or message git could read as an option, or an empty message, is refused before the host hears it", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const inputs: readonly Json[] = [
      {
        base: "--onto=evil",
        message: "one",
        branch: "feature/edge",
        head: LEASE,
      },
      { base: "-", message: "one", branch: "feature/edge", head: LEASE },
      { base: "a..b", message: "one", branch: "feature/edge", head: LEASE },
      { base: "main", message: "", branch: "feature/edge", head: LEASE },
      { base: "main", message: "   \n", branch: "feature/edge", head: LEASE },
      { base: "main", message: "--amend", branch: "feature/edge", head: LEASE },
      { base: "main", message: "one", branch: "feature/edge", head: "--force" },
      { base: "main", message: "one", branch: "--force", head: LEASE },
      { base: "main", message: "one", head: LEASE },
      {
        base: "main",
        message: "one",
        branch: "feature/edge",
        head: LEASE,
        worktree: "/elsewhere",
      },
    ];
    for (const input of inputs)
      expect(kindOf(await builder.call("branch.squash", input))).toBe(
        "invalid",
      );
    expect(g.record().squashes).toEqual([]);
  });
});

describe("branch.rebase", () => {
  test("asks the host to rebase onto the base named and answers the commit the branch then stands at", async () => {
    const { g, builder, branch, head } = withWorktree();
    const answer = await builder.call("branch.rebase", {
      base: "main",
      branch,
      head,
    });
    expect(answer.kind === "done" ? answer.done.rebased : answer).toMatch(
      /^[0-9a-f]{40}$/,
    );
    expect(g.record().rebases).toEqual([
      { by: builder.caller.who, base: "main" } as never,
    ]);
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("a conflict the host reports reaches the agent unchanged, naming the files", async () => {
    const worn = planted().wear("builder");
    const answer = refused(
      "invalid",
      "rebasing feature/edge onto main conflicts in README, so the rebase was undone and feature/edge is as it was",
    );
    const { host, reached } = hostAnswering(answer);
    expect(
      await runOn(host, worn, "rebase", {
        base: "main",
        branch: "feature/edge",
        head: LEASE,
      }),
    ).toEqual(answer);
    expect(reached()).toBe(1);
  });

  test("a base git could read as an option or a range, or a field naming another worktree, is refused before the host hears it", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const inputs: readonly Json[] = [
      { base: "--onto=evil", branch: "feature/edge", head: LEASE },
      { base: "-", branch: "feature/edge", head: LEASE },
      { base: "a..b", branch: "feature/edge", head: LEASE },
      { base: "", branch: "feature/edge", head: LEASE },
      { base: "main", branch: "feature/edge", head: "not-a-commit" },
      { base: "main", branch: "a..b", head: LEASE },
      { base: "main", head: LEASE },
      {
        base: "main",
        branch: "feature/edge",
        head: LEASE,
        worktree: "/elsewhere",
      },
      {},
    ];
    for (const input of inputs)
      expect(kindOf(await builder.call("branch.rebase", input))).toBe(
        "invalid",
      );
    expect(g.record().rebases).toEqual([]);
  });
});

describe("branch.stand", () => {
  test("a name that is a ref, a remote's branch or git's own, not a branch, is refused in words that give the bare name, and the worktree stays", async () => {
    const g = garden({
      toolkits: [branch],
      roles: [role("builder", ["branch.stand"])],
    });
    const builder = g.wear("builder");
    if (builder.caller.who.kind !== "tendy")
      throw new Error("the garden wore no Tendy");
    g.worktree(builder.caller.who.tendy, "https://example.com/o/shed.git");
    const names = [
      "refs/heads/main",
      "origin/main",
      "heads/main",
      "FETCH_HEAD",
      "refs/tags/v1",
    ];
    const answers = await Promise.all(
      names.map((branch) => builder.call("branch.stand", { branch })),
    );
    expect(answers).toEqual([
      refused(
        "invalid",
        "refs/heads/main names a ref, not a branch: name the branch alone, as main",
      ),
      refused(
        "invalid",
        "origin/main names a ref, not a branch: name the branch alone, as main",
      ),
      refused(
        "invalid",
        "heads/main names a ref, not a branch: name the branch alone, as main",
      ),
      refused(
        "invalid",
        "FETCH_HEAD is a name git keeps for itself, not a branch: name the branch alone",
      ),
      refused(
        "invalid",
        "refs/tags/v1 names a ref, not a branch: name the branch alone, as v1",
      ),
    ]);
    expect(g.record().moves).toEqual([]);
  });
});

contract.branches(async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    stand: async (role, remote) => {
      const tend = g.wear(role);
      if (tend.caller.who.kind !== "tendy")
        throw new Error("the garden wore no Tendy");
      g.worktree(tend.caller.who.tendy, remote);
      return tend;
    },
    commit: async (tend) => {
      if (tend.caller.who.kind !== "tendy")
        throw new Error("the garden wore no Tendy");
      g.commitIn(tend.caller.who.tendy);
    },
  };
}, branch);

describe("a rebase or squash asked at a head the branch does not stand at", () => {
  test("is refused and nothing is rewritten, as is one asked on another branch at the head it stands at", async () => {
    const { g, builder, head } = withWorktree();
    const asked = [
      await builder.call("branch.rebase", {
        base: "main",
        branch: "feature/edge",
        head,
      }),
      await builder.call("branch.rebase", {
        base: "main",
        branch: "feature/edge",
        head: LEASE,
      }),
      await builder.call("branch.squash", {
        base: "main",
        message: "one",
        branch: "feature/edge",
        head: LEASE,
      }),
    ];
    expect([
      asked.map(kindOf),
      g.record().rebases,
      g.record().squashes,
    ]).toEqual([["invalid", "invalid", "invalid"], [], []]);
  });
});

describe("a rebase or squash in a worktree switched off its branch", () => {
  test("is refused at the branch and head it was given, and nothing is rewritten", async () => {
    const g = planted();
    const builder = g.wear("builder");
    const tendy = actsFor(builder.caller);
    g.worktree(tendy, "https://example.com/o/shed.git", "feature/other");
    const standing = { branch: tendy as string, head: g.commitIn(tendy) };
    const asked = [
      await builder.call("branch.rebase", { base: "main", ...standing }),
      await builder.call("branch.squash", {
        base: "main",
        message: "one",
        ...standing,
      }),
    ];
    expect([
      asked.map(kindOf),
      g.record().rebases,
      g.record().squashes,
    ]).toEqual([["invalid", "invalid"], [], []]);
  });
});
