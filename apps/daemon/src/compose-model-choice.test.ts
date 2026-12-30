import { doneAll } from "../../../packages/tend/src/answers";
import { stampOf } from "../../../packages/world/src/index";
import { realWorld } from "../../../packages/world/src/real";
import { NONE, WindowName } from "../../../packages/programs/src/index";
import { UNSAID } from "../../../packages/programs/src/models";
import { afterEach, expect, test } from "bun:test";
import {
  AWAITS_A_CHOICE,
  providerId,
  ProgramName,
  decodeWith,
  type Json,
  Effort,
  ModelId,
  TendyId,
  isRecord,
  modelOptions,
  SettingId,
  type TranscriptRow,
} from "../../../packages/protocol/src/index";
import { CONTINUE_WORDS } from "./turns/index";
import { fakeSecretStore } from "./settings/fake";
import { partKey } from "./runtime/stores";
import { openWriter, type PartKey } from "./state/index";
import {
  buildersInWorld,
  LAMP_PROGRAMS,
  scratch,
  staticRealRolesCode,
  doneWith,
  homeCallerOn,
  linkedPairOn,
  linkedPair,
  farBuilder,
  realBuild,
  SDK,
  FAKE_REPO,
  callerIn,
  type Restarting,
  type Daemon,
  startUnder,
  homeOf,
  listedOn,
  until,
  sayOf,
  rowsOf,
  setHomeListeners,
  writtenAtHome,
  realRolesCode,
  rpcAnswer,
  cleanupScratch,
} from "./test-support/compose-harness";
afterEach(cleanupScratch);
const localProvider = providerId("local", {
  account: {
    program: ProgramName.spelled("stand-in"),
    credential: { kind: "own" },
  },
  instance: null,
});
const exact = (model: string) => ({
  provider: localProvider,
  model,
  family: false,
  nearest: false,
  effort: null,
});

test("the Gardener and page inspect the same running Tendy. A bad pick changes nothing", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    const options = () =>
      rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      });
    const byAgent = await call("tendy.options", { tendy });
    expect(byAgent).toMatchObject({
      kind: "done",
      done: { options: { machine: "local", issue: null } },
    });
    const before = await options();
    expect(JSON.stringify(byAgent)).not.toMatch(
      /"(accounts?|connections?|credential)"/,
    );
    const pick = await call("tendy.pick", {
      tendy,
      duration: "turn",
      program: "missing",
      model: null,
      effort: null,
      account: null,
    });
    expect(pick.kind).toBe("refused");
    expect(await options()).toEqual(before);
  } finally {
    await daemon.stop();
  }
});

test("Settings and the Gardener see the same eligible provider and a pick works without an issue", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    await offeredModels(daemon, tendy, releases);
    const settings = await rpcAnswer(daemon, "tendy.options", daemon.app, {
      of: { kind: "garden", garden: daemon.home, machine: "local" },
    });
    const eligible = {
      providers: {
        catalog: [
          { id: localProvider, program: "stand-in", reason: null, until: null },
        ],
      },
    };
    const routes = [exact("gpt-5.4")];
    expect(settings).toMatchObject({
      kind: "done",
      done: { options: eligible },
    });
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: eligible },
    });
    expect(
      await call("tendy.pick", {
        tendy,
        routes,
        duration: "turn",
      }),
    ).toMatchObject({ kind: "done" });
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { temporary: true, issue: null } },
    });
    expect(
      await call("tendy.pick", { tendy, routes, duration: "tendy" }),
    ).toMatchObject({ kind: "done" });
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { temporary: false, custom: true } },
    });
    expect(
      await call("tendy.pick", { tendy, duration: "inherit" }),
    ).toMatchObject({ kind: "done" });
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { temporary: false, custom: false } },
    });
  } finally {
    await daemon.stop();
  }
});

test("a ban on the provider from tendy.options blocks the same route for a Tendy and the picker", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    await offeredModels(daemon, tendy, releases);
    const routes = [exact(releases[0]!), exact(releases[1]!)];
    await writtenAtHome(daemon, "models.banned", [
      {
        model: releases[0]!,
        on: { kind: "provider", provider: localProvider },
      },
    ]);
    expect(
      (
        await call("tendy.pick", {
          tendy,
          duration: "tendy",
          routes: routes.slice(0, 1),
        })
      ).kind,
    ).toBe("refused");
    expect(
      (await call("tendy.pick", { tendy, duration: "tendy", routes })).kind,
    ).toBe("done");
    const next = { model: releases[1] };
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { next: { ...next, provider: localProvider } } },
    });
    expect(
      await rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      }),
    ).toMatchObject({ done: { options: { next } } });
  } finally {
    await daemon.stop();
  }
});

const namesPick = (row: TranscriptRow): boolean =>
  row.kind === "mail" && row.words.includes("tendy.pick");

test.each([
  "on the same daemon",
  "after recovery with listeners off",
  "after recovery with listeners on",
] as const)(
  "a program exit tells the Gardener once and its reminder agrees with tendy.options %s",
  async (when) => {
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    let active: Restarting = daemon;
    try {
      const tendy = daemon.builder;
      const reminders = async () =>
        (await rpcAnswer(active, "asks.list", active.app, {})).filter(
          (a) => a.key === "model-choice/" + tendy,
        );
      if (when !== "on the same daemon")
        await setHomeListeners(
          daemon,
          when === "after recovery with listeners off" ? "off" : "on",
        );
      const words = "build the shelf";
      daemon.program.play([
        { kind: "say", text: "starting" },
        { kind: "exit", code: 1 },
      ]);
      await rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      const notices = await until(reminders, (a) => a.length > 0);
      expect(notices).toHaveLength(1);
      expect(await call("tendy.options", { tendy })).toMatchObject({
        done: { options: { issue: expect.stringContaining("program exited") } },
      });
      const messages = await until(
        async () =>
          daemon.program
            .deliveries()
            .filter((m) => m.text.includes("tendy.pick")),
        (a) => a.length > 0,
      );
      expect(messages).toHaveLength(1);
      expect(messages[0]?.text).toContain(tendy);
      const heard = await until(
        async () =>
          (
            await rpcAnswer(daemon, "tendies.transcript", daemon.app, {
              tendy: daemon.home,
              at: null,
            })
          ).rows.map((one) => one.row),
        (rows) =>
          rows.some(
            (row, at) =>
              row.kind === "turn" &&
              row.edge === "ended" &&
              rows.slice(0, at).some(namesPick),
          ),
      );
      expect(heard.filter(namesPick)).toHaveLength(1);
      let inspect = () => call("tendy.options", { tendy });
      if (when !== "on the same daemon") {
        active = await daemon.restart();
        await until(reminders, (a) => a.length === 0);
        expect(active.program.deliveries().map((m) => m.text)).toContain(
          CONTINUE_WORDS,
        );
        inspect = () =>
          rpcAnswer(active, "tendy.options", active.app, {
            of: { kind: "tendy", tendy },
          });
        expect(
          active.program
            .deliveries()
            .filter((m) => m.text.includes("tendy.pick")),
        ).toHaveLength(0);
      } else {
        active.program.play([{ kind: "say", text: "finished" }]);
        await rpcAnswer(active, "tendies.say", active.app, {
          tendy,
          words: "continue",
          id: sayOf("continue"),
          goes: "now",
          files: [],
          pointed: [],
        });
      }
      await until(reminders, (a) => a.length === 0);
      const recovered = await until(
        inspect,
        (answer) =>
          answer.kind === "done" &&
          isRecord(answer.done.options) &&
          answer.done.options.issue === null,
      );
      expect(recovered).toMatchObject({ done: { options: { issue: null } } });
    } finally {
      await active.stop();
    }
  },
);

