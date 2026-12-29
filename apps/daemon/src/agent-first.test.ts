import { afterEach, expect, test } from "bun:test";

import { startedBy, type Json } from "../../../packages/protocol/src/index";
import { partKey } from "./runtime/stores";
import {
  ACCEPTANCE,
  cleanupScratch,
  composedAs,
  BOX2,
  DEVBOX,
  firstData,
  imported,
  leapedUntil,
  leaping,
  bothRead,
  linkedThree,
  rpc,
  rpcAnswer,
  scratch,
  shaping,
  socketOf,
  stateValuesOf,
  until,
  UNTOLD,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const withClaude = async <T>(
  create: (under: string) => Promise<T>,
): Promise<T> => {
  const under = await scratch();
  const was = shaping.world;
  shaping.world = (world) => {
    const vars = { HOME: under, PATH: "/example/bin" };
    return {
      ...world,
      env: {
        vars: () => vars,
        var: (name) => vars[name as keyof typeof vars] ?? null,
      },
      files: {
        ...world.files,
        isProgram: async (path) => path === "/example/bin/claude",
      },
    };
  };
  try {
    return await create(under);
  } finally {
    shaping.world = was;
  }
};

const fresh = () =>
  withClaude(async (under) =>
    socketOf(await composedAs(UNTOLD, under, []), under),
  );

for (const mode of ["after confirmation", "during placement"] as const) {
  test(`automatic Home cannot race a linked start ${mode} while listings are delayed`, async () => {
    const three = await withClaude(() =>
      linkedThree(ACCEPTANCE, () => imported),
    );
    const local = three.home();
    try {
      for (const daemon of [local, three.far(DEVBOX)]) {
        await leapedUntil(
          three.clock,
          async () => (await firstData(daemon)).data.machines,
          (machines) =>
            machines.some(
              (one) => one.kind === "here" && one.newHome.kind === "offered",
            ),
        );
      }
      // Each has read the other once before the reads are held.
      await bothRead(three);
      three.holdListings();
      three.holdListingsTo(DEVBOX);
      const remote = rpcAnswer(local, "tendies.startHome", local.app, {
        machine: DEVBOX,
      });
      if (mode === "after confirmation")
        expect((await leaping(three.clock, remote)).kind).toBe("done");
      const automatic = rpcAnswer(local, "tendies.startHome", local.app, {
        machine: "local",
        program: "claude-code",
      });
      const results = await leaping(
        three.clock,
        Promise.all([remote, automatic]),
      );
      expect(results.map((result) => result.kind).sort()).toEqual([
        "done",
        "refused",
      ]);
      const roots = await Promise.all(
        [local, three.far(DEVBOX)].map(async (daemon) =>
          (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).filter(
            (one) => one.parent === null,
          ),
        ),
      );
      expect(roots.flat()).toHaveLength(1);
    } finally {
      three.letListingsGo();
      three.letListingsToGo(DEVBOX);
      await three.stop();
    }
  });
}

test("where Home started is kept as soon as its machine answers, before this machine has listed it, and until then no other machine is given a second Home", async () => {
  const three = await withClaude(() => linkedThree(ACCEPTANCE, () => imported));
  const local = three.home();
  try {
    await leapedUntil(
      three.clock,
      async () => (await firstData(local)).data.machines,
      (machines) =>
        machines.some(
          (one) => one.kind === "here" && one.newHome.kind === "offered",
        ),
    );
    await bothRead(three);
    three.holdListingsTo(DEVBOX);
    let answered = false;
    const starting = rpcAnswer(local, "tendies.startHome", local.app, {
      machine: DEVBOX,
    }).then((answer) => {
      answered = true;
      return answer;
    });
    await until(
      async () => (await stateValuesOf(local)).get(partKey(["roster", "home"])),
      (kept) => JSON.stringify(kept ?? null).includes('"gave"'),
    );
    const second = await rpcAnswer(local, "tendies.startHome", local.app, {
      machine: BOX2,
    });
    const early = answered;
    three.letListingsToGo(DEVBOX);
    expect([early, second.kind, (await starting).kind]).toEqual([
      false,
      "refused",
      "done",
    ]);
  } finally {
    three.letListingsToGo(DEVBOX);
    await three.stop();
  }
});

test("automatic Home discovers the program's models without another settings write", async () => {
  const daemon = await fresh();
  try {
    daemon.program.offer({ kind: "listed", models: [] });
    const id = startedBy(
      await rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program: "claude-code",
      }),
    );
    if (id === null) throw new Error("Home did not start");
    const picks = await until(
      () =>
        rpcAnswer(daemon, "tendies.picks", daemon.app, {
          kind: "garden",
          garden: id,
          machine: "local",
        }),
      (read) => read.entries[0]?.models?.listed !== undefined,
    );
    expect(picks.entries[0]?.models?.listed?.models).toEqual([]);
  } finally {
    await daemon.stop();
  }
});