test("Home reads and changes a Tendy on devbox through the same two procedures", async () => {
  const pair = await linkedPairOn(
    await realRolesCode(),
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  try {
    const home = await homeOf(pair.home);
    const tendy = await startUnder(pair.home, "gardener", home, "devbox");
    await listedOn(pair.home, tendy);
    const call = await callerIn(pair.home, home);
    const read = () =>
      rpcAnswer(pair.home, "tendy.options", pair.home.app, {
        of: { kind: "tendy", tendy },
      });
    const expected = {
      kind: "done",
      done: {
        options: {
          machine: "devbox",
          providers: {
            catalog: [
              {
                program: "stand-in-devbox",
                id: providerId("devbox", {
                  account: {
                    program: ProgramName.spelled("stand-in-devbox"),
                    credential: { kind: "own" },
                  },
                  instance: null,
                }),
              },
            ],
          },
        },
      },
    };
    expect(await call("tendy.options", { tendy })).toMatchObject(expected);
    expect(await read()).toMatchObject(expected);
    expect(
      await rpcAnswer(pair.home, "tendy.pick", pair.home.app, {
        tendy,
        change: {
          kind: "select",
          duration: "turn",
          program: "stand-in-devbox",
          model: null,
          account: null,
          effort: null,
        },
      }),
    ).toMatchObject({ kind: "done" });
    expect(await read()).toMatchObject({
      done: { options: { temporary: true } },
    });
    expect(
      await call("tendy.pick", { tendy, duration: "inherit" }),
    ).toMatchObject({ kind: "done" });
    expect(await read()).toMatchObject({
      done: { options: { temporary: false } },
    });
  } finally {
    await pair.stop();
  }
});

function listModels(daemon: Daemon, names: string[]) {
  daemon.program.offer({
    kind: "listed",
    models: names.map((name, i) => ({
      id: ModelId.spelled(name),
      name,
      preferred: i === 0,
      efforts: [],
      defaultEffort: null,
      ...UNSAID,
    })),
  });
}

async function offeredModels(
  daemon: Daemon,
  tendy: TendyId,
  names = ["first", "backup", "other"],
) {
  listModels(daemon, names);
  await rpcAnswer(daemon, "models.askAgain", daemon.app, {
    of: { kind: "tendy", tendy },
    program: "stand-in",
  });
  return names.slice(0, 2).map((model) => ({
    model: ModelId.spelled(model),
    effort: null,
  }));
}

test("an authorized Gardener can replace a personal choice and restore inheritance", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    await offeredModels(daemon, tendy, releases);
    const pick = (model: string) =>
      call("tendy.pick", { tendy, routes: [exact(model)], duration: "tendy" });
    const inherit = () => call("tendy.pick", { tendy, duration: "inherit" });
    expect((await pick("claude-opus-4-6")).kind).toBe("done");
    expect((await pick("gpt-5.4")).kind).toBe("done");
    expect((await inherit()).kind).toBe("done");
    expect(
      (
        await rpcAnswer(daemon, "tendy.pick", daemon.app, {
          tendy,
          change: {
            kind: "choice",
            model: "claude-opus-4-6",
            effort: null,
            lock: null,
          },
        })
      ).kind,
    ).toBe("done");
    const routes = [
      {
        provider: localProvider,
        model: "gpt-5.4",
        family: false,
        nearest: false,
        effort: null,
      },
    ];
    expect(
      (await call("tendy.pick", { tendy, duration: "tendy", routes })).kind,
    ).toBe("done");
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: {
        options: {
          providers: { personal: { routes } },
          next: { model: "gpt-5.4" },
        },
      },
    });
    expect((await inherit()).kind).toBe("done");
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { providers: { personal: null }, custom: false } },
    });
  } finally {
    await daemon.stop();
  }
});

test("a one-turn model restores the role default and a Gardener cannot change itself or choose an unavailable release", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    await offeredModels(daemon, tendy, releases);
    expect(
      (
        await rpcAnswer(daemon, "settings.write", daemon.app, {
          tendy: daemon.home,
          id: "models.defaults",
          path: [],
          value: [
            {
              role: "builder",
              model: "claude-opus-4-6",
              effort: null,
              lock: null,
            },
          ],
        })
      ).kind,
    ).toBe("done");
    expect(
      await call("tendy.pick", { tendy, routes: [exact("other")] }),
    ).toMatchObject({
      kind: "refused",
    });
    expect(
      await call("tendy.pick", {
        tendy: daemon.home,
        routes: [exact("gpt-5.4")],
      }),
    ).toMatchObject({ kind: "refused" });
    expect(
      await call("tendy.pick", { tendy, routes: [exact("gpt-5.4")] }),
    ).toMatchObject({
      kind: "done",
    });
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: {
        options: {
          temporary: true,
          providers: { personal: { routes: [exact("gpt-5.4")] } },
        },
      },
    });
    await until(
      () => call("tendy.options", { tendy }),
      (a) =>
        a.kind === "done" &&
        isRecord(a.done.options) &&
        isRecord(a.done.options.current) &&
        a.done.options.current.model === "gpt-5.4",
    );
    const words = "Handle this turn";
    daemon.program.play([{ kind: "say", text: "Handled" }]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const restored = await until(
      () => call("tendy.options", { tendy }),
      (a) =>
        a.kind === "done" &&
        isRecord(a.done.options) &&
        a.done.options.temporary === false,
    );
    expect(restored).toMatchObject({
      done: {
        options: {
          providers: { personal: null, defaults: { model: "claude-opus-4-6" } },
        },
      },
    });
    expect(
      daemon.program.launches().some((p) => p.route.model === "gpt-5.4"),
    ).toBe(true);
  } finally {
    await daemon.stop();
  }
});

test("saving Home's model default on devbox includes the committed values even while its next full listing is held", async () => {
  const pair = await linkedPairOn(
    await realRolesCode(),
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "devbox",
  );
  try {
    const tendy = await homeOf(pair.home);
    const current = async () =>
      (await rpcAnswer(pair.home, "settings.list", pair.home.app, {})).find(
        (r) => r.setting.id === "models.defaults",
      )!.setting.value;
    const was = null;
    const value = [{ role: null, model: "gpt-5.4", effort: null, lock: null }];
    pair.holdListingsOut();
    let answered = false;
    const pending = rpcAnswer(pair.home, "settings.change", pair.home.app, {
      garden: tendy,
      changes: [{ id: SettingId.spelled("models.defaults"), was, value }],
    }).then((answer) => {
      answered = true;
      return answer;
    });
    await until(async () => answered || pair.listingsOutHeld() > 0, Boolean);
    const changed = await current();
    const immediate = answered;
    pair.letListingsOutGo();
    expect(await pending).toEqual(doneAll({ changed: ["models.defaults"] }));
    expect([immediate, changed]).toEqual([true, value]);
    await until(
      current,
      (seen) => JSON.stringify(seen) === JSON.stringify(value),
    );
  } finally {
    pair.letListingsOutGo();
    await pair.stop();
  }
});