test("the first local Home is kept with the detected program, a reviewer and a real running session before the first message", async () => {
  const daemon = await fresh();
  try {
    const start = () =>
      rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program: "claude-code",
      });
    const answer = await start();
    const id = startedBy(answer);
    expect(id).not.toBeNull();
    expect(daemon.program.launches()).toHaveLength(1);
    const values = await rpcAnswer(daemon, "settings.list", daemon.app, {});
    const value = (name: string) =>
      values.find((one) => one.setting.id === name)?.setting.value;
    expect(value("programs")).toEqual([
      {
        name: "claude-code",
        kind: "claude-code",
        machine: "local",
        executable: "/example/bin/claude",
        on: true,
      },
    ]);
    expect(value("models.ladders")).toMatchObject([
      { name: "safety-reviewer", kind: "accounts" },
      { name: "safety-reviewer", kind: "models" },
    ]);
    expect(value("models.defaults")).toEqual([]);
    expect([value("gate.safety"), value("first-run")]).toEqual([
      "reviewing",
      "answered",
    ]);
    expect((await start()).kind).toBe("refused");
    expect(daemon.program.launches()).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
});

test("the initial Safety answer belongs only to the newly started Home and is spent once", async () => {
  const daemon = await fresh();
  try {
    const tendy = startedBy(
      await rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program: "claude-code",
      }),
    );
    if (tendy === null) throw new Error("Home did not start");
    const set = (value: string, fields: Record<string, Json>) =>
      rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy,
        id: "gate.safety",
        path: [],
        value,
        ...fields,
      });
    expect((await set("yolo", {})).kind).toBe("refused");
    expect((await set("yolo", { firstRun: true })).kind).toBe("done");
    expect((await set("reviewing", {})).kind).toBe("done");
    expect((await set("yolo", { firstRun: true })).kind).toBe("refused");
    const gate = (
      await rpcAnswer(daemon, "settings.list", daemon.app, {})
    ).find((one) => one.setting.id === "gate.safety");
    expect(gate?.setting.value).toBe("reviewing");
  } finally {
    await daemon.stop();
  }
});

test("choosing a machine default supersedes the initial Safety question", async () => {
  const daemon = await fresh();
  try {
    const tendy = startedBy(
      await rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program: "claude-code",
      }),
    );
    if (tendy === null) throw new Error("Home did not start");
    const id = "gate.safety";
    const change = (value: string, was: string, typed: string) =>
      rpcAnswer(daemon, "settings.changeHere", daemon.app, {
        id,
        value,
        was,
        typed,
      });
    expect((await change("yolo", "reviewing", "not confirmed")).kind).toBe(
      "refused",
    );
    expect(
      (await change("yolo", "reviewing", "let every call through")).kind,
    ).toBe("done");
    expect((await change("reviewing", "yolo", "")).kind).toBe("done");
    expect(
      (
        await rpcAnswer(daemon, "settings.write", daemon.app, {
          tendy,
          id,
          path: [],
          value: "yolo",
          firstRun: true,
        })
      ).kind,
    ).toBe("refused");
  } finally {
    await daemon.stop();
  }
});

test("two primary windows racing to create Home leave one running Home", async () => {
  const daemon = await fresh();
  try {
    const start = () =>
      rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program: "claude-code",
      });
    const answers = await Promise.all([start(), start()]);
    expect(answers.map((one) => one.kind).sort()).toEqual(["done", "refused"]);
    expect(
      await rpcAnswer(daemon, "tendies.list", daemon.app, {}),
    ).toHaveLength(1);
    expect(daemon.program.launches()).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
});

test("a missing or unrecognized program, a supplied path and a remote target cannot create Home", async () => {
  const daemon = await fresh();
  try {
    for (const program of ["pi", "/example/bin/claude", "unknown"]) {
      const answer = await rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program,
      });
      expect(answer.kind).toBe("refused");
    }
    expect(
      (
        await rpc(daemon, "tendies.startHome", daemon.app, {
          machine: "local",
          program: "claude-code",
          path: "/something",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await rpc(daemon, "tendies.startHome", daemon.app, {
          machine: "remote",
          program: "claude-code",
        })
      ).status,
    ).toBe(400);
    expect(await rpcAnswer(daemon, "tendies.list", daemon.app, {})).toEqual([]);
    expect(daemon.program.launches()).toHaveLength(0);
  } finally {
    await daemon.stop();
  }
});

test("a connected key is available automatically for new choices without an account list or approval", async () => {
  const daemon = await fresh();
  try {
    const home = startedBy(
      await rpcAnswer(daemon, "tendies.startHome", daemon.app, {
        machine: "local",
        program: "claude-code",
      }),
    )!;
    const added = await rpcAnswer(daemon, "accounts.addKey", daemon.app, {
      machine: "local",
      program: "claude-code",
      name: "Regional",
      endpoint: "https://eu.example.com",
      key: "fake-key-only",
    });
    expect(added).toMatchObject({ kind: "done" });
    const providers = await rpcAnswer(daemon, "accounts.list", daemon.app, {
      machine: "local",
    });
    expect(providers[0]?.keys?.[0]).toMatchObject({
      label: "Regional",
      endpoint: "https://eu.example.com",
    });
    const read = await rpcAnswer(daemon, "tendy.options", daemon.app, {
      of: { kind: "tendy", tendy: home },
    });
    expect(read).toMatchObject({
      done: {
        options: {
          providers: {
            legacy: false,
            connections: [{ billing: "subscription" }, { billing: "key" }],
          },
        },
      },
    });
    expect(JSON.stringify([added, providers, read])).not.toContain(
      "fake-key-only",
    );
  } finally {
    await daemon.stop();
  }
});