test("an older devbox reports a missing picker procedure in the answer while still offering its catalog", async () => {
  const pair = await linkedPair("yolo");
  try {
    const { far: tendy } = await farBuilder(pair, "yolo");
    pair.older(true);
    const of = { kind: "tendy" as const, tendy };
    const missing = (name: string) => ({
      kind: "refused",
      refusal: {
        kind: { kind: "unknown", closest: [] },
        why: `devbox runs an older Tend, which serves no ${name}: update Tend there`,
      },
    });
    expect(
      await rpcAnswer(pair.home, "tendy.options", pair.home.app, { of }),
    ).toMatchObject(missing("tendy.options"));
    expect(
      await rpcAnswer(pair.home, "tendy.pick", pair.home.app, {
        tendy,
        change: { kind: "inherit" },
      }),
    ).toMatchObject(missing("tendy.pick"));
    expect(
      (await rpcAnswer(pair.home, "tendies.picks", pair.home.app, of)).entries,
    ).toHaveLength(1);
  } finally {
    await pair.stop();
  }
});

test("a resting Tendy keeps a one-turn provider choice before it first runs", async () => {
  const pair = await linkedPair("yolo");
  try {
    const { home } = pair;
    const tendy = await homeOf(home);
    const answer = await rpcAnswer(home, "tendy.pick", home.app, {
      tendy,
      change: {
        kind: "select",
        program: "stand-in",
        account: null,
        model: null,
        effort: null,
        duration: "turn",
      },
    });
    expect(answer.kind).toBe("done");
    const hosted = await rpcAnswer(home, "tendies.hosting", home.app, {
      tendy,
    });
    expect(hosted.alive).toBe(false);
    expect(hosted.pinned).toMatchObject({
      kind: "choice",
      lock: { account: { program: "stand-in", credential: { kind: "own" } } },
      model: null,
      effort: null,
    });
    expect(
      await rpcAnswer(home, "tendy.options", home.app, {
        of: { kind: "tendy", tendy },
      }),
    ).toMatchObject({
      done: {
        options: {
          current: null,
          next: { program: "stand-in" },
          custom: true,
          temporary: true,
          providers: {
            personal: {
              lock: {
                machine: "local",
                account: { program: "stand-in", credential: { kind: "own" } },
              },
            },
          },
        },
      },
    });
  } finally {
    await pair.stop();
  }
});

test("a Tendy's own notice cannot create a program issue on restart by using the same key", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  let active: Restarting = daemon;
  try {
    const tendy = daemon.home;
    const key = "model-choice/" + tendy;
    expect(
      (
        await call("messages.show", {
          key,
          what: "Another notice",
          at: { kind: "none" },
        })
      ).kind,
    ).toBe("done");
    active = await daemon.restart();
    expect(
      (await rpcAnswer(active, "asks.list", active.app, {})).find(
        (a) => a.key === key,
      )?.askedBy,
    ).toBe("tendy");
    expect(
      await rpcAnswer(active, "tendy.options", active.app, {
        of: { kind: "tendy", tendy },
      }),
    ).toMatchObject({ done: { options: { issue: null } } });
  } finally {
    await active.stop();
  }
});

test("Settings can compare public choices across gardens in one read without exposing secrets", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const id = SettingId.spelled("listeners");
    const name = SettingId.spelled("tickets.linear.token");
    const rows = await rpcAnswer(daemon, "settings.compare", daemon.app, {
      ids: [id, id, name],
    });
    expect(rows.map((row) => row.garden)).toContain(daemon.builder);
    const builder = rows.find((row) => row.garden === daemon.builder)!;
    const settings = await rpcAnswer(daemon, "tendies.settings", daemon.app, {
      tendy: daemon.builder,
    });
    const choice = settings.find((row) => row.setting.id === id)!;
    expect(builder.values).toEqual([
      { id, value: choice.setting.value, from: choice.from },
    ]);
  } finally {
    await daemon.stop();
  }
});

test("the Home overview includes the choices made on a linked devbox", async () => {
  const pair = await linkedPairOn(
    await realRolesCode(),
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  try {
    const { home } = pair;
    const root = await homeOf(home);
    const carried = await rpcAnswer(home, "settings.write", home.app, {
      tendy: root,
      id: "roles.carry",
      path: [],
      value: [{ role: "gardener", toolkit: "reviewers" }],
    });
    expect(carried.kind).toBe("done");
    const tendy = await startUnder(home, "gardener", root, "devbox");
    await listedOn(home, tendy);
    const id = SettingId.spelled("reviewers.watch");
    const write = await rpcAnswer(home, "settings.write", home.app, {
      tendy,
      id,
      path: [],
      value: true,
    });
    expect(write.kind).toBe("done");
    const compared = async () =>
      (await rpcAnswer(home, "settings.compare", home.app, { ids: [id] })).find(
        (row) => row.garden === tendy,
      )?.values;
    const seen = await until(compared, (values) => values?.[0]?.value === true);
    expect(seen).toEqual([
      { id, value: true, from: { kind: "chosen", at: tendy } },
    ]);
  } finally {
    await pair.stop();
  }
});

const releases = ["claude-opus-4-6", "claude-sonnet-4-6", "gpt-5.4"];
test("a Builder follows role, personal, then the latest role default and never changes a sibling", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    await offeredModels(daemon, tendy, releases);
    const model = (name: string) => ({ model: name, effort: null, lock: null });
    const change = async (first: string | { routes: Json[] }) => {
      const id = SettingId.spelled("models.defaults");
      const row = (
        await rpcAnswer(daemon, "settings.list", daemon.app, {})
      ).find((one) => one.setting.id === id)!;
      const value = [
        { role: null, ...model("gpt-5.4") },
        {
          role: "builder",
          ...(typeof first === "string" ? model(first) : first),
        },
      ];
      const result = await rpcAnswer(daemon, "settings.change", daemon.app, {
        garden: daemon.home,
        changes: [
          {
            id,
            was: row.from.kind === "default" ? null : row.setting.value,
            value,
          },
        ],
      });
      expect(result).toMatchObject({ kind: "done" });
    };
    const inspect = (id: TendyId) =>
      rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy: id },
      });
    const family = async (members: string[]) =>
      rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy: daemon.home,
        id: "models.families",
        path: [],
        value: [{ id: "writing", name: "Writing", members }],
      });
    expect((await family(["claude-opus-*", "gpt-5.4"])).kind).toBe("done");
    const routes = [
      {
        provider: localProvider,
        model: "writing",
        family: true,
        nearest: false,
        effort: null,
      },
    ];
    await change({ routes });
    expect(await inspect(tendy)).toMatchObject({
      done: {
        options: {
          providers: { defaults: { routes } },
          next: { model: "claude-opus-4-6" },
        },
      },
    });
    expect((await family(["gpt-5.4"])).kind).toBe("done");
    expect(await inspect(tendy)).toMatchObject({
      done: { options: { next: { model: "gpt-5.4" } } },
    });
    await change("claude-opus-4-6");
    expect(await inspect(tendy)).toMatchObject({
      done: {
        options: {
          providers: { source: "role", personal: null },
          next: { model: "claude-opus-4-6" },
        },
      },
    });
    const pick = await rpcAnswer(daemon, "tendy.pick", daemon.app, {
      tendy,
      change: { kind: "choice", ...model("claude-sonnet-4-6") },
    });
    expect(pick).toMatchObject({ kind: "done" });
    await change("gpt-5.4");
    expect(await inspect(tendy)).toMatchObject({
      done: {
        options: {
          providers: {
            personal: { model: "claude-sonnet-4-6" },
            defaults: { model: "gpt-5.4" },
          },
          next: { model: "claude-sonnet-4-6" },
        },
      },
    });
    const sibling = await startUnder(daemon, "builder", daemon.home, "local");
    expect(await inspect(sibling)).toMatchObject({
      done: {
        options: { providers: { personal: null }, next: { model: "gpt-5.4" } },
      },
    });
    expect(
      await rpcAnswer(daemon, "tendy.pick", daemon.app, {
        tendy,
        change: { kind: "inherit" },
      }),
    ).toMatchObject({ kind: "done" });
    expect(await inspect(tendy)).toMatchObject({
      done: {
        options: { providers: { personal: null }, next: { model: "gpt-5.4" } },
      },
    });
  } finally {
    await daemon.stop();
  }
});

async function withLocalSignIns() {
  const env: Record<string, string> = { HOME: await scratch() };
  return buildersInWorld(
    await scratch(),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => ({
      ...world,
      env: { vars: () => env, var: (name) => env[name] ?? null },
    }),
  );
}

async function lockSignIn(daemon: Daemon, tendy: TendyId) {
  const signIn = { machine: "local", program: "stand-in", name: "office" };
  const { files } = realWorld();
  const home = `${daemon.under}/homes/${signIn.program}/${signIn.name}`;
  await files.createDirAll(home);
  await files.writePrivate(
    `${home}/.credentials.json`,
    new TextEncoder().encode("{}"),
  );
  const names = ["claude-opus-4-6", "claude-haiku-4-5"];
  listModels(daemon, names);
  expect(
    await rpcAnswer(daemon, "accounts.add", daemon.app, signIn),
  ).toMatchObject({ kind: "done" });
  listModels(daemon, names);
  await offeredModels(daemon, tendy, names);
  const options = async () =>
    doneWith(
      await rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      }),
      "options",
      modelOptions,
    );
  const { program, credential, instance } = (
    await options()
  ).providers.catalog.find((one) => one.credential.kind === "home")!;
  const lock = {
    machine: signIn.machine,
    account: { program, credential },
    instance,
  };
  const choice = { model: "claude-opus-4-6", effort: null, lock };
  expect(
    await rpcAnswer(daemon, "tendy.pick", daemon.app, {
      tendy,
      change: { kind: "choice", ...choice },
    }),
  ).toMatchObject({ kind: "done" });
  return { signIn, choice, options };
}

test("a running Tendy does not move to a replacement provider with the same name", async () => {
  const daemon = await withLocalSignIns();
  try {
    const tendy = daemon.builder;
    const call = await callerIn(daemon, daemon.home);
    const { choice, signIn, options } = await lockSignIn(daemon, tendy);
    const provider = providerId(signIn.machine, choice.lock);
    const words = "Start with the original sign-in";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(options, (seen) => seen.current?.credential?.kind === "home");
    const running = { provider, model: choice.model };
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { current: running } },
    });
    for (const method of ["accounts.remove", "accounts.add"] as const)
      expect((await rpcAnswer(daemon, method, daemon.app, signIn)).kind).toBe(
        "done",
      );
    const replacement = (await options()).providers.catalog.find(
      (p) => p.credential.kind === "home",
    );
    expect(replacement).toBeDefined();
    expect(replacement?.id).not.toBe(provider);
    expect(await call("tendy.options", { tendy })).toMatchObject({
      done: { options: { current: running, next: null } },
    });
  } finally {
    await daemon.stop();
  }
});

test("Home refuses Haiku rather than using the machine sign-in after its locked sign-in is removed", async () => {
  const daemon = await withLocalSignIns();
  try {
    const { signIn, choice, options } = await lockSignIn(daemon, daemon.home);
    expect(
      (await rpcAnswer(daemon, "accounts.remove", daemon.app, signIn)).kind,
    ).toBe("done");
    const seen = await rpcAnswer(daemon, "tendies.homeOnHaiku", daemon.app, {});
    const put = await rpcAnswer(daemon, "tendies.putHomeOnHaiku", daemon.app, {
      on: true,
    });
    expect(put).toMatchObject({ kind: "refused", refusal: { why: seen.why } });
    expect(await options()).toMatchObject({
      providers: { personal: choice },
      next: null,
    });
  } finally {
    await daemon.stop();
  }
});

test("Home keeps its locked sign-in on Haiku and returns to the original model and provider", async () => {
  const daemon = await withLocalSignIns();
  try {
    const { choice, options } = await lockSignIn(daemon, daemon.home);
    const put = (on: boolean) =>
      rpcAnswer(daemon, "tendies.putHomeOnHaiku", daemon.app, { on });
    expect((await put(true)).kind).toBe("done");
    expect(await options()).toMatchObject({
      providers: { personal: { lock: choice.lock } },
      next: { ...choice.lock.account, model: "claude-haiku-4-5" },
    });
    expect((await put(false)).kind).toBe("done");
    expect(await options()).toMatchObject({
      providers: { personal: choice },
      next: { ...choice.lock.account, model: choice.model },
    });
  } finally {
    await daemon.stop();
  }
});

test("turning off Haiku restores Home's personal model without adding a provider lock", async () => {
  const daemon = await withLocalSignIns();
  try {
    const tendy = daemon.home;
    await offeredModels(daemon, tendy, ["claude-opus-4-6", "claude-haiku-4-5"]);
    const choice = { model: "claude-opus-4-6", effort: null, lock: null };
    expect(
      await rpcAnswer(daemon, "tendy.pick", daemon.app, {
        tendy,
        change: { kind: "choice", ...choice },
      }),
    ).toMatchObject({ kind: "done" });
    for (const on of [true, false])
      expect(
        await rpcAnswer(daemon, "tendies.putHomeOnHaiku", daemon.app, { on }),
      ).toMatchObject({ kind: "done" });
    expect(
      await rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      }),
    ).toMatchObject({
      done: { options: { providers: { personal: choice } } },
    });
  } finally {
    await daemon.stop();
  }
});

test.each(["removed", "recreated", "disabled"] as const)(
  "a role change cannot discard a lock when its provider is %s",
  async (unavailable) => {
    const daemon = await withLocalSignIns();
    try {
      const tendy = daemon.builder;
      const { choice, signIn, options } = await lockSignIn(daemon, tendy);
      if (unavailable === "disabled") {
        if (!Array.isArray(LAMP_PROGRAMS)) throw new Error("expected programs");
        const programs = LAMP_PROGRAMS.map((entry) =>
          isRecord(entry) && entry.name === signIn.program
            ? { ...entry, on: false }
            : entry,
        );
        expect(
          (
            await rpcAnswer(daemon, "settings.write", daemon.app, {
              tendy: daemon.home,
              id: "programs",
              path: [],
              value: programs,
            })
          ).kind,
        ).toBe("done");
        listModels(daemon, [choice.model]);
        await rpcAnswer(daemon, "models.askAgain", daemon.app, {
          of: { kind: "tendy", tendy },
          program: "lamp",
        });
      } else {
        expect(
          (await rpcAnswer(daemon, "accounts.remove", daemon.app, signIn)).kind,
        ).toBe("done");
        if (unavailable === "recreated")
          expect(
            (await rpcAnswer(daemon, "accounts.add", daemon.app, signIn)).kind,
          ).toBe("done");
      }
      const result = await rpcAnswer(daemon, "tendies.takeRole", daemon.app, {
        tendy,
        role: "fixer",
      });
      expect(result).toMatchObject({
        kind: "refused",
        refusal: { why: expect.stringContaining("locked provider") },
      });
      expect(await options()).toMatchObject({
        providers: { personal: choice },
        next: null,
      });
    } finally {
      await daemon.stop();
    }
  },
);

test("a role change cannot replace a temporarily limited locked sign-in with the machine sign-in", async () => {
  const daemon = await withLocalSignIns();
  try {
    const tendy = daemon.builder;
    const { choice, options } = await lockSignIn(daemon, tendy);
    const delay = 5000;
    daemon.program.play([
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: stampOf(daemon.clock.now() + delay),
          reason: null,
        },
      },
    ]);
    const words = "Use the locked provider";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(options, (seen) => seen.next === null);
    const change = () =>
      rpcAnswer(daemon, "tendies.takeRole", daemon.app, {
        tendy,
        role: "fixer",
      });
    expect((await change()).kind).toBe("refused");
    expect(await options()).toMatchObject({
      providers: { personal: choice },
      next: null,
    });
    daemon.clock.advance(delay);
    expect((await change()).kind).toBe("done");
    expect((await options()).next).toMatchObject(choice.lock.account);
  } finally {
    await daemon.stop();
  }
});

test("a garden lock also applies to explicit startup routes and existing saved choices", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    await offeredModels(daemon, tendy, releases);
    const route = {
      program: "stand-in",
      credential: { kind: "own" },
      model: "claude-opus-4-6",
      effort: null,
    };
    const initial = await rpcAnswer(daemon, "tendy.pick", daemon.app, {
      tendy,
      change: { kind: "choice", model: route.model, effort: null, lock: null },
    });
    expect(initial.kind).toBe("done");
    const lock = {
      machine: "different-machine",
      instance: null,
      account: { program: "stand-in", credential: { kind: "own" } },
    };
    const applied = await rpcAnswer(daemon, "settings.change", daemon.app, {
      garden: daemon.home,
      changes: [
        {
          id: SettingId.spelled("models.defaults"),
          was: null,
          value: [
            { role: "builder", model: "claude-opus-4-6", effort: null, lock },
          ],
        },
      ],
    });
    expect(applied.kind).toBe("done");
    const options = await rpcAnswer(daemon, "tendy.options", daemon.app, {
      of: { kind: "tendy", tendy },
    });
    expect(options).toMatchObject({ done: { options: { next: null } } });
    const asked = await rpcAnswer(daemon, "tendies.start", daemon.app, {
      parent: daemon.home,
      role: "builder",
      brief: "Do nothing",
      name: null,
      route,
      machine: "local",
      works: { kind: "garden" },
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
      once: null,
    });
    expect(asked).toMatchObject({
      kind: "refused",
      refusal: { why: expect.stringContaining("locked") },
    });
  } finally {
    await daemon.stop();
  }
});

test("a personal pick at creation is applied before launch and survives a restart", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  let live: Restarting = daemon;
  try {
    await offeredModels(daemon, daemon.builder, releases);
    const choice = { model: "claude-sonnet-4-6", effort: null, lock: null };
    const started = await rpcAnswer(daemon, "tendies.start", daemon.app, {
      parent: daemon.home,
      role: "builder",
      brief: "",
      name: null,
      route: null,
      choice,
      machine: "local",
      works: { kind: "garden" },
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
      once: null,
    });
    if (started.kind !== "done") throw new Error(JSON.stringify(started));
    const tendy = started.done.started;
    if (typeof tendy !== "string") throw new Error("missing started Tendy");
    expect(daemon.program.launches().at(-1)?.route.model).toEqual(
      ModelId.spelled("claude-sonnet-4-6"),
    );
    live = await daemon.restart();
    const answer = await rpcAnswer(live, "tendy.options", live.app, {
      of: { kind: "tendy", tendy },
    });
    expect(answer).toMatchObject({
      done: { options: { providers: { personal: choice } } },
    });
  } finally {
    await live.stop();
  }
});

test("a garden can set its own model but cannot create a private Builder preset", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    await offeredModels(daemon, daemon.builder, releases);
    const change = (garden: TendyId, role: string | null, model: string) =>
      rpcAnswer(daemon, "settings.change", daemon.app, {
        garden,
        changes: [
          {
            id: SettingId.spelled("models.defaults"),
            was: null,
            value: [{ role, model, effort: null, lock: null }],
          },
        ],
      });
    expect(await change(daemon.builder, "builder", "gpt-5.4")).toMatchObject({
      kind: "refused",
    });
    expect(
      await change(daemon.home, "builder", "claude-opus-4-6"),
    ).toMatchObject({
      kind: "done",
    });
    expect(
      await change(daemon.builder, null, "claude-sonnet-4-6"),
    ).toMatchObject({
      kind: "done",
    });
    const child = await startUnder(daemon, "builder", daemon.builder);
    expect(
      await rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy: child },
      }),
    ).toMatchObject({
      done: {
        options: {
          providers: { source: "role" },
          next: { model: "claude-opus-4-6" },
        },
      },
    });
  } finally {
    await daemon.stop();
  }
});

test("disabling the last enabled provider blocks delivery to an already running Tendy", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = daemon.builder;
    const clear = async (id: string) => {
      const result = await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy: daemon.home,
        id,
        path: [],
        value: [],
      });
      expect(result).toMatchObject({ kind: "done" });
    };
    await offeredModels(daemon, tendy, releases);

    const read = () =>
      rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      });
    expect(await read()).toMatchObject({
      done: {
        options: {
          providers: { source: "home" },
          next: { program: "stand-in" },
        },
      },
    });
    await clear("programs");
    const words = "Do not deliver to a disabled provider";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const after = await read();
    expect(daemon.program.deliveries().map((m) => m.text)).not.toContain(words);
    expect(after).toMatchObject({
      done: { options: { providers: { source: "home" }, next: null } },
    });
  } finally {
    await daemon.stop();
  }
});

test.each([
  "overload",
  "reset",
  "restart",
  "locked",
  "unlocked",
  "locked start",
  "family asks",
  "family automatic",
] as const)(
  "subscription and key routing respects the current choice · %s",
  async (scenario) => {
    const { daemon } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    let live: Restarting = daemon;
    try {
      const tendy = await startUnder(daemon, "gardener", daemon.home);
      const family =
        scenario === "family asks" || scenario === "family automatic";
      const model = ModelId.spelled(
        family ? "claude-haiku-4-5" : "claude-opus-4-6",
      );
      const backup = family ? ModelId.spelled("gpt-6.1-luna") : model;
      const effort = Effort.spelled("high");
      const supply = (id = model) =>
        live.program.offer({
          kind: "listed",
          models: [
            {
              ...UNSAID,
              id,
              name: id,
              preferred: true,
              efforts: [effort],
              defaultEffort: null,
            },
          ],
        });
      supply(backup);
      const added = await rpcAnswer(daemon, "accounts.addKey", daemon.app, {
        machine: "local",
        program: "stand-in",
        name: "Regional",
        key: "fake-test-only",
        endpoint: "https://eu.example.com",
      });
      expect(added.kind).toBe("done");
      const refresh = async () => {
        supply();
        supply(backup);
        await rpcAnswer(live, "models.askAgain", live.app, {
          of: { kind: "tendy", tendy },
          program: "stand-in",
        });
      };
      await refresh();
      const accounts = await rpcAnswer(daemon, "accounts.list", daemon.app, {
        machine: "local",
      });
      const name = accounts.find((p) => p.keys?.length)?.keys?.[0]?.tag;
      if (!name) throw Error("Expected the regional key");
      const lock = {
        machine: "local",
        instance: null,
        account: {
          program: ProgramName.spelled("stand-in"),
          credential: { kind: "tag", name },
        },
      } as const;
      const say = async (id: TendyId, words: string, reply: string) => {
        live.program.play([{ kind: "say", text: reply }]);
        expect(
          await rpcAnswer(live, "tendies.say", live.app, {
            tendy: id,
            words,
            id: sayOf(words),
            goes: "now",
            files: [],
            pointed: [],
          }),
        ).toMatchObject({ kind: "done" });
      };
      const waitForReply = (id: TendyId, reply: string) =>
        until(
          () => rowsOf(live, id),
          (rows) => rows.some((r) => r.kind === "agent" && r.words === reply),
        );
      const send = async (id: TendyId, words: string, reply: string) => {
        await say(id, words, reply);
        await waitForReply(id, reply);
      };

      if (scenario === "locked start") {
        const prior = daemon.program.launches().length;
        const start = await rpcAnswer(daemon, "tendies.start", daemon.app, {
          parent: daemon.home,
          role: "gardener",
          brief: "",
          name: null,
          route: null,
          choice: { model, effort, lock },
          machine: "local",
          works: { kind: "garden" },
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
          once: null,
        });
        if (start.kind !== "done" || typeof start.done.started !== "string")
          throw Error(JSON.stringify(start));
        await send(
          TendyId.spelled(start.done.started),
          "one message",
          "locked answer",
        );
        expect(
          daemon.program
            .launches()
            .slice(prior)
            .map((p) => p.route.credential.kind),
        ).toEqual(["tag"]);
        return;
      }
      if (family) {
        await writtenAtHome(daemon, "models.families", [
          { id: "fast", name: "Fast", members: [model, backup] },
        ]);
        if (scenario === "family automatic")
          await writtenAtHome(daemon, "models.autoResume", true);
      }
      const routes = [localProvider, providerId(lock.machine, lock)].map(
        (provider) => ({
          provider,
          model: "fast",
          family: true,
          effort,
          nearest: false,
        }),
      );
      expect(
        await rpcAnswer(daemon, "tendy.pick", daemon.app, {
          tendy,
          change: family
            ? { kind: "choice", routes }
            : { kind: "choice", model, effort, lock: null },
        }),
      ).toMatchObject({ kind: "done" });
      const launches = async () =>
        live.program
          .launches()
          .filter((p) => p.route.model === model || p.route.model === backup);
      const initial = await until(launches, (all) => all.length > 0);
      expect(initial.at(-1)?.route.credential.kind).toBe("own");
      const delay = 5000;
      daemon.program.play([
        {
          kind: "refused",
          refusal:
            scenario === "overload"
              ? { kind: "overloaded" }
              : {
                  kind: "spent",
                  window: WindowName.spelled("five_hour"),
                  resets: stampOf(daemon.clock.now() + delay),
                  reason: null,
                },
        },
      ]);
      const words = "Try this on the chosen model";
      if (family) {
        daemon.program.play([
          {
            kind: "refused",
            refusal: {
              kind: "spent",
              window: WindowName.spelled("budget"),
              resets: null,
              reason: "The key reached its budget.",
            },
          },
        ]);
        await say(tendy, words, "Carried on");
        const cards = async () =>
          (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
            (one) => one.from === tendy && one.askedBy === "reminder",
          );
        await until(
          () => rowsOf(daemon, tendy),
          (rows) =>
            rows.some(
              (row) =>
                row.kind === "note" && row.words.includes("No chosen provider"),
            ),
        );
        if (scenario === "family asks") {
          const [card] = await until(cards, (open) => open.length === 1);
          expect(JSON.stringify(card)).not.toContain("fake-test-only");
          await rpcAnswer(daemon, "asks.answer", daemon.app, {
            ask: card!.id,
            version: card!.version,
            replies: [
              { kind: "picked", labels: ["Resume automatically"], words: "" },
            ],
          });
        } else expect(await cards()).toEqual([]);
        daemon.clock.advance(delay);
        await waitForReply(tendy, "Carried on");
        expect(
          (await launches()).map(({ route }) => [
            route.credential.kind,
            route.model,
          ]),
        ).toEqual([
          ["own", model],
          ["tag", backup],
          ["own", model],
        ]);
        expect(await cards()).toEqual([]);
        expect(
          daemon.program.deliveries().filter((m) => m.text.endsWith(words)),
        ).toHaveLength(3);
        return;
      }
      await send(tendy, words, "Carried on");
      expect(
        (await launches()).find((p) => p.route.credential.kind === "tag"),
      ).toMatchObject({ resume: null, route: { model, effort } });
      const attempts = daemon.program
        .deliveries()
        .filter((m) => m.text.endsWith(words));
      expect(attempts).toHaveLength(2);
      expect(attempts[1]?.text).toContain("Regional");
      expect(attempts[1]?.text).not.toContain("fake-test-only");
      if (scenario === "overload") return;
      if (scenario === "unlocked") {
        const write = (enabled: boolean) =>
          rpcAnswer(daemon, "settings.write", daemon.app, {
            tendy: daemon.home,
            id: "models.defaults",
            path: [],
            value: enabled
              ? [
                  {
                    role: null,
                    model: null,
                    effort: null,
                    lock,
                  },
                ]
              : [],
          });
        expect((await write(true)).kind).toBe("done");
        expect(
          await rpcAnswer(live, "tendy.options", live.app, {
            of: { kind: "tendy", tendy },
          }),
        ).toMatchObject({
          done: {
            options: {
              providers: { defaults: { lock: { machine: "local" } } },
            },
          },
        });
        expect((await write(false)).kind).toBe("done");
      }
      if (scenario === "locked") {
        expect(
          await rpcAnswer(daemon, "tendy.pick", daemon.app, {
            tendy,
            change: { kind: "choice", model, effort, lock },
          }),
        ).toMatchObject({ kind: "done" });
      }
      if (scenario === "restart") {
        live = await daemon.restart();

        await refresh();
        expect(
          await rpcAnswer(live, "tendy.options", live.app, {
            of: { kind: "tendy", tendy },
          }),
        ).toMatchObject({
          done: { options: { next: { credential: { kind: "tag" } } } },
        });
        await send(tendy, "still on key", "answer on key");
        expect((await launches()).at(-1)?.route.credential.kind).toBe("tag");
      }
      const before = live.program.deliveries().length;
      live.clock.advance(delay);
      if (scenario !== "locked") {
        const back = await until(
          launches,
          (all) => all.at(-1)?.route.credential.kind === "own",
        );
        expect(back.at(-1)).toMatchObject({
          resume: null,
          route: { model, effort },
        });
      }
      expect(live.program.deliveries()).toHaveLength(before);
      await send(tendy, "after reset", "answer after reset");
      expect(live.program.deliveries()).toHaveLength(before + 1);
      const after = (await launches()).map((p) => p.route.credential.kind);
      expect(after).toEqual(
        scenario === "locked"
          ? ["own", "tag"]
          : scenario === "restart"
            ? ["tag", "own"]
            : ["own", "tag", "own"],
      );
      if (scenario !== "locked")
        expect(live.program.deliveries().at(-1)?.text).toContain("Carried on");
    } finally {
      await live.stop();
    }
  },
);

test("work an update left waiting starts by itself after one choice at Home, and nothing waits again when that choice is taken back", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const garden = daemon.builder;
    await offeredModels(daemon, garden, releases);
    const started = await rpcAnswer(daemon, "tendies.start", daemon.app, {
      parent: garden,
      role: "builder",
      brief: "",
      name: null,
      route: null,
      machine: "local",
      works: { kind: "garden" },
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
      once: null,
    });
    if (started.kind !== "done") throw new Error(JSON.stringify(started));
    const tendy = TendyId.spelled(String(started.done.started));
    const waiting = [{ ...AWAITS_A_CHOICE, role: null }];
    const written = async (at: TendyId, value: Json) =>
      expect(
        await rpcAnswer(daemon, "settings.write", daemon.app, {
          tendy: at,
          id: "models.defaults",
          path: [],
          value,
        }),
      ).toMatchObject({ kind: "done" });
    const next = async () => {
      const read = await rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      });
      return read.kind === "done" && isRecord(read.done.options)
        ? read.done.options.next
        : read;
    };
    const told = () => daemon.program.deliveries().map((one) => one.text);
    await written(garden, waiting);
    await written(daemon.home, waiting);
    expect(await next()).toBeNull();
    const words = "Tidy the shed";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    expect(told().some((one) => one.includes(words))).toBe(false);
    await written(daemon.home, [
      { role: null, model: "claude-opus-4-6", effort: null, lock: null },
    ]);
    const heard = await until(
      async () => told().some((one) => one.includes(words)),
      Boolean,
    );
    expect(heard).toBe(true);
    await written(daemon.home, []);
    expect(await next()).not.toBeNull();
    await written(daemon.home, waiting);
    await written(daemon.home, [
      { role: null, model: null, effort: null, lock: null },
    ]);
    expect(await next()).not.toBeNull();
  } finally {
    await daemon.stop();
  }
});

const issueOf = async (live: Restarting, tendy: TendyId) => {
  const read = await rpcAnswer(live, "tendy.options", live.app, {
    of: { kind: "tendy", tendy },
  });
  return read.kind === "done" && isRecord(read.done.options)
    ? read.done.options.issue
    : read;
};

const homeClearedWhileDown = async (
  under: string,
  also: readonly (readonly [PartKey, Json])[],
) => {
  const opened = await openWriter(
    realWorld(),
    `${under}/state`,
    "the model choice test",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const home = partKey(["settings", "home"]);
  await opened.writer.commit(
    (doc) =>
      new Map<PartKey, Json | null>([
        [
          home,
          { ...(doc.part(home) as object), "models.defaults": [] } as Json,
        ],
        ...also,
      ]),
  );
  await opened.writer.close();
};

test("agents an update left on their own lock run again after a restart where Home was already cleared, and until then say why they cannot", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  let live: Restarting = daemon;
  try {
    await offeredModels(daemon, daemon.builder, releases);
    const tendy = await startUnder(daemon, "builder", daemon.home);
    const options = async () => {
      const read = await rpcAnswer(live, "tendy.options", live.app, {
        of: { kind: "tendy", tendy },
      });
      if (read.kind !== "done") throw new Error(JSON.stringify(read));
      const decoded = decodeWith(modelOptions, read.done.options);
      if (decoded.kind === "refused") throw new Error(decoded.why);
      return decoded.value;
    };
    const waits = await rpcAnswer(daemon, "settings.write", daemon.app, {
      tendy: daemon.home,
      id: "models.defaults",
      path: [],
      value: [{ ...AWAITS_A_CHOICE, role: null }],
    });
    expect(waits.kind).toBe("done");
    const words = "Tidy the shed";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    expect((await options()).issue).toContain("until you choose a model");
    await daemon.stop();
    await homeClearedWhileDown(daemon.under, [
      [
        partKey(["models", "tendies", tendy]),
        {
          turn: null,
          pin: {
            on: { kind: "choice", ...AWAITS_A_CHOICE },
            by: { kind: "person" },
            at: "2026-12-29T17:39:00.000Z",
          },
          over: null,
          landing: null,
          retry: null,
        },
      ],
    ]);
    live = await daemon.restart();
    const heard = await until(
      async () =>
        live.program.deliveries().some(({ text }) => text.includes(words)),
      Boolean,
    );
    expect(heard).toBe(true);
    const { issue, next, providers, custom } = await options();
    expect([issue, next === null, providers.personal, custom]).toEqual([
      null,
      false,
      null,
      false,
    ]);
  } finally {
    await live.stop();
  }
});

test("a waiting family starts exactly once on a new member, without changing the saved route", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    const tendy = await startUnder(daemon, "builder", daemon.home);
    await offeredModels(daemon, tendy, ["gemini-3.8-flash", "kimi-k3.1"]);
    const set = (members: string[]) =>
      writtenAtHome(daemon, "models.families", [
        { id: "fast", name: "Fast", members },
      ]);
    await set(["missing-1.0"]);
    const routes = [
      {
        provider: localProvider,
        model: "fast",
        family: true,
        effort: null,
        nearest: false,
      },
    ];
    await writtenAtHome(daemon, "models.defaults", [
      { role: "builder", routes },
    ]);
    const options = async () => {
      const answer = await rpcAnswer(daemon, "tendy.options", daemon.app, {
        of: { kind: "tendy", tendy },
      });
      if (answer.kind !== "done") throw Error("Expected model options");
      const read = decodeWith(modelOptions, answer.done.options);
      if (read.kind !== "decoded") throw Error(read.why);
      return read.value;
    };
    expect((await options()).next).toBeNull();
    const words = "Continue when Fast is available";
    daemon.program.play([{ kind: "say", text: "Finished on Fast" }]);
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const delivered = () =>
      daemon.program.deliveries().filter((d) => d.text.includes(words));
    expect(delivered()).toHaveLength(0);
    await set(["kimi-k3.1", "gemini-*-flash"]);
    await until(
      async () => delivered(),
      (messages) => messages.length > 0,
    );
    const resumed = await options();
    expect(resumed).toMatchObject({
      providers: { defaults: { routes } },
      current: { model: "kimi-k3.1" },
      next: { model: "kimi-k3.1" },
    });
    expect(delivered()).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
});

test("an authorized start accepts an ordered list and a repeated start cannot silently change it", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    await offeredModels(daemon, daemon.builder, releases);
    const routes = releases.slice(0, 2).map((model) => ({
      provider: localProvider,
      model,
      family: false,
      effort: null,
      nearest: false,
    }));
    const start = {
      parent: daemon.home,
      name: "Lark",
      role: "builder",
      machine: null,
      brief: "Read the available files.",
      route: null,
      works: { kind: "garden" },
      once: "start-lark",
      choice: { routes },
    };
    const result = await call("garden.start", start);
    expect(result.kind).toBe("done");
    if (result.kind !== "done" || typeof result.done.started !== "string")
      throw Error("Expected Lark");
    expect(
      await call("tendy.options", { tendy: result.done.started }),
    ).toMatchObject({
      done: {
        options: {
          providers: { personal: { routes } },
          next: { model: releases[0] },
        },
      },
    });
    expect(
      (
        await call("garden.start", {
          ...start,
          choice: { routes: [...routes].reverse() },
        })
      ).kind,
    ).toBe("refused");
  } finally {
    await daemon.stop();
  }
});

test("words that wait for a model go through by themselves after a restart, once a program lists it again", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  let live: Restarting = daemon;
  try {
    await offeredModels(daemon, daemon.builder, releases);
    const tendy = await startUnder(daemon, "builder", daemon.home);
    expect(
      await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy: daemon.home,
        id: "models.defaults",
        path: [],
        value: [{ role: null, model: releases[0]!, effort: null, lock: null }],
      }),
    ).toMatchObject({ kind: "done" });
    await offeredModels(daemon, tendy, ["something-else"]);
    const words = "Tidy the shed";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const heard = () =>
      live.program.deliveries().some(({ text }) => text.includes(words));
    await daemon.stop();
    live = await daemon.restart();
    const issue = () => issueOf(live, tendy);
    await offeredModels(live, tendy, ["something-else"]);
    expect(await issue()).not.toBeNull();
    expect(heard()).toBe(false);
    await offeredModels(live, tendy, releases);
    expect(await until(async () => heard(), Boolean)).toBe(true);
  } finally {
    await live.stop();
  }
});

const waitingForAModel = async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  await offeredModels(daemon, daemon.builder, releases);
  const tendy = await startUnder(daemon, "builder", daemon.home);
  const homeModel = (live: Restarting, model: string) =>
    writtenAtHome(live, "models.defaults", [
      { role: null, model, effort: null, lock: null },
    ]);
  await offeredModels(daemon, tendy, [releases[1]!]);
  await homeModel(daemon, releases[0]!);
  return { daemon, tendy, homeModel };
};

test.each(["while it runs", "after a restart"])(
  "a choice at Home that lets a Tendy run again takes its trouble back %s, with nothing said to it",
  async (when) => {
    const { daemon, tendy, homeModel } = await waitingForAModel();
    let live: Restarting = daemon;
    const cards = async () =>
      (await rpcAnswer(live, "asks.list", live.app, {})).filter(
        (one) => one.key === "model-choice/" + tendy,
      );
    try {
      const [card] = await until(cards, (open) => open.length > 0);
      expect(card?.context).toStartWith("No chosen provider");
      if (when === "after a restart") {
        await daemon.stop();
        live = await daemon.restart();
        await offeredModels(live, tendy, [releases[1]!]);
        expect(await cards()).toHaveLength(1);
      }
      await homeModel(live, releases[1]!);
      await until(cards, (open) => open.length === 0);
      expect(await issueOf(live, tendy)).toBeNull();
      const kinds = (await rowsOf(live, tendy)).map((row) => row.kind);
      expect(kinds).toContain("note");
      for (const said of ["person", "mail", "agent"])
        expect(kinds).not.toContain(said);
    } finally {
      await live.stop();
    }
  },
);

const snoozed = async (live: Restarting, of: TendyId, until: Json) =>
  expect(
    await rpcAnswer(live, "tendies.snooze", live.app, { of, until, why: "" }),
  ).toMatchObject({ kind: "done" });

const IN_A_WEEK = { kind: "preset", preset: "inAWeek" };

const heardAfterAChange = async (
  live: Restarting,
  named: TendyId,
  name: string,
  words: string,
) => {
  const heard = () =>
    live.program.deliveries().some(({ text }) => text.includes(words));
  expect(
    await rpcAnswer(live, "tendies.rename", live.app, {
      tendy: named,
      name: `Delivery check ${name}`,
    }),
  ).toMatchObject({ kind: "done" });
  for (let turn = 0; turn < 40 && !heard(); turn += 1)
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  return heard();
};

test.each(["after Tend starts again", "while Tend is down"])(
  "a snoozed Tendy whose words wait for a model that can run %s hears them as its snooze ends, and not before",
  async (when) => {
    const { daemon, tendy } = await waitingForAModel();
    let live: Restarting = daemon;
    const words = "Tidy the shed";
    const heard = (name: string) =>
      heardAfterAChange(live, daemon.builder, name, words);
    try {
      await rpcAnswer(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "now",
        files: [],
        pointed: [],
      });
      await snoozed(live, tendy, IN_A_WEEK);
      await daemon.stop();
      if (when === "while Tend is down")
        await homeClearedWhileDown(daemon.under, []);
      live = await daemon.restart();
      expect(await heard("Fern")).toBe(false);
      await offeredModels(live, tendy, releases);
      expect(await heard("Moss")).toBe(false);
      await snoozed(live, tendy, { kind: "awake" });
      await until(
        async () => live.program.deliveries().map(({ text }) => text),
        (texts) => texts.some((text) => text.includes(words)),
      );
    } finally {
      await live.stop();
    }
  },
);

test("mail held for a free turn in the Backyard still starts during the snooze after a restart that found no model to run it", async () => {
  const { daemon, call } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  let live: Restarting = daemon;
  try {
    await offeredModels(daemon, daemon.builder, releases);
    await writtenAtHome(daemon, "snooze.atOnce", "1");
    const garden = await startUnder(daemon, "builder", daemon.home);
    await snoozed(daemon, garden, IN_A_WEEK);
    const busy = await startUnder(daemon, "builder", garden);
    const held = await startUnder(daemon, "builder", garden);
    const gardenModel = async (model: string) =>
      expect(
        await rpcAnswer(daemon, "settings.write", daemon.app, {
          tendy: garden,
          id: "models.defaults",
          path: [],
          value: [{ role: null, model, effort: null, lock: null }],
        }),
      ).toMatchObject({ kind: "done" });
    const stateOf = (tendy: TendyId) => async () =>
      (await rpcAnswer(daemon, "tendies.state", daemon.app, { tendy })).kind;
    daemon.program.play([{ kind: "pause" }]);
    await call("messages.mail", { to: busy, body: "tidy the shelf" });
    await until(stateOf(busy), (kind) => kind === "working");
    for (const model of ["claude-opus-4-5", releases[0]!]) {
      await gardenModel(model);
      await until(
        () => issueOf(daemon, held),
        (issue) => (issue === null) === (model === releases[0]),
      );
    }
    await call("messages.mail", { to: held, body: "sort the jars" });
    await until(stateOf(held), (kind) => kind === "waits");
    await gardenModel("claude-opus-4-5");
    await daemon.stop();
    live = await daemon.restart();
    const heard = (name: string) =>
      heardAfterAChange(live, daemon.builder, name, "sort the jars");
    expect(await heard("Fern")).toBe(false);
    await offeredModels(live, garden, ["claude-opus-4-5"]);
    expect(await heard("Moss")).toBe(true);
  } finally {
    await live.stop();
  }
});

test("a choice at Home that frees a garden leaves the trouble its Tendy has with its own program", async () => {
  const { daemon } = await homeCallerOn(
    await realRolesCode(),
    fakeSecretStore(),
  );
  try {
    await offeredModels(daemon, daemon.builder, releases);
    const tendy = await startUnder(daemon, "builder", daemon.home);
    const issue = () => issueOf(daemon, tendy);
    const written = (value: Json) =>
      writtenAtHome(daemon, "models.defaults", value);
    daemon.program.play([
      { kind: "say", text: "starting" },
      { kind: "exit", code: 1 },
    ]);
    const words = "build the shelf";
    await rpcAnswer(daemon, "tendies.say", daemon.app, {
      tendy,
      words,
      id: sayOf(words),
      goes: "now",
      files: [],
      pointed: [],
    });
    const exited = expect.stringContaining("program exited");
    await until(issue, (why) => String(why).includes("program exited"));
    const roleWaits = { ...AWAITS_A_CHOICE, role: "builder" };
    await written([{ ...AWAITS_A_CHOICE, role: null }, roleWaits]);
    await written([
      { role: null, model: releases[0]!, effort: null, lock: null },
      roleWaits,
    ]);
    await until(
      () =>
        rpcAnswer(daemon, "settings.read", daemon.app, {
          garden: daemon.home,
          find: "models.defaults",
        }),
      (read) => !JSON.stringify(read).includes("unconfigured"),
    );
    expect(await issue()).toEqual(exited);
  } finally {
    await daemon.stop();
  }
});

test("following the default is agreed to when the Tendy already follows it", async () => {
  const daemon = await withLocalSignIns();
  try {
    const answer = await rpcAnswer(daemon, "tendy.pick", daemon.app, {
      tendy: daemon.home,
      change: { kind: "inherit" },
    });
    expect(answer.kind).toBe("done");
  } finally {
    await daemon.stop();
  }
});
