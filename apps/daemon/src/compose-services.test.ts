import { afterEach, describe, expect, test } from "bun:test";
import { BACK_NOT_YOURS, BACK_UNSETTLED } from "./turns/index";
import {
  chmod,
  cp,
  mkdir,
  readFile,
  readlink,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  isListed,
  ProgramName,
  questionsOf,
  startedBy,
  TendyId,
  type Answer,
  type Json,
} from "../../../packages/protocol/src/index";
import { fakeAdapters, fakeProgram } from "../../../packages/programs/src/fake";
import { done, refused } from "../../../packages/tend/src/answers";
import {
  elsewhereWords,
  NO_REPOSITORY_TO_FETCH,
} from "../../../packages/tend/src/fetched";
import { checkWords } from "../../../toolkits/safety-rules/review";
import { NONE, type Capabilities } from "../../../packages/programs/src/index";
import type { Pipe } from "../../../packages/pipe/src/index";
import { fakeRepo } from "../../../packages/repo/src/fake";
import { parseRemote, type Remote } from "../../../packages/repo/src/index";
import { type MachineId } from "../../../packages/world/src/index";
import { installUnder } from "../../../packages/world/src/install";
import { realWorld } from "../../../packages/world/src/real";
import { callOf, compose, NO_MODEL_SETTINGS } from "./compose";
import { loadRegistry } from "./registry/index";
import { handedLinkCredential, link, mintLinkCredential } from "./link/index";
import { LISTED_WAIT_MS } from "./machines/listings";
import { LOOPBACK_SETTLES_MS } from "./models/sign-in";
import { TOKEN_VARIABLE } from "./runs/index";
import { partKey } from "./runtime/stores";
import { openWriter } from "./state/index";
import { createDaemonRuntime } from "./scope/daemon-runtime";
import { fakeSecretStore } from "./settings/fake";
import { fetchOver } from "./mcp-proxy/index";
import { DERIVED_PROVIDED } from "./settings/test-support/provided";
import {
  ACCEPTANCE,
  AROUND_TOOL,
  ASKING_TOOL,
  BOX2,
  BUILD,
  BUILT_FROM,
  BUILT_THREE,
  CHAT_CALLBACK,
  CHAT_SECRET,
  CHAT_SERVER,
  DEVBOX,
  DIALING_HOME,
  DONE_OUTPUT,
  ENDED,
  endedCardOf,
  ENDS_ALONE,
  FAKE_REPO,
  FAR_COMMAND,
  FIVE,
  FIVE_WORDS,
  GIVEN,
  GONE_AFTER_CODE,
  HELPER,
  HOLDER,
  ISOLATE,
  LIST_BOARDS,
  LOOPBACK_FIRST,
  LOOPBACK_ONLY,
  MADE_FROM,
  NAMED,
  NOTES_ORIGIN,
  NOTES_SERVER,
  OFFERS_NO_PAGE,
  ONCE_TAKEN,
  ONLY_HERE_PROGRAMS,
  OWN_STARTS,
  PAGE_IN_TWO_WRITES,
  PID_THEN_CODE,
  PNG,
  REGISTERED,
  ROOT,
  ROOTED,
  RUN_QUERY,
  SAYS_SECRETS,
  SDK,
  SDK_STARTS,
  SHELF,
  SHELF_BRIEF,
  SIGNED_OUT,
  SIGN_IN_PAGE,
  SILENT_AFTER_CODE,
  STAND_IN_PROGRAMS,
  START_DRAWER,
  START_FIVE,
  TAKES_GOOD_CODE,
  THREE_PROGRAMS,
  UNAVAILABLE_BODY,
  UNREAD,
  UNTOLD,
  WHEN,
  accountsOn,
  accountsPair,
  listenersOn,
  buildersAtHome,
  buildersIn,
  buildersOn,
  chatSignIn,
  cleanupScratch,
  composedAs,
  composedWith,
  cutOff,
  daemonOf,
  diagnosed,
  downloadsOn,
  farBuilder,
  fenced,
  filesUnder,
  firstData,
  formOf,
  gardenCode,
  gaveFrom,
  goneAfter,
  helperStandIn,
  homeOf,
  imported,
  isAlive,
  kindOfBody,
  lastToken,
  reachCode,
  launched,
  leapedUntil,
  leaping,
  linesOf,
  linkedAs,
  linkedPair,
  linkedPairOn,
  linkedPairWith,
  linkedThreeOn,
  listedAsks,
  listedOf,
  listedOn,
  listingNear,
  mailRows,
  mcpCalled,
  mcpListed,
  mcpProxyRows,
  mcpTools,
  nameOn,
  oneStart,
  pageAsking,
  pagePicked,
  partsOf,
  pathOf,
  personRows,
  picking,
  programsOn,
  proxyingDaemon,
  raiseOf,
  readWhy,
  realBuild,
  realRolesCode,
  refusedWhy,
  restingLeaps,
  rowsOf,
  rpc,
  rpcAnswer,
  running,
  sayOf,
  scratch,
  screenUntil,
  secretOfRows,
  send,
  serversWritten,
  shapeOf,
  shaping,
  shelfAsk,
  shellEnv,
  shelledDaemon,
  shelledWorlds,
  shownBy,
  signInOf,
  signInPair,
  signedIn,
  socketOf,
  socketPipe,
  startAsked,
  startBuilder,
  startOn,
  startUnder,
  started,
  startedThere,
  stateText,
  stillWaiting,
  tendyToken,
  terminalOpen,
  toldOn,
  treeOn,
  tunnelled,
  typedBytes,
  typedInto,
  unshaped,
  until,
  uploadOver,
  vaultCode,
  whyOfBody,
  whyOfError,
  writtenAtHome,
  yolo,
  type Daemon,
  type LeapingClock,
  type RepoOf,
  type Severable,
  type Three,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

describe("a tunnel opens on the machine the person sits at, whichever machine asks", () => {
  const TUNNEL_CALLS = [
    "tunnels.tunnel",
    "tunnels.closeTunnel",
    "tunnels.list",
  ];

  const tunnelCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(
      `${code}/toolkits/tunnels.ts`,
      await readFile(join(ROOT, "toolkits/tunnels/index.ts"), "utf8"),
    );
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", ${TUNNEL_CALLS.map((one) => JSON.stringify(one)).join(", ")}`,
      ),
    );
    return code;
  };

  const tunnelPair = async (): Promise<{
    readonly pair: Severable;
    readonly root: TendyId;
    readonly far: TendyId;
    readonly farToken: string;
    readonly nearToken: string;
  }> => {
    const pair = await linkedPairOn(
      await tunnelCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const root = await homeOf(pair.home);
    const chosen: readonly (readonly [string, string])[] = [
      ["tunnels.host", "work.example"],
      ["tunnels.user", "builder"],
    ];
    for (const [id, value] of chosen)
      await rpc(pair.home, "settings.write", pair.home.app, {
        tendy: root,
        id,
        path: [],
        value,
      });
    const far = await startOn(pair.home, root, "devbox", "yolo");
    await listedOn(pair.home, far);
    await startOn(pair.home, root, "local", "yolo");
    return {
      pair,
      root,
      far,
      farToken: tendyToken(pair.far(), 0),
      nearToken: tendyToken(pair.home, 0),
    };
  };

  const ranOn = (pair: Severable): readonly (readonly [string, string])[] =>
    [
      ["local", pair.home.under] as const,
      ["devbox", pair.far().under] as const,
    ].flatMap(([machine, under]) =>
      tunnelled
        .filter((one) => one.under === under)
        .flatMap(({ ssh }) => [
          ...ssh.started.map((one) => [machine, one] as const),
          ...ssh.stopped.map((port) => [machine, `stop ${port}`] as const),
        ]),
    );

  test("a Tendy on devbox opens one: ssh runs in Home's world with Home's settings and never on devbox, the opener is in Home's memory for the tool, both machines list it the same, and the Tendy's end closes it at Home", async () => {
    const home = await scratch();
    const homeEnv = shellEnv(home, "local", null);
    const farEnv = shellEnv(await scratch(), "devbox", null);
    shaping.world = (world, machine) => ({
      ...world,
      env: machine.kind === "linked" ? farEnv : homeEnv,
    });
    const { pair, far, farToken, nearToken } =
      await tunnelPair().finally(unshaped);
    const opened = (
      await rpc(pair.far(), "tools.call", farToken, {
        call: "tunnels.tunnel",
        input: { port: 3000 },
      })
    ).body;
    const env =
      tunnelled.find((one) => one.under === pair.home.under)?.ssh.env ?? [];
    const fromFar = (
      await rpc(pair.far(), "tools.call", farToken, {
        call: "tunnels.list",
        input: {},
      })
    ).body;
    const fromNear = (
      await rpc(pair.home, "tools.call", nearToken, {
        call: "tunnels.list",
        input: {},
      })
    ).body;
    const parts = [await partsOf(pair.home), await partsOf(pair.far())];
    await rpc(pair.home, "tendies.end", pair.home.app, {
      tendy: far,
      why: "shipped",
    });
    await until(
      async () => ranOn(pair),
      (ran) => ran.some(([, args]) => args === "stop 3000"),
    );
    const ran = ranOn(pair);
    await pair.stop();
    expect(opened).toEqual({
      kind: "done",
      done: { url: "http://localhost:3000" },
    });
    expect(env).toEqual([
      ["PATH", homeEnv.var("PATH") ?? ""],
      ["HOME", home],
    ]);
    expect([fromFar, fromNear]).toEqual(
      [0, 1].map(() => ({
        kind: "done",
        done: {
          tunnels: [
            {
              port: 3000,
              pid: 7,
              url: "http://localhost:3000",
              by: far,
              answering: true,
            },
          ],
        },
      })),
    );
    expect(
      parts.map((held) =>
        held.some((part) => part.startsWith(partKey(["tools", "tunnels"]))),
      ),
    ).toEqual([true, false]);
    expect(ran).toEqual([
      ["local", "3000 builder@work.example"],
      ["local", "stop 3000"],
    ]);
  });

  test("a Tendy at Home opens one at Home as before; with Home's daemon gone, a Tendy on devbox is refused in the link's words naming the machine you sit at and tools.run, nothing runs on devbox, and its end leaves the tunnels up and reports why", async () => {
    const { pair, far, farToken, nearToken } = await tunnelPair();
    const near = (
      await rpc(pair.home, "tools.call", nearToken, {
        call: "tunnels.tunnel",
        input: { port: 4000 },
      })
    ).body;
    const named = await nameOn(pair.home, far);
    await pair.home.stop();
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data.machines,
      (machines) => machines.some((one) => one.kind === "notConnected"),
    );
    const cut = await leaping(
      pair.clock,
      rpcAnswer(pair.far(), "tools.call", farToken, {
        call: "tunnels.tunnel",
        input: { port: 3000 },
      }),
    );
    await rpc(pair.far(), "tendies.end", pair.far().app, {
      tendy: far,
      why: "shipped",
    });
    const reported = await until(
      async () =>
        pair.reports.filter((one) =>
          one.startsWith(`What Tunnels does when ${named} ends`),
        ),
      (seen) => seen.length > 0,
    );
    const ran = ranOn(pair);
    await pair.stopFar();
    const fault =
      cut.kind === "refused" && cut.refusal.kind.kind === "machine"
        ? cut.refusal.kind.fault
        : null;
    expect(near).toEqual({
      kind: "done",
      done: { url: "http://localhost:4000" },
    });
    expect([fault?.id, fault?.procedure, ran]).toEqual([
      "local",
      "tools.run",
      [["local", "4000 builder@work.example"]],
    ]);
    expect(reported).toEqual([
      `What Tunnels does when ${named} ends did not finish, and Tend runs it again when a link connects: its tunnels stay up, because the link to the machine you sit at is down, so it got no answer`,
    ]);
  });

  const leftUpThenClosed = async (
    between: (pair: Severable) => Promise<void>,
  ) => {
    const { pair, far, farToken, nearToken } = await tunnelPair();
    const opened = (
      await rpc(pair.far(), "tools.call", farToken, {
        call: "tunnels.tunnel",
        input: { port: 3000 },
      })
    ).body;
    const named = await nameOn(pair.home, far);
    await cutOff(pair);
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data.machines,
      (machines) => machines.some((one) => one.kind === "notConnected"),
    );
    await rpc(pair.far(), "tendies.end", pair.far().app, {
      tendy: far,
      why: "shipped",
    });
    const reported = await leapedUntil(
      pair.clock,
      async () =>
        pair.reports.filter((one) =>
          one.startsWith(`What Tunnels does when ${named} ends`),
        ),
      (seen) => seen.length > 0,
    );
    const whileCut = ranOn(pair).filter(([, args]) => args === "stop 3000");
    await between(pair);
    pair.mend();
    const closed = await leapedUntil(
      pair.clock,
      async () => ranOn(pair).filter(([, args]) => args === "stop 3000"),
      (seen) => seen.length > 0,
    );
    const listed = (
      await rpc(pair.home, "tools.call", nearToken, {
        call: "tunnels.list",
        input: {},
      })
    ).body;
    await pair.stop();
    expect(opened).toEqual({
      kind: "done",
      done: { url: "http://localhost:3000" },
    });
    expect(reported[0]).toBe(
      `What Tunnels does when ${named} ends did not finish, and Tend runs it again when a link connects: its tunnels stay up, because the link to the machine you sit at is down, so it got no answer`,
    );
    expect([whileCut, closed, listed]).toEqual([
      [],
      [["local", "stop 3000"]],
      { kind: "done", done: { tunnels: [] } },
    ]);
  };

  test("a Tendy on devbox that opened one and ended while the link was down has it closed at Home when the link returns, with no call from anyone", async () => {
    await leftUpThenClosed(async () => {});
  });

  test("the same, with devbox's daemon restarted between the Tendy's end and the link's return", async () => {
    await leftUpThenClosed(async (pair) => {
      await pair.restartFar();
    });
  });
});

describe("devbox reads a value of a garden above it at Home across the link, at the time of the read", () => {
  const HOLD_WORDS =
    "merges are held while merge-hold is on in this garden or a garden above it: the person turns it off on the board of the garden that holds it";
  const UNREAD_WORDS =
    "a garden above is hosted on another machine and was not read, so a merge-hold there may be on: merges stay held";

  const roleOf = (
    id: string,
    tools: readonly string[],
  ): string => `import { defineRole } from "tend"

export default defineRole({ id: "${id}", tools: ${JSON.stringify(tools)}, listens: [], skills: [], settings: [], secrets: [], board: "board.garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })
`;

  const holdCode = async (): Promise<string> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await rm(`${code}/toolkits/safety-review.ts`);
    await rm(`${code}/roles/safety-reviewer.ts`);
    await writeFile(
      `${code}/toolkits/values.ts`,
      await readFile(join(ROOT, "toolkits/values/index.ts"), "utf8"),
    );
    await writeFile(
      `${code}/toolkits/holds.ts`,
      await readFile(join(ROOT, "tests/own/toolkits/holds/index.ts"), "utf8"),
    );
    await writeFile(`${code}/roles/lead.ts`, roleOf("lead", []));
    await writeFile(
      `${code}/roles/merger.ts`,
      roleOf("merger", ["holds.merge"]),
    );
    return code;
  };

  const startedAs = async (
    pair: Severable,
    role: string,
    parent: TendyId,
    machine: string,
  ): Promise<TendyId> => {
    const started = startedBy(
      await rpcAnswer(pair.home, "tendies.start", pair.home.app, {
        name: null,
        role,
        parent,
        brief: "",
        machine,
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      }),
    );
    if (started === null)
      throw new Error(`no ${role} was started on ${machine}`);
    await listedOn(pair.home, started);
    return started;
  };

  const heldPair = async () => {
    const pair = await linkedPairOn(
      await holdCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "reviewing",
      "dialing",
    );
    const lead = await startedAs(
      pair,
      "lead",
      await homeOf(pair.home),
      "local",
    );
    const merger = await startedAs(pair, "merger", lead, "devbox");
    await until(
      async () => [
        pair.home.program.launches().length,
        pair.far().program.launches().length,
      ],
      (launched) => launched.every((one) => one > 0),
    );
    const made = await rpcAnswer(
      pair.home,
      "tools.call",
      tendyToken(pair.home, 0),
      {
        call: "values.make",
        input: {
          name: "merge-hold",
          label: "Hold merges",
          control: "toggle",
          options: [],
          setting: "on",
          setBy: "person",
          region: "canvas",
        },
      },
    );
    if (made.kind !== "done")
      throw new Error(`the lead made no hold: ${JSON.stringify(made)}`);
    const mergeOn = async (pr: number): Promise<string> => {
      const body = (
        await rpc(pair.far(), "tools.call", tendyToken(pair.far(), 0), {
          call: "holds.merge",
          input: { pr },
        })
      ).body;
      return kindOfBody(body) === "done"
        ? "merged"
        : whyOfBody(body)
            .replace("holds refused holds.merge: ", "")
            .split("\n\n")[0]!;
    };
    const press = async (label: string, to: string): Promise<string> => {
      const pressed = await rpcAnswer(
        pair.home,
        "boards.press",
        pair.home.app,
        {
          board: { kind: "tendy", tendy: lead },
          region: "canvas",
          at: 0,
          label,
          tool: "values.set",
          input: { name: "merge-hold", to },
        },
      );
      return pressed.kind === "refused" ? pressed.refusal.why : pressed.kind;
    };
    return { pair, lead, merger, mergeOn, press };
  };

  test("a hold set on at Home refuses a merge on devbox below it; the person's press at Home lets the very merge run; set on again it refuses at once; and Home keeps the value, devbox none", async () => {
    const { pair, mergeOn, press } = await heldPair();
    const held = await mergeOn(7);
    const off = await press("Turn off", "off");
    const merged = await mergeOn(7);
    const on = await press("Turn on", "on");
    const heldAgain = await mergeOn(8);
    const parts = [await partsOf(pair.home), await partsOf(pair.far())].map(
      (held) =>
        held.some((part) => part.startsWith(partKey(["tools", "values"]))),
    );
    await pair.stop();
    expect([held, off, merged, on, heldAgain]).toEqual([
      HOLD_WORDS,
      "done",
      "merged",
      "done",
      HOLD_WORDS,
    ]);
    expect(parts).toEqual([true, false]);
    expect(pair.reports).toEqual([]);
  });

  test("with the link down, a merge on devbox stays held though the hold at Home is off, in words that say a garden above was not read; once the link is back it runs", async () => {
    const { pair, mergeOn, press } = await heldPair();
    const off = await press("Turn off", "off");
    const merged = await mergeOn(7);
    await cutOff(pair);
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data.machines,
      (machines) => machines.some((one) => one.kind === "notConnected"),
    );
    const whileCut = await leaping(pair.clock, mergeOn(8));
    pair.mend();
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data.machines,
      (machines) => machines.every((one) => one.kind !== "notConnected"),
    );
    const back = await mergeOn(8);
    await pair.stop();
    expect([off, merged, whileCut, back]).toEqual([
      "done",
      "merged",
      UNREAD_WORDS,
      "merged",
    ]);
  });
});

describe("what Safety learned from the person is settings on gardens", () => {
  const PEERS_ALLOWED = [
    { kind: "tool", tier: "allow", pattern: "garden.peers*" },
  ];
  const peersRow = (tier: string, pattern: string): Json => ({
    kind: "tool",
    tier,
    pattern,
  });
  const UNTIL = "2099-01-01T00:00:00.000Z";
  const refusing = (says: string): Json => ({
    says,
    grants: { kind: "refuse", on: "tool", pattern: "garden.peers*" },
    role: null,
    until: UNTIL,
  });
  const SHELF_REPO: RepoOf = () => {
    const repo = fakeRepo();
    repo.serve(parseRemote(SHELF) as Remote);
    return repo;
  };

  const choose = async (
    daemon: Daemon,
    tendy: TendyId,
    id: string,
    value: Json,
  ): Promise<void> => {
    const written = await until(
      async () =>
        (
          await rpc(daemon, "settings.write", daemon.app, {
            tendy,
            id,
            path: [],
            value,
          })
        ).body,
      (body) => kindOfBody(body) === "done",
    );
    if (kindOfBody(written) !== "done")
      throw new Error(JSON.stringify(written));
  };

  const rulesChosen = (
    daemon: Daemon,
    home: TendyId,
    rules: Json,
  ): Promise<void> => choose(daemon, home, "safety-rules.rules", rules);

  const peers = async (daemon: Daemon, token: string): Promise<string> => {
    const body = (
      await rpc(daemon, "tools.call", token, {
        call: "garden.peers",
        input: {},
      })
    ).body;
    return kindOfBody(body) === "done"
      ? "done"
      : whyOfBody(body).trim().split("\n\n")[0]!;
  };

  const refusedBy = (says: string): string =>
    `safety-rules refused garden.peers: Decision "${says}": Matched garden.peers*`;

  const firstRefusal = (
    clock: LeapingClock,
    daemon: () => Daemon,
    token: string,
  ): Promise<string> =>
    leapedUntil(
      clock,
      () => peers(daemon(), token),
      (seen) => seen !== "done",
    );

  test("a decision chosen on the root holds two gardens down, one chosen on a garden holds inside it and not beside it, and the rules chosen at Home allow the rest", async () => {
    const daemon = await buildersAtHome();
    const home = daemon.home;
    await choose(daemon, home, "gate.safety", "reviewing");
    await rulesChosen(daemon, home, PEERS_ALLOWED);
    const outer = await startUnder(daemon, "builder", home);
    await startUnder(daemon, "builder", outer);
    await launched(daemon, 3);
    const [side, outerToken, inner] = [0, 1, 2].map((at) =>
      tendyToken(daemon, at),
    ) as [string, string, string];
    const before = [
      await peers(daemon, outerToken),
      await peers(daemon, inner),
      await peers(daemon, side),
    ];
    await choose(daemon, outer, "safety-rules.decisions", [
      refusing("Not inside the outer garden."),
    ]);
    const onOuter = [
      await peers(daemon, outerToken),
      await peers(daemon, inner),
      await peers(daemon, side),
    ];
    await choose(daemon, outer, "safety-rules.decisions", null);
    await choose(daemon, home, "safety-rules.decisions", [
      refusing("Nobody lists peers."),
    ]);
    await startUnder(daemon, "builder", outer);
    await launched(daemon, 4);
    const onRoot = [
      await peers(daemon, outerToken),
      await peers(daemon, tendyToken(daemon, 3)),
      await peers(daemon, side),
    ];
    await daemon.stop();
    expect(before).toEqual(["done", "done", "done"]);
    expect(onOuter).toEqual([
      "done",
      refusedBy("Not inside the outer garden."),
      "done",
    ]);
    expect(onRoot).toEqual([
      refusedBy("Nobody lists peers."),
      refusedBy("Nobody lists peers."),
      refusedBy("Nobody lists peers."),
    ]);
  });

  test("rules kept at Home as one object still judge; a garden's rows add to Home's inside it and not beside it, and cannot loosen what Home's refuse", async () => {
    const under = await scratch();
    await (await buildersIn(under, NONE)).stop();
    const opened = await openWriter(
      realWorld(),
      `${under}/state`,
      "the compose test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const homePart = partKey(["settings", "home"]);
    await opened.writer.commit(
      (doc) =>
        new Map([
          [
            homePart,
            {
              ...(doc.part(homePart) as { readonly [id: string]: Json }),
              "safety-rules.rules": {
                tend: { tend: { allow: ["garden.peers*"] } },
              },
            },
          ],
        ]),
    );
    await opened.writer.close();
    const daemon = await buildersIn(under, NONE);
    const home = daemon.home;
    await choose(daemon, home, "gate.safety", "reviewing");
    const outer = await startUnder(daemon, "builder", home);
    await startUnder(daemon, "builder", outer);
    await launched(daemon, 3);
    const [side, outerToken, inner] = [0, 1, 2].map((at) =>
      tendyToken(daemon, at),
    ) as [string, string, string];
    const keptWhole = [
      await peers(daemon, outerToken),
      await peers(daemon, inner),
      await peers(daemon, side),
    ];
    await choose(daemon, outer, "safety-rules.rules", [
      peersRow("deny", "garden.peers*"),
    ]);
    const tightened = [
      await peers(daemon, outerToken),
      await peers(daemon, inner),
      await peers(daemon, side),
    ];
    await rulesChosen(daemon, home, [peersRow("deny", "garden.peers*")]);
    await choose(daemon, outer, "safety-rules.rules", [
      peersRow("allow", "garden.peers {}"),
    ]);
    const loosened = [
      await peers(daemon, outerToken),
      await peers(daemon, inner),
      await peers(daemon, side),
    ];
    await daemon.stop();
    const refused = "safety-rules refused garden.peers: Matched garden.peers*";
    expect(keptWhole).toEqual(["done", "done", "done"]);
    expect(tightened).toEqual(["done", refused, "done"]);
    expect(loosened).toEqual([
      refused,
      "garden.peers was refused: This exact call was already refused since the person last spoke.",
      refused,
    ]);
  });

  test("rules and a decision chosen at Home judge a call of a Tendy on devbox; one chosen on a garden on devbox holds there and not at Home; with Home's daemon gone, devbox judges by what it last read", async () => {
    const pair = await linkedPairOn(
      await realRolesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      SHELF_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    await choose(pair.home, home, "repository", SHELF);
    await rulesChosen(pair.home, home, PEERS_ALLOWED);
    await startUnder(pair.home, "builder", home);
    await startOn(pair.home, home, "devbox", "reviewing");
    const garden = await startOn(pair.home, home, "devbox", "reviewing");
    await startOn(pair.home, garden, "devbox", "reviewing");
    const later = await startOn(pair.home, home, "devbox", "reviewing");
    await launched(pair.far(), 4);
    await listedOn(pair.home, later);
    const near = tendyToken(pair.home, 0);
    const [far, gardenToken, inner, untouched] = [0, 1, 2, 3].map((at) =>
      tendyToken(pair.far(), at),
    ) as [string, string, string, string];
    const allowed = await leapedUntil(
      pair.clock,
      async () => [
        await peers(pair.home, near),
        await peers(pair.far(), far),
        await peers(pair.far(), inner),
      ],
      (seen) => seen.every((one) => one === "done"),
    );
    await choose(pair.home, garden, "safety-rules.decisions", [
      refusing("Not in the devbox garden."),
    ]);
    const inGarden = await firstRefusal(pair.clock, pair.far, inner);
    const besideIt = [
      await peers(pair.home, near),
      await peers(pair.far(), far),
      await peers(pair.far(), gardenToken),
    ];
    await choose(pair.home, home, "safety-rules.decisions", [
      refusing("Nobody lists peers."),
    ]);
    const atHome = [
      await firstRefusal(pair.clock, () => pair.home, near),
      await firstRefusal(pair.clock, pair.far, far),
    ];
    await pair.home.stop();
    const homeGone = await peers(pair.far(), untouched);
    await pair.stopFar();
    expect(allowed).toEqual(["done", "done", "done"]);
    expect([inGarden, besideIt]).toEqual([
      refusedBy("Not in the devbox garden."),
      ["done", "done", "done"],
    ]);
    expect(atHome).toEqual([
      refusedBy("Nobody lists peers."),
      refusedBy("Nobody lists peers."),
    ]);
    expect(homeGone).toBe(refusedBy("Nobody lists peers."));
  });

  test("a decision that is not one, written from Home's socket for a garden on devbox, is refused there in the Safety tool's words and nothing is kept", async () => {
    const pair = await linkedPairOn(
      await realRolesCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      SHELF_REPO,
      "reviewing",
      "dialing",
    );
    const home = await homeOf(pair.home);
    await choose(pair.home, home, "repository", SHELF);
    await rulesChosen(pair.home, home, PEERS_ALLOWED);
    await startUnder(pair.home, "builder", home);
    const garden = await startOn(pair.home, home, "devbox", "reviewing");
    await listedOn(pair.home, garden);
    const unpatterned = {
      ...(refusing("Not in the devbox garden.") as object),
      grants: { kind: "refuse", on: "tool", pattern: " " },
    };
    const written = (
      await rpc(pair.home, "settings.write", pair.home.app, {
        tendy: garden,
        id: "safety-rules.decisions",
        path: [],
        value: [unpatterned],
      })
    ).body;
    const listed = await rpcAnswer(
      pair.far(),
      "tendies.settings",
      pair.far().app,
      { tendy: garden },
    );
    await pair.stopFar();
    await pair.home.stop();
    expect([kindOfBody(written), whyOfBody(written)]).toEqual([
      "refused invalid",
      'What Safety allows or refuses, as the person decided cannot take that value: "Not in the devbox garden." (item 1) is not a decision: grants.pattern needs a pattern.',
    ]);
    expect(
      listed.find((one) => String(one.setting.id) === "safety-rules.decisions"),
    ).toMatchObject({ chosen: false, items: [] });
  });
});

describe("the call a program's tool spelling names", () => {
  test("the mail call reads as messages.mail under each spelling a program hands over, and a stranger's tool is left as it came", async () => {
    const loaded = await loadRegistry(
      realWorld().files,
      (path) => import(path),
      [resolve(import.meta.dir, "../../..")],
      DERIVED_PROVIDED,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const named = callOf(() => loaded.registry);
    expect(
      [
        "messages_mail",
        "mcp__tend_0123456789abcdef__messages_mail",
        "github/create_issue",
      ].map(named),
    ).toEqual(["messages.mail", "messages.mail", "github/create_issue"]);
  });

  test("a call spelled by Tend's server under an older launch's name, a namespace or dots reads as Tend's call, and one no toolkit declares names Tend or its own server", async () => {
    const loaded = await loadRegistry(
      realWorld().files,
      (path) => import(path),
      [resolve(import.meta.dir, "../../..")],
      DERIVED_PROVIDED,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const named = callOf(() => loaded.registry);
    expect(
      [
        "mcp__tend_00__messages_mail",
        "tend_0011.messages_mail",
        "mcp__tend_c760616877896d14__messages.mail",
        "mcp__tend_c760616877896d14__nobody.here",
        "mcp__github__messages_mail",
      ].map(named),
    ).toEqual([
      "messages.mail",
      "messages.mail",
      "messages.mail",
      "Tend · nobody.here",
      "github · messages_mail",
    ]);
  });
});

describe("the set-up flow's two reads: the ssh hosts the machine you sit at knows, and the programs a machine has", () => {
  type Shaped = {
    readonly reads: string[];
    readonly home: string;
    readonly bins: { readonly near: string; readonly far: string };
  };

  const programAt = async (path: string, mode: number): Promise<void> => {
    await writeFile(path, "#!/bin/sh\n");
    await chmod(path, mode);
  };

  const shapedWorld = async (): Promise<Shaped> => {
    const home = await scratch();
    const near = await scratch();
    const far = await scratch();
    await mkdir(`${home}/.ssh`);
    await writeFile(
      `${home}/.ssh/config`,
      "Host devbox studio\n  HostName 10.0.0.2\nHost *\nInclude work.conf\n",
    );
    await writeFile(`${home}/.ssh/work.conf`, "Host lab\n");
    await programAt(`${near}/claude`, 0o755);
    await programAt(`${far}/opencode`, 0o755);
    await programAt(`${far}/pi`, 0o644);
    const shaped: Shaped = { reads: [], home, bins: { near, far } };
    shaping.world = (world, machine) => {
      const vars = {
        HOME: home,
        PATH: machine.kind === "dialing" ? `${near}:/no/such/folder` : far,
      };
      const read = (path: string) => {
        shaped.reads.push(path);
        return world.files.read(path);
      };
      return {
        ...world,
        env: {
          vars: () => vars,
          var: (name) => vars[name as keyof typeof vars] ?? null,
        },
        files: { ...world.files, read },
      };
    };
    return shaped;
  };

  const unshaped = (): void => {
    shaping.world = (world) => world;
  };

  const underSsh = (shaped: Shaped): readonly string[] =>
    shaped.reads.filter((path) => path.includes("/.ssh/"));

  test("a fresh daemon reads no file under .ssh as it starts; asked, it answers the plain aliases of the config and the files it includes, and nothing else of them", async () => {
    const shaped = await shapedWorld();
    try {
      const under = await scratch();
      const daemon = await socketOf(await composedAs(UNTOLD, under, []), under);
      const atStart = [...underSsh(shaped)];
      const hosts = await rpc(daemon, "machines.hosts", daemon.app, {});
      const byTendy = await rpc(daemon, "machines.hosts", null, {});
      await daemon.stop();
      expect(atStart).toEqual([]);
      expect(hosts.body).toEqual({
        hosts: ["devbox", "studio", "lab"],
        notes: [],
      });
      expect(underSsh(shaped)).toEqual([
        `${shaped.home}/.ssh/config`,
        `${shaped.home}/.ssh/work.conf`,
      ]);
      expect(byTendy.status).not.toBe(200);
    } finally {
      unshaped();
    }
  });

  test("a daemon on a linked machine refuses the hosts read in words and reads no file under .ssh", async () => {
    const shaped = await shapedWorld();
    try {
      const under = await scratch();
      const daemon = await socketOf(
        await composedAs(
          linkedAs(mintLinkCredential(realWorld()), () => {}),
          under,
          [],
        ),
        under,
      );
      const hosts = await rpc(daemon, "machines.hosts", daemon.app, {});
      await daemon.stop();
      expect([
        hosts.status,
        (hosts.body as { readonly error: { readonly why: string } }).error.why,
      ]).toEqual([
        400,
        "the ssh hosts are read on the machine you sit at, and devbox is a machine it links",
      ]);
      expect(underSsh(shaped)).toEqual([]);
    } finally {
      unshaped();
    }
  });

  test("daemon.report is answered by the machine it names: Home reads its own and devbox's across the link, an unlinked machine is refused in words, and a cut link says so", async () => {
    const pair = await linkedPair("yolo");
    try {
      const here = await rpc(pair.home, "daemon.report", pair.home.app, {
        machine: "local",
      });
      const there = await rpc(pair.home, "daemon.report", pair.home.app, {
        machine: "devbox",
      });
      const farOwn = await rpc(pair.far(), "daemon.report", pair.far().app, {
        machine: "devbox",
      });
      const nowhere = await rpc(pair.home, "daemon.report", pair.home.app, {
        machine: "attic",
      });
      await pair.cut();
      const cut = await rpc(pair.home, "daemon.report", pair.home.app, {
        machine: "devbox",
      });
      const why = (answer: { readonly body: unknown }): string =>
        (answer.body as { readonly error: { readonly why: string } }).error.why;
      expect([here.status, there.status, farOwn.status]).toEqual([
        200, 200, 200,
      ]);
      expect(there.body).toEqual(farOwn.body);
      expect((here.body as { readonly startedAt: string }).startedAt).not.toBe(
        (there.body as { readonly startedAt: string }).startedAt,
      );
      expect([nowhere.status, why(nowhere)]).toEqual([
        404,
        "Tend links no machine attic, so daemon.report is not asked there",
      ]);
      expect(why(cut)).toBe("the link to devbox is down, so it got no answer");
    } finally {
      await pair.stop();
    }
  });

  test("the folders under a path are answered by the machine asked, across the link too, by the names of folders alone, and only to the app", async () => {
    const pair = await linkedPair("yolo");
    try {
      const under = await scratch();
      await mkdir(join(under, "code", "tend"), { recursive: true });
      await mkdir(join(under, ".config"));
      await writeFile(join(under, "notes.txt"), "the shelf's plans");
      const here = await rpc(pair.home, "folders.list", pair.home.app, {
        on: { kind: "machine", machine: "local" },
        at: under,
      });
      const there = await rpc(pair.home, "folders.list", pair.home.app, {
        on: { kind: "machine", machine: "devbox" },
        at: under,
      });
      const gone = await rpc(pair.home, "folders.list", pair.home.app, {
        on: { kind: "machine", machine: "devbox" },
        at: join(under, "gone"),
      });
      const home = await homeOf(pair.home);
      const ofHome = await rpc(pair.home, "folders.list", pair.home.app, {
        on: { kind: "garden", garden: home },
        at: under,
      });
      await startOn(pair.home, home, "local", "yolo");
      const byTendy = await rpc(
        pair.home,
        "folders.list",
        tendyToken(pair.home, 0),
        { on: { kind: "machine", machine: "local" }, at: under },
      );
      const why = (answer: { readonly body: unknown }): string =>
        (answer.body as { readonly error: { readonly why: string } }).error.why;
      expect([here.status, there.status, ofHome.status]).toEqual([
        200, 200, 200,
      ]);
      expect(
        [here.body, there.body, ofHome.body].map(
          (body) => (body as { readonly folders: unknown }).folders,
        ),
      ).toEqual([
        [".config", "code"],
        [".config", "code"],
        [".config", "code"],
      ]);
      expect(JSON.stringify([here.body, there.body]).includes("notes")).toBe(
        false,
      );
      expect([gone.status, why(gone)]).toEqual([
        400,
        `${join(under, "gone")} is not there`,
      ]);
      expect([byTendy.status, why(byTendy)]).toEqual([
        401,
        "folders.list is the app's to call, with its own credential",
      ]);
    } finally {
      await pair.stop();
    }
  });

  test("the programs found on a machine's launch PATH are read on this daemon and asked of devbox across the link: a program by its path, a file that is not a program passed over, the rest missing", async () => {
    const shaped = await shapedWorld();
    try {
      const pair = await linkedPair("yolo");
      const here = await rpc(pair.home, "machines.programs", pair.home.app, {
        machine: "local",
      });
      const there = await rpc(pair.home, "machines.programs", pair.home.app, {
        machine: "devbox",
      });
      const nowhere = await rpc(pair.home, "machines.programs", pair.home.app, {
        machine: "attic",
      });
      await pair.stop();
      expect(here.body).toEqual([
        {
          kind: "found",
          adapter: "claude-code",
          called: "Claude Code",
          path: `${shaped.bins.near}/claude`,
        },
        { kind: "missing", adapter: "pi", called: "Pi" },
        { kind: "missing", adapter: "opencode", called: "OpenCode" },
        { kind: "missing", adapter: "antigravity", called: "Antigravity" },
      ]);
      expect(there.body).toEqual([
        { kind: "missing", adapter: "claude-code", called: "Claude Code" },
        { kind: "missing", adapter: "pi", called: "Pi" },
        {
          kind: "found",
          adapter: "opencode",
          called: "OpenCode",
          path: `${shaped.bins.far}/opencode`,
        },
        { kind: "missing", adapter: "antigravity", called: "Antigravity" },
      ]);
      expect([
        nowhere.status,
        (nowhere.body as { readonly error: { readonly why: string } }).error
          .why,
      ]).toEqual([
        404,
        "Tend links no machine attic, so machines.programs is not asked there",
      ]);
    } finally {
      unshaped();
    }
  });
});

describe("files given to a Tendy through the composed daemon", () => {
  test("a file uploaded in pieces and said with words reaches the program by its path, an image inline, the row names both, and forgetting the Tendy removes them", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const notes = await uploadOver(daemon, tendy, "notes.txt", "text/plain", [
      new TextEncoder().encode("first half, "),
      new TextEncoder().encode("second half"),
    ]);
    const image = await uploadOver(daemon, tendy, "dot.png", "image/png", [
      PNG,
    ]);
    daemon.program.play([{ kind: "say", text: "read them" }]);
    const said = (
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy,
        words: "look at these",
        id: sayOf("look at these"),
        goes: "now",
        files: [notes.id, image.id],
        pointed: [],
      })
    ).body as { kind: string };
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const delivered = daemon.program.deliveries().at(-1)!;
    const kept = await readFile(delivered.attachments[0]!.path, "utf8");
    const discardSent = (
      await rpc(daemon, "files.discard", daemon.app, { tendy, file: notes.id })
    ).body as { kind: string };
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    const forgotten = (
      await rpc(daemon, "tendies.forget", daemon.app, { tendy })
    ).body as { kind: string };
    const left = await stat(
      join(daemon.under, "conversations", tendy, "files"),
    ).then(
      () => "there",
      () => "gone",
    );
    await daemon.stop();
    expect([said.kind, kept, delivered.text]).toEqual([
      "done",
      "first half, second half",
      "look at these",
    ]);
    expect(
      delivered.attachments.map((one) => [
        one.name,
        one.mimeType,
        one.sizeBytes,
        one.path.startsWith(
          join(daemon.under, "conversations", tendy, "files"),
        ),
        one.base64,
      ]),
    ).toEqual([
      ["notes.txt", "text/plain", 23, true, null],
      ["dot.png", "image/png", 8, true, Buffer.from(PNG).toString("base64")],
    ]);
    expect(rows[0]).toEqual({
      kind: "person",
      words: "look at these",
      id: sayOf("look at these"),
      files: [
        { name: "notes.txt", mimeType: "text/plain", sizeBytes: 23 },
        { name: "dot.png", mimeType: "image/png", sizeBytes: 8 },
      ],
      pointed: [],
      how: { kind: "typed", from: "here" },
    });
    expect([discardSent.kind, forgotten.kind, left]).toEqual([
      "refused",
      "done",
      "gone",
    ]);
  });

  test("cards picked on boards reach the program as named lines, the other Tendy's marked by who drew it, and the row keeps the same lines", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const other = await startBuilder(daemon);
    daemon.program.play([{ kind: "say", text: "seen" }]);
    const pointed = [
      { tendy, about: { kind: "part", name: "Plan", on: { kind: "page" } } },
      {
        tendy: other,
        about: {
          kind: "part",
          name: "Notes",
          on: { kind: "element", selector: "li", quote: "ship it" },
        },
      },
    ] as const;
    const said = (
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy,
        words: "what are these?",
        id: sayOf("what are these?"),
        goes: "now",
        files: [],
        pointed,
      })
    ).body as { kind: string };
    const rows = await until(
      () => rowsOf(daemon, tendy),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const delivered = daemon.program.deliveries().at(-1)!;
    const otherName = (
      await rpcAnswer(daemon, "tendies.list", daemon.app, {})
    ).find((one) => one.id === other)!.name;
    await daemon.stop();
    const lines = [
      "Plan",
      `the words “ship it” in Notes, drawn by ${otherName}`,
    ];
    expect([said.kind, delivered.text, delivered.pointed]).toEqual([
      "done",
      "what are these?",
      lines,
    ]);
    expect(rows[0]).toEqual({
      kind: "person",
      words: "what are these?",
      id: sayOf("what are these?"),
      files: [],
      pointed: lines,
      how: { kind: "typed", from: "here" },
    });
  });

  test("a say naming a file kept for another Tendy is refused in words and reaches no program, and files alone with no words are said", async () => {
    const daemon = await started("yolo");
    const one = await startBuilder(daemon);
    const other = await startBuilder(daemon);
    const theirs = await uploadOver(daemon, other, "theirs.txt", "text/plain", [
      new TextEncoder().encode("not yours"),
    ]);
    const refusedSay = (
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy: one,
        words: "read it",
        id: sayOf("read it"),
        goes: "now",
        files: [theirs.id],
        pointed: [],
      })
    ).body;
    const before = daemon.program.deliveries().length;
    daemon.program.play([{ kind: "say", text: "seen" }]);
    const alone = (
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy: other,
        words: "",
        id: sayOf("alone"),
        goes: "now",
        files: [theirs.id],
        pointed: [],
      })
    ).body as { kind: string };
    await until(
      () => rowsOf(daemon, other),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const after = daemon.program.deliveries();
    await daemon.stop();
    expect(refusedSay).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `Tend keeps no file ${theirs.id} for ${one}.`,
      },
    });
    expect([
      before,
      alone.kind,
      after.at(-1)!.text,
      after.at(-1)!.attachments.map((file) => file.name),
    ]).toEqual([0, "done", "", ["theirs.txt"]]);
  });

  test("an upload and a say with files for a Tendy on a linked machine are kept by that machine's daemon, and its program reads the file there", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const file = await uploadOver(pair.home, far, "far.txt", "text/plain", [
      new TextEncoder().encode("on devbox"),
    ]);
    pair.far().program.play([{ kind: "say", text: "read it there" }]);
    const said = (
      await rpc(pair.home, "tendies.say", pair.home.app, {
        tendy: far,
        words: "read this",
        id: sayOf("read this"),
        goes: "now",
        files: [file.id],
        pointed: [],
      })
    ).body as { kind: string };
    const rows = await until(
      () => rowsOf(pair.home, far),
      (seen) => seen.some((row) => row.kind === "agent"),
    );
    const delivered = pair.far().program.deliveries().at(-1)!;
    const there = await readFile(delivered.attachments[0]!.path, "utf8");
    const homeHas = await stat(
      join(pair.home.under, "conversations", far),
    ).then(
      () => "there",
      () => "gone",
    );
    await pair.stop();
    expect([
      said.kind,
      there,
      delivered.attachments[0]!.path.startsWith(pair.far().under),
      homeHas,
    ]).toEqual(["done", "on devbox", true, "gone"]);
    expect(rows[0]).toEqual({
      kind: "person",
      words: "read this",
      id: sayOf("read this"),
      files: [{ name: "far.txt", mimeType: "text/plain", sizeBytes: 9 }],
      pointed: [],
      how: { kind: "typed", from: "here" },
    });
  });
});

describe("three daemons: the dialing one and two it links, each on its own folder", () => {
  test("with Home on the dialing machine, a Builder started through it on each linked machine runs there alone; each linked daemon lists Home and its own Builder", async () => {
    const three = await linkedThreeOn(ACCEPTANCE, () => imported, DIALING_HOME);
    const root = await homeOf(three.home());
    const started = [
      startedBy(await startedThere(three.home(), root, "devbox")),
      startedBy(await startedThere(three.home(), root, "box2")),
    ];
    const atHome = await leapedUntil(
      three.clock,
      () => treeOn(three.home()),
      (tree) => tree.length === 3,
    );
    const onEach = [
      await leapedUntil(
        three.clock,
        () => treeOn(three.far(DEVBOX)),
        (tree) => tree.length === 2,
      ),
      await leapedUntil(
        three.clock,
        () => treeOn(three.far(BOX2)),
        (tree) => tree.length === 2,
      ),
    ];
    const launches = [
      three.home().program.launches().length,
      three.far(DEVBOX).program.launches().length,
      three.far(BOX2).program.launches().length,
    ];
    const unders = new Set([
      three.home().under,
      three.far(DEVBOX).under,
      three.far(BOX2).under,
    ]).size;
    await three.stop();
    const [devboxOne, box2One] = started;
    expect(atHome).toEqual(
      [
        `${root} - local`,
        `${devboxOne} ${root} devbox`,
        `${box2One} ${root} box2`,
      ].sort(),
    );
    expect(onEach).toEqual([
      [`${root} - local`, `${devboxOne} ${root} devbox`].sort(),
      [`${root} - local`, `${box2One} ${root} box2`].sort(),
    ]);
    expect([launches, unders, three.reports]).toEqual([[0, 1, 1], 3, []]);
  });
});

describe("with three machines, a linked daemon learns where Home runs from the machine you sit at", () => {
  const homeOnBox2 = async (): Promise<Three> =>
    linkedThreeOn(await vaultCode(), BUILT_THREE, BOX2);

  const safetyOf = async (daemon: Daemon, tendy: TendyId) =>
    listedOf(
      (await rpc(daemon, "tendies.settings", daemon.app, { tendy })).body,
    ).find(([id]) => id === "gate.safety");

  test("Home started on box2 from the dialing machine's socket: devbox then refuses a second Home on its own socket, naming box2, takes a Builder started there under Home, shows the tree and reads the Builder's settings up to the root, and from devbox whether it is reviewed; and again after each of the three daemons restarts", async () => {
    const three = await homeOnBox2();
    const root = await homeOf(three.home());
    const given = await rpc(
      three.far(BOX2),
      "settings.secret",
      three.far(BOX2).app,
      { id: "vault.key", value: "s3cret-on-box2" },
    );
    const initial = three.far(DEVBOX);
    await leapedUntil(
      three.clock,
      async () => ({
        tree: await treeOn(initial),
        programs: (
          await rpcAnswer(initial, "settings.list", initial.app, {})
        ).find((one) => one.setting.id === "programs")?.from,
      }),
      ({ tree, programs }) =>
        tree.some((line) => line.startsWith(`${root} `)) &&
        programs?.kind === "chosen" &&
        programs.at === root,
    );
    const started = await startedThere(initial, root, "devbox");
    const builder = startedBy(started);
    if (builder === null) throw new Error(JSON.stringify(started));
    const tree = [`${root} - box2`, `${builder} ${root} devbox`].sort();
    const seen: (readonly [string, string, readonly string[], unknown])[] = [];
    const look = async (when: string): Promise<void> => {
      const devbox = three.far(DEVBOX);
      const shown = await leapedUntil(
        three.clock,
        () => treeOn(devbox),
        (now) => JSON.stringify(now) === JSON.stringify(tree),
      );
      const second = await rpc(devbox, "tendies.startHome", devbox.app, {
        machine: "devbox",
      });
      seen.push([
        when,
        whyOfBody(second.body),
        shown,
        await safetyOf(devbox, builder),
      ]);
    };
    await look("at first");
    await three.restartHome();
    await look("after the dialing daemon restarts");
    await three.restartFar(BOX2);
    await look("after box2 restarts");
    await three.restartFar(DEVBOX);
    await look("after devbox restarts");
    await three.stop();
    const kept = [
      await stateText(three.home()),
      await stateText(three.far(DEVBOX)),
    ];
    expect([kindOfBody(given.body), kindOfBody(started)]).toEqual([
      "done",
      "done",
    ]);
    expect(seen).toEqual(
      [
        "at first",
        "after the dialing daemon restarts",
        "after box2 restarts",
        "after devbox restarts",
      ].map((when) => [
        when,
        ROOTED("box2"),
        tree,
        ["gate.safety", "reviewing", false],
      ]),
    );
    expect(kept.map((text) => text.includes("s3cret"))).toEqual([false, false]);
    expect(three.reports).toEqual([]);
  });

  test("a second Home is refused on each linked machine's own socket, for itself and for the other, naming box2, and the dialing daemon sees one root", async () => {
    const three = await homeOnBox2();
    const root = await homeOf(three.home());
    await leapedUntil(
      three.clock,
      () => treeOn(three.far(DEVBOX)),
      (tree) => tree.some((line) => line.startsWith(`${root} `)),
    );
    const asked: readonly (readonly [MachineId, string])[] = [
      [DEVBOX, "devbox"],
      [DEVBOX, "box2"],
      [BOX2, "box2"],
      [BOX2, "devbox"],
    ];
    const answers = await Promise.all(
      asked.map(async ([on, machine]) =>
        whyOfBody(
          (
            await rpc(three.far(on), "tendies.startHome", three.far(on).app, {
              machine,
            })
          ).body,
        ),
      ),
    );
    const roots = (await linesOf(three.home()))
      .filter((one) => one.parent === null)
      .map((one) => [one.id, one.machine]);
    await three.stop();
    expect(answers).toEqual(asked.map(() => ROOTED("box2")));
    expect(roots).toEqual([[root, "box2"]]);
    expect(three.reports).toEqual([]);
  });

  test("Tendies ended on devbox while Home runs on box2 wait on one card in Home at the machine you sit at, and from there one is deleted and one kept, and a card is cleared", async () => {
    const three = await linkedThreeOn(await reachCode(), BUILT_THREE, BOX2);
    const home = three.home();
    const root = await homeOf(home);
    const lead = await startOn(home, root, "devbox", "yolo");
    const token = lastToken(three.far(DEVBOX));
    const endOn = async (): Promise<string> => {
      const child = await startOn(home, lead, "devbox", "yolo");
      const name = await nameOn(home, child);
      const ended = await rpcAnswer(three.far(DEVBOX), "tools.call", token, {
        call: "reach.end",
        input: { tendy: child },
      });
      expect(kindOfBody(ended)).toBe("done");
      return name;
    };
    const cardOf = (count: number) =>
      leapedUntil(
        three.clock,
        () => endedCardOf(home, root),
        (card) => (card === null ? 0 : questionsOf(card).length) === count,
      );
    const archivedOf = async (names: readonly string[]) =>
      (
        await rpcAnswer(
          three.far(DEVBOX),
          "tendies.archived",
          three.far(DEVBOX).app,
          {},
        )
      )
        .filter((one) => names.includes(one.name))
        .map((one) => [one.name, one.deletion]);
    const [first, second] = [await endOn(), await endOn()];
    const card = (await cardOf(2))!;
    const answered = await rpc(home, "asks.answer", home.app, {
      ask: card.id,
      version: card.version,
      replies: ["Delete", "Keep"].map((label) => ({
        kind: "picked",
        labels: [label],
        words: "",
      })),
    });
    await cardOf(0);
    const third = await endOn();
    const next = (await cardOf(1))!;
    const cleared = await rpc(home, "asks.dismiss", home.app, { ask: next.id });
    await cardOf(0);
    const archived = await leapedUntil(
      three.clock,
      () => archivedOf([first, second, third]),
      (seen) => seen.every(([, deletion]) => deletion === null),
    );
    const leadName = await nameOn(home, lead);
    await three.stop();
    expect(
      questionsOf(card).map((one) => one.question.split("\n").slice(0, 2)),
    ).toEqual(
      [first, second].map((name) => [
        `Delete ${name} for good?`,
        `It grew in ${leadName}.`,
      ]),
    );
    expect([answered.status, cleared.status]).toEqual([200, 200]);
    expect([...archived].sort()).toEqual(
      [
        [second, null],
        [third, null],
      ].sort(),
    );
    expect(three.reports).toEqual([]);
  });

  test("asked on devbox, which has no link to box2, a call about Home's board is refused naming both machines and saying to ask it on the machine you sit at; nothing waits for it", async () => {
    const three = await homeOnBox2();
    const root = await homeOf(three.home());
    const devbox = three.far(DEVBOX);
    await leapedUntil(
      three.clock,
      () => treeOn(devbox),
      (tree) => tree.some((line) => line.startsWith(`${root} `)),
    );
    const proposed = await rpc(devbox, "boards.propose", devbox.app, {
      board: { kind: "home" },
      edit: { kind: "remove", region: "asks" },
    });
    const locked = await rpc(devbox, "boards.lock", devbox.app, {
      board: { kind: "home" },
    });
    const { data } = await firstData(devbox);
    await three.stop();
    const words = (procedure: string) =>
      `${procedure} is about ${root}, which runs on box2, and devbox has no link to box2: only the machine you sit at links every machine, so ask it there`;
    expect([proposed.body, locked.body]).toEqual([
      { error: { kind: "unknown", why: words("boards.propose") } },
      { error: { kind: "unknown", why: words("boards.lock") } },
    ]);
    expect(data.waiting).toEqual([]);
  });
});

describe("a call across the link is judged after the receiver has read what its sender had listed when it sent it", () => {
  const narrowed = async (): Promise<Severable> => {
    const pair = await linkedPair("yolo");
    await writtenAtHome(pair.home, "programs", ONLY_HERE_PROGRAMS);
    await leapedUntil(
      pair.clock,
      () => programsOn(pair.far()),
      (seen) => JSON.stringify(seen) === JSON.stringify(ONLY_HERE_PROGRAMS),
    );
    return pair;
  };

  const widened = async (pair: Severable): Promise<void> => {
    await writtenAtHome(pair.home, "programs", STAND_IN_PROGRAMS);
  };

  test("the composer reads the host’s new program choices after a lost listing without a second press", async () => {
    const pair = await linkedPair("yolo");
    try {
      const far = await startOn(
        pair.home,
        await homeOf(pair.home),
        "devbox",
        "yolo",
      );
      await listedOn(pair.home, far);
      const read = () =>
        rpcAnswer(pair.home, "tendies.hosting", pair.home.app, { tendy: far });
      const before = await read();
      expect(before.programs.map((one) => one.name)).toContain(
        ProgramName.spelled("stand-in-devbox"),
      );
      pair.holdListings();
      await writtenAtHome(pair.home, "programs", ONLY_HERE_PROGRAMS);
      const request = read();
      expect(
        await until(
          async () => pair.loseHeldListings(),
          (lost) => lost > 0,
        ),
      ).toBeGreaterThan(0);
      const now = await leaping(pair.clock, request);
      expect(now.programs.map((one) => one.name)).toEqual([
        ProgramName.spelled("stand-in"),
      ]);
      expect(now.displayName).toBe(before.displayName);
    } finally {
      pair.letListingsGo();
      await pair.stop();
    }
  });

  test("programs chosen at Home and a start on devbox that needs them, sent in the same moment with devbox's read of Home's listing held: the start waits, and is accepted once the listing is let through", async () => {
    const pair = await narrowed();
    const root = await homeOf(pair.home);
    const before = await startAsked(pair.home, root, "devbox");
    pair.holdListings();
    await widened(pair);
    const asked = startAsked(pair.home, root, "devbox");
    const [meanwhile] = await stillWaiting(pair.clock, [asked]);
    pair.letListingsGo();
    const answer = await asked;
    await pair.stop();
    expect([kindOfBody(before), meanwhile, kindOfBody(answer)]).toEqual([
      "refused invalid",
      "waiting",
      "done",
    ]);
  });

  test("with devbox's read held for twenty seconds the start waits for it and is accepted, once", async () => {
    const pair = await narrowed();
    const root = await homeOf(pair.home);
    pair.holdListings();
    await widened(pair);
    const asked = startAsked(pair.home, root, "devbox");
    const began = pair.clock.now();
    let settled = false;
    void asked.then(() => {
      settled = true;
    });
    await leapedUntil(
      pair.clock,
      async () => pair.clock.now() - began,
      (waited) => waited >= 2 * LISTED_WAIT_MS,
    );
    const meanwhile = [settled, pair.far().program.launches().length];
    pair.letListingsGo();
    const answer = await leaping(pair.clock, asked);
    const launched = pair.far().program.launches().length;
    await pair.stop();
    expect([meanwhile, kindOfBody(answer), launched]).toEqual([
      [false, 0],
      "done",
      1,
    ]);
  });

  test("with devbox's read held past thirty seconds the start is refused in one sentence naming both machines and that nothing was done, and sent again once the listing is let through it is accepted", async () => {
    const pair = await narrowed();
    const root = await homeOf(pair.home);
    pair.holdListings();
    await widened(pair);
    const began = pair.clock.now();
    const refusedAnswer = await leaping(
      pair.clock,
      startAsked(pair.home, root, "devbox"),
    );
    const waited = pair.clock.now() - began;
    const launched = pair.far().program.launches().length;
    pair.letListingsGo();
    const again = await startAsked(pair.home, root, "devbox");
    await pair.stop();
    expect([
      kindOfBody(refusedAnswer),
      whyOfBody(refusedAnswer),
      waited >= 3 * LISTED_WAIT_MS,
      launched,
    ]).toEqual([
      "refused machine",
      UNREAD("devbox", "the machine you sit at"),
      true,
      0,
    ]);
    expect(kindOfBody(again)).toBe("done");
  });

  test("a call kept on the waiting list that meets the bound when it is asked again settles as refused with those words, and stays listed so", async () => {
    const pair = await linkedPair("yolo");
    const root = await homeOf(pair.home);
    const far = await startOn(pair.home, root, "devbox", "yolo");
    await cutOff(pair);
    const kept = await rpc(pair.home, "tendies.say", pair.home.app, {
      tendy: far,
      words: "while the link was down",
      id: sayOf("while the link was down"),
      goes: "now",
      files: [],
      pointed: [],
    });
    pair.holdListings();
    await writtenAtHome(pair.home, "listeners", "on");
    pair.mend();
    const settled = await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.home)).data.waiting,
      (waiting) => waiting.some((one) => one.refused !== null),
    );
    pair.letListingsGo();
    await pair.stop();
    expect(kept.status).toBe(202);
    expect(
      settled.map((one) => [one.procedure, one.refused?.why ?? null]),
    ).toEqual([["tendies.say", UNREAD("devbox", "the machine you sit at")]]);
  });

  test("on three machines, a start from the dialing machine to each linked one waits for that machine's read and is accepted once it is let through", async () => {
    const three = await linkedThreeOn(ACCEPTANCE, () => imported, DIALING_HOME);
    const home = three.home();
    const root = await homeOf(home);
    await writtenAtHome(home, "programs", ONLY_HERE_PROGRAMS);
    for (const machine of [DEVBOX, BOX2])
      await leapedUntil(
        three.clock,
        () => programsOn(three.far(machine)),
        (seen) => JSON.stringify(seen) === JSON.stringify(ONLY_HERE_PROGRAMS),
      );
    three.holdListings();
    await writtenAtHome(home, "programs", THREE_PROGRAMS);
    const asked = [
      startAsked(home, root, "devbox"),
      startAsked(home, root, "box2"),
    ];
    const meanwhile = await stillWaiting(three.clock, asked);
    three.letListingsGo();
    const answers = await Promise.all(asked);
    await three.stop();
    expect([meanwhile, answers.map((one) => kindOfBody(one))]).toEqual([
      ["waiting", "waiting"],
      ["done", "done"],
    ]);
  });
});

describe("a file a Tendy gives the person, through the composed daemons", () => {
  test("a Tendy on a linked machine gives a file there, and it lands here in Downloads/Tend under its name, byte for byte", async () => {
    const pair = await linkedPair("yolo");
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const work = await scratch();
    const sent = new Uint8Array(300_000).map((_, at) => at % 251);
    await writeFile(join(work, "sheet.bin"), sent);
    const given = await gaveFrom(
      pair.far(),
      lastToken(pair.far()),
      join(work, "sheet.bin"),
      "The numbers",
    );
    const landed = await until(
      () => downloadsOn(pair.home),
      (seen) => seen.some((one) => one.kind === "done"),
    );
    const named = await nameOn(pair.home, far);
    const bytes = new Uint8Array(await readFile(pathOf(landed[0]!)));
    const farHas = (await rpc(pair.far(), "downloads.list", pair.far().app, {}))
      .body;
    await pair.stop();
    expect(given.kind === "done" ? (given.done as Json) : given).toEqual({
      id: expect.any(String),
      name: "sheet.bin",
      bytes: 300_000,
    });
    expect(
      landed.map((one) => [
        one.kind,
        one.name,
        one.bytes,
        one.named,
        one.label,
        pathOf(one).endsWith(`/Downloads/Tend/${named}/sheet.bin`),
      ]),
    ).toEqual([["done", "sheet.bin", 300_000, named, "The numbers", true]]);
    expect(Buffer.from(bytes).equals(Buffer.from(sent))).toBe(true);
    expect(farHas).toEqual({
      error: {
        kind: "invalid",
        why: "downloads run on the machine the person sits at, and this daemon is one it links",
      },
    });
  });

  test("a Tendy on this machine gives a file, it is copied here with no call, and two gives of the same name land side by side, one under (2), each with its own bytes", async () => {
    const daemon = await started("yolo");
    const tendy = await startBuilder(daemon);
    const token = lastToken(daemon);
    const work = await scratch();
    await writeFile(join(work, "notes.txt"), "first");
    await gaveFrom(daemon, token, join(work, "notes.txt"), "one");
    await writeFile(join(work, "notes.txt"), "second");
    await gaveFrom(daemon, token, join(work, "notes.txt"), "two");
    const landed = await until(
      () => downloadsOn(daemon),
      (seen) => seen.filter((one) => one.kind === "done").length === 2,
    );
    const named = await nameOn(daemon, tendy);
    const byGive = [...landed].sort((one, other) =>
      String(one.label).localeCompare(String(other.label)),
    );
    const read = await Promise.all(
      byGive.map(async (one) => [
        one.label,
        await readFile(pathOf(one), "utf8"),
      ]),
    );
    await daemon.stop();
    expect(
      landed
        .map((one) =>
          pathOf(one).slice(pathOf(one).indexOf("/Downloads/Tend/")),
        )
        .sort(),
    ).toEqual([
      `/Downloads/Tend/${named}/notes (2).txt`,
      `/Downloads/Tend/${named}/notes.txt`,
    ]);
    expect(read).toEqual([
      ["one", "first"],
      ["two", "second"],
    ]);
  });

  test("over its link a daemon lists and reads its gives only in Tend's hand: in the person's it is refused at the door, in a Tendy's by the handler", async () => {
    const under = await scratch();
    const credential = mintLinkCredential(realWorld());
    const daemon = await daemonOf(
      await composedAs(
        linkedAs(credential, () => {}),
        under,
        [],
      ),
      under,
    );
    const life = new AbortController();
    const near = listingNear(
      socketPipe(installUnder(under).linkSocket, realWorld().sockets),
      credential,
      life.signal,
    );
    const asked = { machine: "devbox", after: -1, waitMs: 0 };
    const inTends = await near.request(
      "g-1",
      { kind: "tend" },
      "files.given",
      asked,
      null,
    );
    const inPersons = await near.request(
      "g-2",
      { kind: "person" },
      "files.given",
      asked,
      null,
    );
    const inTendys = await near.request(
      "g-3",
      { kind: "tendy", tendy: TendyId.spelled("t-stranger") },
      "files.given",
      asked,
      null,
    );
    const readInTendys = await near.request(
      "g-4",
      { kind: "tendy", tendy: TendyId.spelled("t-stranger") },
      "files.read",
      { machine: "devbox", id: "g-1", offset: 0, length: 1 },
      null,
    );
    life.abort();
    await daemon.stop();
    const answerOf = (one: typeof inTends): Json =>
      one.kind === "answered" ? one.value : one.fault.reason;
    const refusedInTendys = {
      kind: "refused",
      error: "invalid",
      why: "the files a machine gives are read in Tend's hand alone, by the daemon on the machine the person sits at",
    };
    expect([
      answerOf(inTends),
      answerOf(inPersons),
      answerOf(inTendys),
      answerOf(readInTendys),
    ]).toEqual([
      { kind: "read", answer: { revision: 0, files: [] } },
      "files.given is the runtime's to call, in a Tendy's hand or Tend's",
      refusedInTendys,
      refusedInTendys,
    ]);
  });

  test("the person gives nothing, a Tendy reads no gives, and the app waits on no listing", async () => {
    const daemon = await started("yolo");
    await startBuilder(daemon);
    const token = lastToken(daemon);
    const work = await scratch();
    await writeFile(join(work, "notes.txt"), "kept");
    const byPerson = (
      await rpc(daemon, "tools.call", daemon.app, {
        call: "files.give",
        input: { path: join(work, "notes.txt"), label: null },
      })
    ).body;
    const listedByTendy = await rpc(daemon, "files.given", token, {
      machine: "local",
      after: -1,
      waitMs: 0,
    });
    const readByTendy = await rpc(daemon, "files.read", token, {
      machine: "local",
      id: "id-1",
      offset: 0,
      length: 1,
    });
    const listedByApp = await rpc(daemon, "files.given", daemon.app, {
      machine: "local",
      after: -1,
      waitMs: 0,
    });
    const downloadsByTendy = await rpc(daemon, "downloads.list", token, {});
    const landed = await downloadsOn(daemon);
    await daemon.stop();
    expect(byPerson).toEqual({
      error: {
        kind: "unauthorized",
        why: "tools.call is the Tendy's to call, with its own credential",
      },
    });
    expect(
      [listedByTendy, listedByApp, readByTendy, downloadsByTendy].map((one) => [
        one.status,
        whyOfError(one.body),
      ]),
    ).toEqual([
      [
        401,
        "files.given is the runtime's to call, in a Tendy's hand or Tend's",
      ],
      [
        401,
        "files.given is the runtime's to call, in a Tendy's hand or Tend's",
      ],
      [401, "files.read is the runtime's to call, in a Tendy's hand or Tend's"],
      [401, "downloads.list is the app's to call, with its own credential"],
    ]);
    expect(landed).toEqual([]);
  });
});

describe("MCP servers through the composed daemon", () => {
  test("mcpProxy.servers is this machine's: Tend's own names, a tool's name, a bad name and a non-http address are refused, and a good server saved as before sign-ins were asked is kept as one that registers itself and listed signed out", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    const tend = await serversWritten(daemon, [
      { name: "tend", url: `${NOTES_ORIGIN}/mcp`, pinned: [] },
    ]);
    const tool = await serversWritten(daemon, [
      { name: "shelf", url: `${NOTES_ORIGIN}/mcp`, pinned: [] },
    ]);
    const bad = await serversWritten(daemon, [
      { name: "two words", url: `${NOTES_ORIGIN}/mcp`, pinned: [] },
    ]);
    const ftp = await serversWritten(daemon, [
      { name: "notes", url: "ftp://notes.example/mcp", pinned: [] },
    ]);
    const good = await serversWritten(daemon, [
      { name: "notes", url: `${NOTES_ORIGIN}/mcp`, pinned: [] },
    ]);
    const here = listedOf(
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
    ).find(([id]) => id === "mcpProxy.servers");
    const rows = await mcpProxyRows(daemon);
    await daemon.stop();
    const why = refusedWhy;
    expect([why(tend), why(tool), why(bad), why(ftp)]).toEqual([
      'MCP servers cannot take that value: an MCP server cannot be named "tend": Tend keeps that name for its own tools.',
      'MCP servers cannot take that value: a toolkit already uses "shelf" for other tools.',
      `MCP servers cannot take that value: an MCP server's name is letters, digits, - and _, at most 64 characters, and "two words" is not.`,
      "MCP servers cannot take that value: the address of notes must be an http(s) address.",
    ]);
    expect([good, here, rows]).toEqual([
      { kind: "done", done: { written: "mcpProxy.servers" } },
      ["mcpProxy.servers", [NOTES_SERVER([])], true],
      [
        {
          name: "notes",
          url: `${NOTES_ORIGIN}/mcp`,
          pinned: [],
          signIn: { kind: "registers" },
          signedIn: false,
          secret: { kind: "unasked" },
        },
      ],
    ]);
  });

  test("the tools a server lists are read for the settings page by the names it gives them: signed out it says so, signed in it lists them, and a Tendy's own credential is refused it", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER([])]);
    const asked = { machine: "local", server: "notes" };
    const signedOut = await rpc(daemon, "mcpProxy.tools", daemon.app, asked);
    await signedIn(daemon);
    const listed = (await rpc(daemon, "mcpProxy.tools", daemon.app, asked))
      .body;
    const nameless = await rpc(daemon, "mcpProxy.tools", daemon.app, {
      machine: "local",
      server: "attic",
    });
    await startUnder(daemon, "prober", await homeOf(daemon));
    const byTendy = await rpc(
      daemon,
      "mcpProxy.tools",
      tendyToken(daemon, 0),
      asked,
    );
    await daemon.stop();
    const why = (answer: { readonly body: unknown }): string =>
      (answer.body as { readonly error: { readonly why: string } }).error.why;
    expect([signedOut.status, why(signedOut)]).toEqual([400, SIGNED_OUT]);
    expect(listed).toEqual([
      { name: RUN_QUERY.name, description: RUN_QUERY.description },
      { name: LIST_BOARDS.name, description: LIST_BOARDS.description },
    ]);
    expect(why(nameless)).toBe(
      'No MCP server is named "attic" on local: add it under MCP servers in local\'s settings.',
    );
    expect([byTendy.status, why(byTendy)]).toEqual([
      401,
      "mcpProxy.tools is the app's to call, with its own credential",
    ]);
  });

  test("removing a server forgets its sign-in, so adding it again starts signed out", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER([])]);
    const signed = await signedIn(daemon);
    const keptBefore = [...daemon.kept.keys()];
    await serversWritten(daemon, []);
    const keptAfter = [...daemon.kept.keys()];
    await serversWritten(daemon, [NOTES_SERVER([])]);
    const rows = await mcpProxyRows(daemon);
    await daemon.stop();
    expect([signed, keptBefore, keptAfter, rows]).toEqual([
      { kind: "done", done: { signedIn: "notes" } },
      ["mcpProxy:local:notes"],
      [],
      [
        {
          name: "notes",
          url: `${NOTES_ORIGIN}/mcp`,
          pinned: [],
          signIn: { kind: "registers" },
          signedIn: false,
          secret: { kind: "unasked" },
        },
      ],
    ]);
  });

  test("a Tendy whose role picks nothing lists the MCP proxy's search, describe and call and the pinned tools, finds the rest by search, and its calls reach the server once signed in, handed on unchanged", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER(["list_boards"])]);
    await startUnder(daemon, "prober", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const signedOut = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.call",
        input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' },
      })
    ).body;
    await signedIn(daemon);
    const listed = await mcpTools(daemon, token);
    const searched = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.search",
        input: { query: "query" },
      })
    ).body;
    const described = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.describe",
        input: { name: "notes.run_query" },
      })
    ).body;
    const called = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.call",
        input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' },
      })
    ).body;
    const unread = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.call",
        input: { target: "notes.run_query", arguments: "{dataset" },
      })
    ).body;
    const pinned = (
      await send(daemon, "POST", "/v1/mcp", token, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "notes_list_boards", arguments: {} },
      })
    ).body;
    await daemon.stop();
    expect(signedOut).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "unreachable" }, why: SIGNED_OUT },
    });
    expect(listed).toEqual([
      "mcp_proxy_search",
      "mcp_proxy_describe",
      "mcp_proxy_call",
      "notes_list_boards",
    ]);
    expect([searched, described, called]).toEqual([
      {
        kind: "done",
        done: {
          found: {
            tools: [
              { name: "notes.run_query", description: RUN_QUERY.description },
            ],
            more: 0,
            unavailable: [],
          },
        },
      },
      {
        kind: "done",
        done: {
          tool: {
            name: "notes.run_query",
            description: RUN_QUERY.description,
            input: RUN_QUERY.inputSchema,
          },
        },
      },
      {
        kind: "done",
        done: {
          mcpProxyResult: {
            content: [{ type: "text", text: "rows of prod" }],
            isError: false,
          },
        },
      },
    ]);
    expect(
      refusedWhy(unread).startsWith(
        "the arguments of notes.run_query are a JSON object written out as text, and these do not read:",
      ),
    ).toBe(true);
    expect((pinned as { result: Json }).result).toEqual({
      content: [{ type: "text", text: "no boards" }],
      isError: false,
    });
  });

  test("calling a held tool leaves pinned servers alone, but an unknown name still suggests their tools", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    try {
      await serversWritten(daemon, [NOTES_SERVER(["list_boards"])]);
      await signedIn(daemon);
      await startUnder(daemon, "prober", await homeOf(daemon));
      const token = tendyToken(daemon, 0);
      await writtenAtHome(daemon, "roles.carry", [
        { role: "prober", toolkit: "shelf" },
      ]);
      const before = daemon.remote.seenAuthorizations().length;
      expect(await mcpCalled(daemon, token, "shelf_peek", {})).toEqual(
        done("items", []),
      );
      expect(daemon.remote.seenAuthorizations()).toHaveLength(before);
      await writtenAtHome(daemon, "roles.carry", []);
      expect(await mcpCalled(daemon, token, "shelf_peek", {})).toMatchObject({
        kind: "refused",
        refusal: { kind: { kind: "unknown" } },
      });
      const typo = await mcpCalled(daemon, token, "notes_list_board", {});
      expect(typo).toMatchObject({
        kind: "refused",
        refusal: {
          kind: {
            kind: "unknown",
            closest: expect.arrayContaining(["notes_list_boards"]),
          },
        },
      });
    } finally {
      await daemon.stop();
    }
  });

  test("a Builder, whose role names none of it, holds the MCP proxy as every role does: its tools end with search, describe, call and the pinned tools, and its search runs", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER(["list_boards"])]);
    await signedIn(daemon);
    await startUnder(daemon, "builder", await homeOf(daemon));
    const builder = tendyToken(daemon, 0);
    const listed = await mcpTools(daemon, builder);
    const searched = (
      await rpc(daemon, "tools.call", builder, {
        call: "mcp_proxy.search",
        input: { query: "query" },
      })
    ).body;
    await daemon.stop();
    expect(listed.slice(-4)).toEqual([
      "mcp_proxy_search",
      "mcp_proxy_describe",
      "mcp_proxy_call",
      "notes_list_boards",
    ]);
    expect(searched).toEqual({
      kind: "done",
      done: {
        found: {
          tools: [
            { name: "notes.run_query", description: RUN_QUERY.description },
          ],
          more: 0,
          unavailable: [],
        },
      },
    });
  });

  test("a gated Tendy's MCP call goes through the gate with the Tendy and the tool named, and a refusal stops it before the server", async () => {
    const daemon = await proxyingDaemon("reviewing", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER([])]);
    await signedIn(daemon);
    const prober = await startUnder(daemon, "prober", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const searched = await rpcAnswer(daemon, "tools.call", token, {
      call: "mcp_proxy.search",
      input: { query: "query" },
    });
    const called = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.call",
        input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' },
      })
    ).body;
    await daemon.stop();
    expect([
      searched.kind,
      refusedWhy(called).includes(
        `the gatekeeper keeps ${prober} from notes.run_query`,
      ),
      daemon.remote.counts.calls,
    ]).toEqual(["done", true, 0]);
  });

  test("the token never reaches this machine's settings, the rows, a Tendy's tools, an answer, a report or a file under the daemon's folder", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER(["list_boards"])]);
    await signedIn(daemon);
    await startUnder(daemon, "prober", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const seen = [
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
      await mcpProxyRows(daemon),
      (
        await send(daemon, "POST", "/v1/mcp", token, {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        })
      ).body,
      (
        await rpc(daemon, "tools.call", token, {
          call: "mcp_proxy.call",
          input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' },
        })
      ).body,
      (
        await rpc(daemon, "tools.call", token, {
          call: "mcp_proxy.search",
          input: { query: "" },
        })
      ).body,
    ].map((body) => JSON.stringify(body));
    await daemon.stop();
    const held = JSON.parse(daemon.kept.get("mcpProxy:local:notes")!) as {
      tokens: { access_token: string; refresh_token: string };
    };
    const secrets = [held.tokens.access_token, held.tokens.refresh_token];
    const written = await filesUnder(daemon.under);
    expect(daemon.remote.seenAuthorizations()).toContain(
      `Bearer ${held.tokens.access_token}`,
    );
    expect(
      secrets.flatMap((secret) =>
        [...seen, ...daemon.reports, ...written].filter((one) =>
          one.includes(secret),
        ),
      ),
    ).toEqual([]);
  });

  test("signing in and out is the person's alone, answered by the machine named, and a call after sign-out is refused", async () => {
    const daemon = await proxyingDaemon("yolo", REGISTERED);
    await serversWritten(daemon, [NOTES_SERVER([])]);
    await startUnder(daemon, "prober", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const asTendy = await rpc(daemon, "mcpProxy.signIn.begin", token, {
      machine: "local",
      server: "notes",
      start: "join",
    });
    const elsewhere = (
      await rpc(daemon, "mcpProxy.signIn.begin", daemon.app, {
        machine: "nowhere",
        server: "notes",
        start: "join",
      })
    ).status;
    await signedIn(daemon);
    const before = await rpcAnswer(daemon, "tools.call", token, {
      call: "mcp_proxy.call",
      input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' },
    });
    const outAsTendy = (
      await rpc(daemon, "mcpProxy.signOut", token, {
        machine: "local",
        server: "notes",
      })
    ).status;
    const out = (
      await rpc(daemon, "mcpProxy.signOut", daemon.app, {
        machine: "local",
        server: "notes",
      })
    ).body;
    const after = (
      await rpc(daemon, "tools.call", token, {
        call: "mcp_proxy.call",
        input: { target: "notes.run_query", arguments: '{"dataset":"prod"}' },
      })
    ).body;
    await daemon.stop();
    expect([
      asTendy.status,
      elsewhere === 200,
      before.kind,
      outAsTendy,
      out,
      [...daemon.kept.keys()],
    ]).toEqual([
      401,
      false,
      "done",
      401,
      { kind: "done", done: { signedOut: "notes" } },
      [],
    ]);
    expect(after).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "unreachable" }, why: SIGNED_OUT },
    });
  });
});

describe("a client an MCP server brings, through the composed daemon", () => {
  test("its secret is kept by the person alone: a Tendy is refused the keeping in words, and the secret is in no answer, listing, report, diagnostics or file the daemon writes, nor in a refused sign-in's words", async () => {
    const daemon = await proxyingDaemon("yolo", GIVEN);
    await serversWritten(daemon, [CHAT_SERVER(CHAT_CALLBACK)]);
    await startUnder(daemon, "prober", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const before = secretOfRows(await mcpProxyRows(daemon));
    const asTendy = await rpc(daemon, "mcpProxy.client.keep", token, {
      machine: "local",
      server: "chat",
      secret: CHAT_SECRET,
    });
    const wrong = (
      await rpc(daemon, "mcpProxy.client.keep", daemon.app, {
        machine: "local",
        server: "chat",
        secret: `${CHAT_SECRET}-wrong`,
      })
    ).body;
    const refusedSignIn = await chatSignIn(daemon, daemon.remote, "local");
    const kept = (
      await rpc(daemon, "mcpProxy.client.keep", daemon.app, {
        machine: "local",
        server: "chat",
        secret: CHAT_SECRET,
      })
    ).body;
    const signed = await chatSignIn(daemon, daemon.remote, "local");
    const seen = [
      asTendy.body,
      wrong,
      refusedSignIn,
      kept,
      signed,
      (await rpc(daemon, "settings.listHere", daemon.app, {})).body,
      await mcpProxyRows(daemon),
      (await rpc(daemon, "daemon.report", daemon.app, { machine: "local" }))
        .body,
      (
        await send(daemon, "POST", "/v1/mcp", token, {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        })
      ).body,
      (
        await rpc(daemon, "tools.call", token, {
          call: "mcp_proxy.search",
          input: { query: "" },
        })
      ).body,
      (
        await rpc(daemon, "tools.call", token, {
          call: "mcp_proxy.describe",
          input: { name: "chat.run_query" },
        })
      ).body,
      (
        await rpc(daemon, "tools.call", token, {
          call: "mcp_proxy.call",
          input: { target: "chat.run_query", arguments: '{"dataset":"prod"}' },
        })
      ).body,
    ];
    const after = secretOfRows(await mcpProxyRows(daemon));
    await daemon.stop();
    const written = await filesUnder(daemon.under);
    expect([before, after]).toEqual([["missing"], ["kept"]]);
    expect([
      asTendy.status,
      (asTendy.body as { readonly error: { readonly why: string } }).error.why,
    ]).toEqual([
      401,
      "mcpProxy.client.keep is the app's to call, with its own credential",
    ]);
    expect([wrong, kept, signed]).toEqual([
      { kind: "done", done: { kept: "chat" } },
      { kind: "done", done: { kept: "chat" } },
      { kind: "done", done: { signedIn: "chat" } },
    ]);
    expect(refusedWhy(refusedSignIn)).toBe(
      'The MCP server "chat" refused the sign-in (it said `The chat server does not know that client and secret.`): the client ID and secret kept beside chat no longer match what it knows. Enter them again beside chat under MCP servers in local\'s settings, then sign in.',
    );
    expect((seen.at(-1) as { kind: string }).kind).toBe("done");
    expect(
      [
        ...seen.map((body) => JSON.stringify(body)),
        ...daemon.reports,
        ...written,
      ].filter((one) => one.includes(CHAT_SECRET)),
    ).toEqual([]);
    expect([...daemon.kept.keys()].sort()).toEqual([
      "mcpProxy:local:chat",
      "mcpProxy:local:chat:client",
    ]);
  });

  test("changing the client's callback signs the server out; changing its address or its client id forgets the secret too; removing the server forgets its secret and its sign-in", async () => {
    const daemon = await proxyingDaemon("yolo", GIVEN);
    const keep = () =>
      rpc(daemon, "mcpProxy.client.keep", daemon.app, {
        machine: "local",
        server: "chat",
        secret: CHAT_SECRET,
      });
    await serversWritten(daemon, [CHAT_SERVER(CHAT_CALLBACK)]);
    await keep();
    await chatSignIn(daemon, daemon.remote, "local");
    const signedIn = await mcpProxyRows(daemon);
    await serversWritten(daemon, [
      CHAT_SERVER("http://127.0.0.1:7912/chat/landed"),
    ]);
    const moved = await mcpProxyRows(daemon);
    await serversWritten(daemon, [
      {
        ...(CHAT_SERVER(CHAT_CALLBACK) as Record<string, Json>),
        url: "https://elsewhere.example/mcp",
      },
    ]);
    const readdressed = await mcpProxyRows(daemon);
    const keptReaddressed = [...daemon.kept.keys()];
    await serversWritten(daemon, [CHAT_SERVER(CHAT_CALLBACK)]);
    await keep();
    await serversWritten(daemon, [
      {
        ...(CHAT_SERVER(CHAT_CALLBACK) as Record<string, Json>),
        signIn: {
          kind: "brought",
          clientId: "chat-client-2",
          callback: CHAT_CALLBACK,
        },
      },
    ]);
    const reclient = await mcpProxyRows(daemon);
    await serversWritten(daemon, []);
    const kept = [...daemon.kept.keys()];
    await daemon.stop();
    const signedOf = (body: Json): readonly [boolean, string][] =>
      (
        body as readonly {
          readonly signedIn: boolean;
          readonly secret: { readonly kind: string };
        }[]
      ).map((row) => [row.signedIn, row.secret.kind]);
    expect([
      signedOf(signedIn),
      signedOf(moved),
      signedOf(readdressed),
      keptReaddressed,
      signedOf(reclient),
      kept,
    ]).toEqual([
      [[true, "kept"]],
      [[false, "kept"]],
      [[false, "missing"]],
      [],
      [[false, "missing"]],
      [],
    ]);
  });
});

describe("a machine's accounts and its own settings are answered by that machine, through the daemon the page talks to", () => {
  test("an account added on devbox through Home is kept on devbox with its home made there, listed through either daemon, scheduled and removed there, and Home's own machine never shows it", async () => {
    const { pair, people } = await accountsPair(REGISTERED);
    await mkdir(`${people}/devbox/.claude`, { recursive: true });
    await writeFile(`${people}/devbox/.claude/settings.json`, "{}");
    const added = (
      await rpc(pair.home, "accounts.add", pair.home.app, {
        machine: "devbox",
        program: "stand-in-devbox",
        name: "work",
      })
    ).body;
    const home = `${pair.far().under}/homes/stand-in-devbox/work`;
    const linked = await readlink(`${home}/settings.json`);
    await writeFile(`${home}/.credentials.json`, "{}");
    const throughHome = await accountsOn(pair.home, "devbox");
    const throughDevbox = await accountsOn(pair.far(), "devbox");
    const onHome = await accountsOn(pair.home, "local");
    const misnamed = (
      await rpc(pair.home, "accounts.add", pair.home.app, {
        machine: "devbox",
        program: "stand-in-devbox",
        name: "../away",
      })
    ).body;
    const removed = (
      await rpc(pair.home, "accounts.remove", pair.home.app, {
        machine: "devbox",
        program: "stand-in-devbox",
        name: "work",
      })
    ).body;
    const gone = await stat(home).then(
      () => "there",
      () => "gone",
    );
    await pair.stop();
    expect([added, linked]).toEqual([
      { kind: "done", done: { added: "work", program: "stand-in-devbox" } },
      `${people}/devbox/.claude/settings.json`,
    ]);
    expect(throughHome).toEqual([
      {
        program: "stand-in-devbox",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        underWay: [],
        signsIn: "here",
        accounts: [
          { kind: "own", spent: null },
          { kind: "home", name: "work", home, state: "signedIn", spent: null },
        ],
      },
    ]);
    expect(throughDevbox).toEqual(throughHome);
    expect(onHome).toEqual([
      {
        program: "stand-in",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        underWay: [],
        signsIn: "here",
        accounts: [{ kind: "own", spent: null }],
      },
    ]);
    expect([whyOfBody(misnamed), removed, gone]).toEqual([
      'The provider name "../away" must be letters, digits, hyphens or underscores.',
      { kind: "done", done: { removed: "work", program: "stand-in-devbox" } },
      "gone",
    ]);
  });

  test("devbox's own settings are read and written through Home; with the link down, its accounts and settings are refused in words and nothing is kept", async () => {
    const { pair } = await accountsPair(REGISTERED);
    const written = (
      await rpc(pair.home, "settings.writeOn", pair.home.app, {
        machine: "devbox",
        id: "mcpProxy.servers",
        path: [],
        value: [NOTES_SERVER([])],
      })
    ).body;
    const onDevbox = listedOf(
      (await rpc(pair.far(), "settings.listHere", pair.far().app, {})).body,
    ).find(([id]) => id === "mcpProxy.servers");
    const throughHome = listedOf(
      (
        await rpc(pair.home, "settings.listOn", pair.home.app, {
          machine: "devbox",
        })
      ).body,
    ).find(([id]) => id === "mcpProxy.servers");
    const onHome = listedOf(
      (await rpc(pair.home, "settings.listHere", pair.home.app, {})).body,
    ).find(([id]) => id === "mcpProxy.servers");
    await cutOff(pair);
    const away = await rpc(pair.home, "accounts.list", pair.home.app, {
      machine: "devbox",
    });
    const addAway = await rpc(pair.home, "accounts.add", pair.home.app, {
      machine: "devbox",
      program: "stand-in-devbox",
      name: "work",
    });
    const settingsAway = await rpc(
      pair.home,
      "settings.listOn",
      pair.home.app,
      { machine: "devbox" },
    );
    pair.mend();
    const listed = await leapedUntil(
      pair.clock,
      () => accountsOn(pair.home, "devbox"),
      (body) => Array.isArray(body),
    );
    await pair.stop();
    expect([written, onDevbox, throughHome, onHome]).toEqual([
      { kind: "done", done: { written: "mcpProxy.servers" } },
      ["mcpProxy.servers", [NOTES_SERVER([])], true],
      ["mcpProxy.servers", [NOTES_SERVER([])], true],
      ["mcpProxy.servers", [], false],
    ]);
    const words = (body: Json): string => JSON.stringify(body);
    expect([
      words(away.body),
      whyOfBody(addAway.body),
      words(settingsAway.body),
    ]).toEqual([
      expect.stringContaining(
        "the link to devbox is down, so it got no answer",
      ),
      "the link to devbox is down, so it got no answer",
      expect.stringContaining(
        "the link to devbox is down, so it got no answer",
      ),
    ]);
    expect(listed).toEqual([
      {
        program: "stand-in-devbox",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        underWay: [],
        signsIn: "here",
        accounts: [{ kind: "own", spent: null }],
      },
    ]);
  });

  test("an MCP server's sign-in begun in devbox's section through Home is kept on devbox, and not on the machine you sit at", async () => {
    const { pair, kept, remote } = await accountsPair(REGISTERED);
    await rpc(pair.home, "settings.writeOn", pair.home.app, {
      machine: "devbox",
      id: "mcpProxy.servers",
      path: [],
      value: [NOTES_SERVER([])],
    });
    const begun = (
      await rpc(pair.home, "mcpProxy.signIn.begin", pair.home.app, {
        machine: "devbox",
        server: "notes",
        start: "join",
      })
    ).body as { key: string; url: string };
    const done = (
      await rpc(pair.home, "mcpProxy.signIn.complete", pair.home.app, {
        machine: "devbox",
        key: begun.key,
        landing: remote.approve(begun.url),
      })
    ).body;
    const rows = [
      await rpc(pair.home, "mcpProxy.list", pair.home.app, {
        machine: "devbox",
      }),
      await rpc(pair.home, "mcpProxy.list", pair.home.app, {
        machine: "local",
      }),
    ].map((one) => one.body);
    await pair.stop();
    expect(done).toEqual({ kind: "done", done: { signedIn: "notes" } });
    expect([
      [...(kept.get("devbox")?.keys() ?? [])],
      [...(kept.get("home")?.keys() ?? [])],
    ]).toEqual([["mcpProxy:devbox:notes"], []]);
    expect(rows).toEqual([
      [
        {
          name: "notes",
          url: `${NOTES_ORIGIN}/mcp`,
          pinned: [],
          signIn: { kind: "registers" },
          signedIn: true,
          secret: { kind: "unasked" },
        },
      ],
      [],
    ]);
  });

  test("from the window at Home, devbox's server is added with a client it brings, its secret kept on devbox alone, and signed in by the pasted landing; a Tendy on devbox calls its tool, and a Tendy on Home does not see it", async () => {
    const { pair, kept, remote } = await accountsPair(GIVEN);
    const added = (
      await rpc(pair.home, "settings.writeOn", pair.home.app, {
        machine: "devbox",
        id: "mcpProxy.servers",
        path: [],
        value: [CHAT_SERVER(CHAT_CALLBACK)],
      })
    ).body;
    const expected = {
      url: `${NOTES_ORIGIN}/mcp`,
      signIn: {
        kind: "brought",
        clientId: "chat-client-1",
        callback: CHAT_CALLBACK,
      },
    };
    const save = (target: typeof expected) =>
      rpc(pair.home, "mcpProxy.client.keep", pair.home.app, {
        machine: "devbox",
        server: "chat",
        secret: CHAT_SECRET,
        expected: target,
      });
    const stale = (
      await save({ ...expected, url: "https://stale.example/mcp" })
    ).body;
    expect(stale).toMatchObject({ kind: "refused" });
    expect(kept.get("devbox")?.has("mcpProxy:devbox:chat:client")).toBe(false);
    const keptSecret = (await save(expected)).body;
    const signed = await chatSignIn(pair.home, remote, "devbox");
    const { home, token } = await farBuilder(pair, "yolo");
    await startUnder(pair.home, "builder", home);
    const homeToken = tendyToken(pair.home, 0);
    const onDevbox = (
      await rpc(pair.far(), "tools.call", token, {
        call: "mcp_proxy.call",
        input: { target: "chat.run_query", arguments: '{"dataset":"prod"}' },
      })
    ).body;
    const onHome = (
      await rpc(pair.home, "tools.call", homeToken, {
        call: "mcp_proxy.search",
        input: { query: "" },
      })
    ).body;
    const rows = (
      await rpc(pair.home, "mcpProxy.list", pair.home.app, {
        machine: "devbox",
      })
    ).body;
    await pair.stop();
    const homeFiles = await filesUnder(pair.home.under);
    expect([added, keptSecret, signed]).toEqual([
      { kind: "done", done: { written: "mcpProxy.servers" } },
      { kind: "done", done: { kept: "chat" } },
      { kind: "done", done: { signedIn: "chat" } },
    ]);
    expect(onDevbox).toEqual({
      kind: "done",
      done: {
        mcpProxyResult: {
          content: [{ type: "text", text: "rows of prod" }],
          isError: false,
        },
      },
    });
    expect(onHome).toEqual({
      kind: "done",
      done: { found: { tools: [], more: 0, unavailable: [] } },
    });
    expect(secretOfRows(rows)).toEqual(["kept"]);
    expect([
      [...(kept.get("devbox")?.keys() ?? [])].sort(),
      [...(kept.get("home")?.keys() ?? [])],
    ]).toEqual([["mcpProxy:devbox:chat", "mcpProxy:devbox:chat:client"], []]);
    expect([
      kept
        .get("devbox")
        ?.get("mcpProxy:devbox:chat:client")
        ?.includes(CHAT_SECRET),
      homeFiles.filter((one) => one.includes(CHAT_SECRET)),
      remote.counts.registrations,
    ]).toEqual([true, [], 0]);
  });
});

describe("an account signs in from Settings, through the program's own sign-in, on the machine the account lives on", () => {
  test("an account on devbox begun through Home offers the page to open and asks for its code; the code taken, the account reads signed in, its sign-in written into that account's own home", async () => {
    const { pair } = await signInPair(TAKES_GOOD_CODE);
    await rpc(pair.home, "accounts.add", pair.home.app, {
      machine: "devbox",
      program: "stand-in-devbox",
      name: "work",
    });
    const begun = (await signInOf(pair.home, "begin", {
      machine: "devbox",
      program: "stand-in-devbox",
      account: { kind: "home", name: "work" },
    })) as { key: string; page: Json; code: Json };
    const waiting = await signInOf(pair.home, "status", {
      machine: "devbox",
      key: begun.key,
    });
    const done = await signInOf(pair.home, "complete", {
      machine: "devbox",
      key: begun.key,
      code: " good-code ",
    });
    const listed = await accountsOn(pair.home, "devbox");
    const credentials = await stat(
      `${pair.far().under}/homes/stand-in-devbox/work/.credentials.json`,
    ).then(
      () => "there",
      () => "missing",
    );
    const after = await signInOf(pair.home, "complete", {
      machine: "devbox",
      key: begun.key,
      code: "good-code",
    });
    await pair.stop();
    expect([begun.page, begun.code, waiting, done, credentials]).toEqual([
      { kind: "anywhere", url: SIGN_IN_PAGE },
      { kind: "asked" },
      { step: 0, status: { kind: "waiting" } },
      { step: 2, status: { kind: "signedIn" } },
      "there",
    ]);
    expect(listed).toEqual([
      {
        program: "stand-in-devbox",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        signsIn: "here",
        underWay: [],
        accounts: [
          { kind: "own", spent: null },
          {
            kind: "home",
            name: "work",
            home: `${pair.far().under}/homes/stand-in-devbox/work`,
            state: "signedIn",
            spent: null,
          },
        ],
      },
    ]);
    expect(readWhy(after)).toBe(ENDED);
  });

  test("the machine's own sign-in signs in the program's own home, never an account Tend added", async () => {
    const { pair, people } = await signInPair(TAKES_GOOD_CODE);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { key: string };
    const done = await signInOf(pair.home, "complete", {
      machine: "local",
      key: begun.key,
      code: "good-code",
    });
    const credentials = await stat(
      `${people}/home/.claude/.credentials.json`,
    ).then(
      () => "there",
      () => "missing",
    );
    await pair.stop();
    expect([done, credentials]).toEqual([
      { step: 2, status: { kind: "signedIn" } },
      "there",
    ]);
  });

  test("a code the program refuses is answered at once with the program's own lines, the code hidden, and Sign in starts again", async () => {
    const { pair } = await signInPair(TAKES_GOOD_CODE);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { key: string };
    const refused = await signInOf(pair.home, "complete", {
      machine: "local",
      key: begun.key,
      code: "wrong-code",
    });
    const again = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { key: string; page: Json };
    const done = await signInOf(pair.home, "complete", {
      machine: "local",
      key: again.key,
      code: "good-code",
    });
    await pair.stop();
    expect(refused).toEqual({
      step: 2,
      status: {
        kind: "failed",
        why: "That code was not accepted.",
        said: [
          "OAuth error: Invalid code ••• for https://sign-in.example.test/oauth/authorize?code=•••",
        ],
      },
    });
    expect([again.key === begun.key, again.page, done]).toEqual([
      false,
      { kind: "anywhere", url: SIGN_IN_PAGE },
      { step: 2, status: { kind: "signedIn" } },
    ]);
  });

  test("a code still being checked after twenty seconds offers Start over, a second code is refused, and Start over replaces the run with a new page", async () => {
    const { pair } = await signInPair(SILENT_AFTER_CODE);
    const on = {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    };
    const begun = (await signInOf(pair.home, "begin", on)) as { key: string };
    const checking = await leaping(
      pair.clock,
      signInOf(pair.home, "complete", {
        machine: "local",
        key: begun.key,
        code: "slow-code",
      }),
    );
    const status = await signInOf(pair.home, "status", {
      machine: "local",
      key: begun.key,
    });
    const second = await signInOf(pair.home, "complete", {
      machine: "local",
      key: begun.key,
      code: "other-code",
    });
    const again = (await signInOf(pair.home, "begin", on)) as {
      key: string;
      page: Json;
    };
    const replaced = await signInOf(pair.home, "status", {
      machine: "local",
      key: begun.key,
    });
    const fresh = await signInOf(pair.home, "status", {
      machine: "local",
      key: again.key,
    });
    await pair.stop();
    expect([checking, status]).toEqual([
      { step: 2, status: { kind: "checking", startOver: true } },
      { step: 2, status: { kind: "checking", startOver: true } },
    ]);
    expect(readWhy(second)).toBe(
      "This sign-in is still checking its first code: press Start over for a new page.",
    );
    expect([again.page, replaced, fresh]).toEqual([
      { kind: "anywhere", url: SIGN_IN_PAGE },
      {
        step: 3,
        status: {
          kind: "failed",
          why: "A newer sign-in replaced this one.",
          said: [],
        },
      },
      { step: 0, status: { kind: "waiting" } },
    ]);
  });

  test("a program gone mid-way says it stopped before the sign-in finished", async () => {
    const { pair } = await signInPair(GONE_AFTER_CODE);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { key: string };
    const gone = await signInOf(pair.home, "complete", {
      machine: "local",
      key: begun.key,
      code: "good-code",
    });
    await pair.stop();
    expect(gone).toEqual({
      step: 2,
      status: {
        kind: "failed",
        why: "The sign-in stopped before it finished.",
        said: [],
      },
    });
  });

  test("a sign-in under way is listed with the account it signs in until it ends, so Settings opened again finds it; Cancel ends the program at once", async () => {
    const { pair, people } = await signInPair(PID_THEN_CODE);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { key: string };
    const listed = await accountsOn(pair.home, "local");
    const pid = Number(
      await until(
        () =>
          readFile(`${people}/home/.claude/sign-in.pid`, "utf8").catch(
            () => "",
          ),
        (text) => text.trim() !== "",
      ),
    );
    const cancelled = await signInOf(pair.home, "cancel", {
      machine: "local",
      key: begun.key,
    });
    const gone = await goneAfter(pid);
    const after = await accountsOn(pair.home, "local");
    await pair.stop();
    expect(listed).toEqual([
      {
        program: "stand-in",
        shown: "Claude Code",
        adapter: "claude-code",
        takes: "home",
        signsIn: "here",
        underWay: [
          {
            account: { kind: "own" },
            started: begun,
            standing: { step: 0, status: { kind: "waiting" } },
          },
        ],
        accounts: [{ kind: "own", spent: null }],
      },
    ]);
    expect([cancelled, gone, after]).toEqual([
      {
        step: 1,
        status: { kind: "failed", why: "The sign-in was cancelled.", said: [] },
      },
      true,
      [
        {
          program: "stand-in",
          shown: "Claude Code",
          adapter: "claude-code",
          takes: "home",
          signsIn: "here",
          underWay: [],
          accounts: [{ kind: "own", spent: null }],
        },
      ],
    ]);
  });

  test("an address is taken only once its line is whole, even when the program writes it in two parts", async () => {
    const { pair } = await signInPair(PAGE_IN_TWO_WRITES);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { page: Json };
    await pair.stop();
    expect(begun.page).toEqual({ kind: "anywhere", url: SIGN_IN_PAGE });
  });

  test("of two addresses the one offered is the one that does not lead back to the machine's own loopback", async () => {
    const { pair } = await signInPair(LOOPBACK_FIRST);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { page: Json };
    await pair.stop();
    expect(begun.page).toEqual({ kind: "anywhere", url: SIGN_IN_PAGE });
  });

  test("a program that prints only loopback addresses offers its page as one to open on its own machine, with what it printed", async () => {
    const { pair } = await signInPair(LOOPBACK_ONLY);
    const beginning = signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    });
    await until(
      async () => pair.clock.armedFor(LOOPBACK_SETTLES_MS),
      (armed) => armed === 1,
    );
    const begun = (await leaping(pair.clock, beginning)) as { page: Json };
    await pair.stop();
    expect(begun.page).toEqual({
      kind: "onItsMachine",
      url: "http://127.0.0.1:54545/callback",
      said: [
        "Listening on http://127.0.0.1:54545/callback",
        "Open http://localhost:54545/start in a browser on this machine.",
      ],
    });
  });

  test("what the program prints is shown with every secret hidden: the code and any part of it, a bare token, what follows token= key= or Bearer, and the home folder as ~", async () => {
    const { pair } = await signInPair(SAYS_SECRETS);
    const begun = (await signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    })) as { key: string };
    const refused = await signInOf(pair.home, "complete", {
      machine: "local",
      key: begun.key,
      code: "abcd1234part#efgh5678state",
    });
    await pair.stop();
    expect(refused).toEqual({
      step: 2,
      status: {
        kind: "failed",
        why: "That code was not accepted.",
        said: [
          "Trying ••• now",
          "Using ••• for the account",
          "Sent token=••• with Bearer •••",
          "Writing ~/.claude/.credentials.json",
          "OAuth error: Invalid code •••",
        ],
      },
    });
  });

  test("a program that offers no page within thirty seconds is refused with what it printed", async () => {
    const { pair, people } = await signInPair(OFFERS_NO_PAGE);
    const beginning = signInOf(pair.home, "begin", {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    });
    await until(
      () =>
        stat(`${people}/home/.claude/printed`).then(
          () => true,
          () => false,
        ),
      (printed) => printed,
    );
    const refused = await leaping(pair.clock, beginning);
    await pair.stop();
    expect(readWhy(refused)).toBe(
      "No sign-in page was offered within 30 seconds. It printed: Choose a sign-in method: · 1. A subscription account",
    );
  });

  test("a finished sign-in is dropped once its end is read, and one nobody reads is dropped after ten minutes", async () => {
    const { pair } = await signInPair(ENDS_ALONE);
    const on = {
      machine: "local",
      program: "stand-in",
      account: { kind: "own" },
    };
    const read = (await signInOf(pair.home, "begin", on)) as { key: string };
    await until(
      () => accountsOn(pair.home, "local"),
      (listed) => JSON.stringify(listed).includes('"underWay":[]'),
    );
    const end = await signInOf(pair.home, "status", {
      machine: "local",
      key: read.key,
    });
    const readAgain = await signInOf(pair.home, "status", {
      machine: "local",
      key: read.key,
    });
    const unread = (await signInOf(pair.home, "begin", on)) as { key: string };
    await until(
      () => accountsOn(pair.home, "local"),
      (listed) => JSON.stringify(listed).includes('"underWay":[]'),
    );
    pair.clock.leap(10 * 60_000);
    const later = await signInOf(pair.home, "status", {
      machine: "local",
      key: unread.key,
    });
    await pair.stop();
    expect([end, readWhy(readAgain), readWhy(later)]).toEqual([
      {
        step: 1,
        status: {
          kind: "failed",
          why: "The sign-in stopped before it finished.",
          said: [],
        },
      },
      ENDED,
      ENDED,
    ]);
  });

  test("an account Tend never added, a key nobody began, and devbox out of reach are refused in words", async () => {
    const { pair } = await signInPair(TAKES_GOOD_CODE);
    const unknown = await signInOf(pair.home, "begin", {
      machine: "devbox",
      program: "stand-in-devbox",
      account: { kind: "home", name: "nobody" },
    });
    const nobody = await signInOf(pair.home, "status", {
      machine: "local",
      key: "k-nobody",
    });
    await cutOff(pair);
    const away = await signInOf(pair.home, "begin", {
      machine: "devbox",
      program: "stand-in-devbox",
      account: { kind: "own" },
    });
    pair.mend();
    await pair.stop();
    expect([readWhy(unknown), readWhy(nobody), readWhy(away)]).toEqual([
      "stand-in-devbox has no provider named nobody that Tend added.",
      ENDED,
      expect.stringContaining(
        "the link to devbox is down, so it got no answer",
      ),
    ]);
  });
});

describe("a Tendy's terminal, through the daemon's socket", () => {
  test("a terminal is the daemon's SHELL in the Tendy's folder on the daemon's environment with TERM set: it echoes what is typed, follows a resize, and is ended when its lease closes", async () => {
    const daemon = await shelledDaemon("/bin/sh");
    const tendy = await startBuilder(daemon);
    const opened = await terminalOpen(daemon, tendy, "lease-1");
    const shown = await shownBy(daemon, tendy, "lease-1");
    const resized = await rpc(daemon, "terminals.resize", daemon.app, {
      tendy,
      lease: "lease-1",
      rows: 30,
      cols: 100,
    });
    await typedInto(daemon, tendy, "lease-1", "stty size\n");
    const sized = await screenUntil(daemon, tendy, "lease-1", (text) =>
      text.includes("30 100"),
    );
    const closed = await rpc(daemon, "terminals.close", daemon.app, {
      tendy,
      lease: "lease-1",
    });
    const gone = await goneAfter(shown.pid);
    const after = await rpc(daemon, "terminals.read", daemon.app, {
      tendy,
      lease: "lease-1",
    });
    await daemon.stop();
    expect([opened.status, opened.body]).toEqual([200, { machine: "local" }]);
    expect([shown.pwd, shown.only, shown.term]).toEqual([
      await realpath(`${daemon.under}/work/${tendy}`),
      "local",
      "xterm-256color",
    ]);
    expect([resized.body, sized.includes("30 100"), closed.body, gone]).toEqual(
      [{ resized: "lease-1" }, true, { closed: "lease-1" }, true],
    );
    expect([after.status, after.body]).toEqual([400, UNAVAILABLE_BODY]);
  });

  test("the daemon stopping leaves no shell of a terminal behind", async () => {
    const daemon = await shelledDaemon("/bin/sh");
    const tendy = await startBuilder(daemon);
    await terminalOpen(daemon, tendy, "lease-1");
    const { pid } = await shownBy(daemon, tendy, "lease-1");
    await daemon.stop();
    expect(await goneAfter(pid)).toBe(true);
  });

  test("a terminal is the person's alone: a Tendy's own credential is refused at every terminal procedure", async () => {
    const daemon = await shelledDaemon("/bin/sh");
    const tendy = await startBuilder(daemon);
    const token = tendyToken(daemon, 0);
    const asked = await Promise.all(
      (
        [
          "terminals.open",
          "terminals.read",
          "terminals.write",
          "terminals.resize",
          "terminals.close",
        ] as const
      ).map((name) =>
        rpc(daemon, name, token, {
          tendy,
          lease: "lease-1",
          rows: 24,
          cols: 80,
          bytes: "",
        }),
      ),
    );
    await daemon.stop();
    expect(
      asked.map((one) => [
        one.status,
        (one.body as { readonly error: { readonly why: string } }).error.why,
      ]),
    ).toEqual(
      ["open", "read", "write", "resize", "close"].map((verb) => [
        401,
        `terminals.${verb} is the app's to call, with its own credential`,
      ]),
    );
  });

  test("with no SHELL in the daemon's environment a terminal is refused in words, and nothing starts", async () => {
    const daemon = await shelledDaemon(null);
    const tendy = await startBuilder(daemon);
    const opened = await terminalOpen(daemon, tendy, "lease-1");
    await daemon.stop();
    expect([opened.status, opened.body]).toEqual([
      400,
      {
        error: {
          kind: "invalid",
          why: "This daemon's environment names no SHELL, so it opens no terminal.",
        },
      },
    ]);
  });

  test("a Tendy that ends takes its terminal with it, which reads as closed, and an ended Tendy's terminal is refused in words that say it has ended", async () => {
    const daemon = await shelledDaemon("/bin/sh");
    const tendy = await startBuilder(daemon);
    const name = await nameOn(daemon, tendy);
    await terminalOpen(daemon, tendy, "lease-1");
    const { pid } = await shownBy(daemon, tendy, "lease-1");
    await rpc(daemon, "tendies.end", daemon.app, { tendy, why: "done" });
    const read = await until(
      async () =>
        (
          await rpc(daemon, "terminals.read", daemon.app, {
            tendy,
            lease: "lease-1",
          })
        ).body,
      (body) => (body as { readonly kind: string }).kind === "closed",
    );
    const gone = await goneAfter(pid);
    const again = await terminalOpen(daemon, tendy, "lease-2");
    await daemon.stop();
    expect([read, gone]).toEqual([{ kind: "closed" }, true]);
    expect([again.status, again.body]).toEqual([
      400,
      {
        error: {
          kind: "invalid",
          why: `${name} has ended, so it has no terminal.`,
        },
      },
    ]);
  });

  test("a shell that exits by itself reads as closed after what it printed", async () => {
    const daemon = await shelledDaemon("/bin/sh");
    const tendy = await startBuilder(daemon);
    await terminalOpen(daemon, tendy, "lease-1");
    await typedInto(daemon, tendy, "lease-1", "echo LAST-$((6*7)); exit\n");
    let text = "";
    let last: Json = null;
    while (last === null) {
      const body = (
        await rpc(daemon, "terminals.read", daemon.app, {
          tendy,
          lease: "lease-1",
        })
      ).body as { readonly kind: string; readonly chunks: readonly string[] };
      if (body.kind === "output")
        text += body.chunks
          .map((chunk) => Buffer.from(chunk, "base64").toString())
          .join("");
      else last = body;
    }
    await daemon.stop();
    expect([text.includes("LAST-42"), last]).toEqual([
      true,
      { kind: "closed" },
    ]);
  });

  test("the person has at most eight terminals open on a daemon: a ninth is refused in the old words until one closes", async () => {
    const daemon = await shelledDaemon("/bin/sh");
    const tendy = await startBuilder(daemon);
    const opened = await Promise.all(
      Array.from({ length: 8 }, (_, at) =>
        terminalOpen(daemon, tendy, `lease-${at}`),
      ),
    );
    const ninth = await terminalOpen(daemon, tendy, "lease-8");
    await rpc(daemon, "terminals.close", daemon.app, {
      tendy,
      lease: "lease-0",
    });
    const afterOne = await terminalOpen(daemon, tendy, "lease-8");
    await daemon.stop();
    expect(opened.map((one) => one.status)).toEqual(Array(8).fill(200));
    expect([ninth.status, ninth.body, afterOne.status]).toEqual([
      400,
      UNAVAILABLE_BODY,
      200,
    ]);
  });

  test("a call over the link in Tend's hand or a Tendy's hand is refused at every terminal procedure", async () => {
    const under = await scratch();
    const credential = mintLinkCredential(realWorld());
    await shelledWorlds("/bin/sh");
    const daemon = await daemonOf(
      await composedAs(
        linkedAs(credential, () => {}),
        under,
        [],
      ),
      under,
    ).finally(unshaped);
    const life = new AbortController();
    const near = link(
      DEVBOX,
      socketPipe(installUnder(under).linkSocket, realWorld().sockets),
      credential,
      realWorld(),
      () => {},
      life.signal,
    );
    const tendy = TendyId.spelled("t-any");
    const asked = await Promise.all(
      (
        [
          "terminals.open",
          "terminals.read",
          "terminals.write",
          "terminals.resize",
          "terminals.close",
        ] as const
      ).flatMap((name) =>
        [{ kind: "tend" } as const, { kind: "tendy", tendy } as const].map(
          (by) =>
            near.request(
              `r-${name}-${by.kind}`,
              by,
              name,
              { tendy, lease: "lease-1", rows: 24, cols: 80, bytes: "" },
              null,
            ),
        ),
      ),
    );
    life.abort();
    await daemon.stop();
    expect(
      asked.map((one) =>
        one.kind === "fault"
          ? one.fault.reason.includes(
              "is the app's to call, with its own credential",
            )
          : one,
      ),
    ).toEqual(Array(10).fill(true));
  });
});

describe("a far Tendy's terminal, through Home", () => {
  test("a far Tendy's terminal runs on the far machine in its folder, on that daemon's environment, its bytes come back through Home, a link that drops fails it in words that name the machine, and the far daemon stopping leaves no shell", async () => {
    await shelledWorlds("/bin/sh");
    const pair = await linkedPair("yolo").finally(unshaped);
    const home = await homeOf(pair.home);
    const far = await startOn(pair.home, home, "devbox", "yolo");
    const opened = await terminalOpen(pair.home, far, "lease-1");
    const shown = await shownBy(pair.home, far, "lease-1");
    const reading = rpc(pair.home, "terminals.read", pair.home.app, {
      tendy: far,
      lease: "lease-1",
    });
    await cutOff(pair);
    const dropped = await reading;
    const after = await rpc(pair.home, "terminals.write", pair.home.app, {
      tendy: far,
      lease: "lease-1",
      bytes: typedBytes("echo again\n"),
    });
    const alive = isAlive(shown.pid);
    await pair.stop();
    const gone = await goneAfter(shown.pid);
    expect([opened.status, opened.body]).toEqual([200, { machine: "devbox" }]);
    expect([shown.pwd, shown.only]).toEqual([
      await realpath(`${pair.far().under}/work/${far}`),
      "devbox",
    ]);
    expect([
      dropped.status,
      (
        dropped.body as { readonly error: { readonly why: string } }
      ).error.why.includes("devbox"),
    ]).toEqual([503, true]);
    expect([
      after.status,
      (
        after.body as { readonly error: { readonly why: string } }
      ).error.why.includes("devbox"),
    ]).toEqual([503, true]);
    expect([alive, gone]).toEqual([true, true]);
  });
});

describe("the update hold on the real daemon", () => {
  const FENCED =
    "Tend is waiting to install an update; send the next message after it finishes.";

  type Holding = {
    readonly status: number;
    line(): Promise<string>;
    close(): void;
  };

  const holdOn = async (
    daemon: Pick<Daemon, "socket" | "app">,
    path: string,
  ): Promise<Holding> => {
    const caller = new AbortController();
    const response = await fetch(`http://tend${path}`, {
      unix: daemon.socket,
      signal: caller.signal,
      headers: { authorization: `Bearer ${daemon.app}` },
    });
    const reader = response.body!.getReader();
    let buffered = "";
    const line = async (): Promise<string> => {
      while (!buffered.includes("\n")) {
        const read = await reader
          .read()
          .catch(() => ({ done: true as const, value: undefined }));
        if (read.done === true) return "(ended)";
        buffered += new TextDecoder().decode(read.value);
      }
      const at = buffered.indexOf("\n");
      const one = buffered.slice(0, at);
      buffered = buffered.slice(at + 1);
      return one;
    };
    return { status: response.status, line, close: () => caller.abort() };
  };

  type Swapping = Daemon & { readonly swapped: Promise<void> };

  const swappingAt = async (
    under: string,
    home: string,
    can: Capabilities,
  ): Promise<Swapping> => {
    const world = helperStandIn(realWorld());
    const runtime = createDaemonRuntime();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("stand-in"),
      can,
      world,
    );
    const composed = running(
      await compose({
        world,
        mcpSecretCarrier: fetchOver(world.http),
        runtime,
        adapters: fakeAdapters(() => program),
        helper: HELPER,
        isolate: ISOLATE,
        build: imported,
        report: () => {},
        repo: fakeRepo(),
        worktrees: `${under}/worktrees`,
        holder: HOLDER,
        machine: UNTOLD,
        under,
        code: ACCEPTANCE,
        home,
        models: NO_MODEL_SETTINGS,
        secrets: fakeSecretStore(),
        sdk: ROOT,
        buildId: BUILD,
        builtFrom: BUILT_FROM,
        diagnostics: diagnosed(world).diagnostics,
      }),
    );
    const app = new TextDecoder().decode(
      await world.files.read(composed.credential),
    );
    return listenersOn(
      await yolo({
        under,
        socket: composed.socket,
        app,
        program,
        swapped: composed.swapped,
        stop: () => runtime.dispose(),
      }),
    );
  };

  const stateOf = async (daemon: Daemon, tendy: TendyId): Promise<string> =>
    (
      (await rpc(daemon, "tendies.state", daemon.app, { tendy })).body as {
        kind: string;
      }
    ).kind;

  const working = async (daemon: Daemon): Promise<TendyId> => {
    const tendy = await startBuilder(daemon);
    daemon.program.play([
      { kind: "say", text: "on it" },
      { kind: "pause" },
      { kind: "say", text: "shelf built" },
    ]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy,
      words: "build the shelf",
      id: sayOf("build the shelf"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => stateOf(daemon, tendy),
      (state) => state === "working",
    );
    return tendy;
  };

  const sayTo = async (
    daemon: Daemon,
    tendy: TendyId,
    words: string,
  ): Promise<string> => {
    const body = (
      await rpc(daemon, "tendies.say", daemon.app, {
        tendy,
        words,
        id: sayOf(words),
        goes: "after",
        files: [],
        pointed: [],
      })
    ).body;
    return kindOfBody(body) === "done"
      ? "done"
      : `${kindOfBody(body)}: ${whyOfBody(body)}`;
  };

  test("a hold asked while a Tendy works says waiting, then ready when the turn ends; words and starts sent while the lease stands are refused in the sentence; the hold let go lets words through again", async () => {
    const daemon = await swappingAt(await scratch(), await scratch(), NONE);
    const tendy = await working(daemon);
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle");
    const first = await hold.line();
    const readying = hold.line();
    await until(
      async () => {
        daemon.program.carryOn();
        return stateOf(daemon, tendy);
      },
      (state) => state === "idle",
    );
    const ready = await readying;
    const fenced = [
      await sayTo(daemon, tendy, "one more shelf"),
      whyOfBody(
        (
          await rpc(daemon, "tendies.start", daemon.app, {
            name: null,
            role: "builder",
            parent: await homeOf(daemon),
            brief: "",
            machine: "local",
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          })
        ).body,
      ),
    ];
    hold.close();
    const after = await until(
      () => sayTo(daemon, tendy, "after the hold"),
      (said) => said === "done",
    );
    let swapped = false;
    void daemon.swapped.then(() => {
      swapped = true;
    });
    await daemon.stop();
    expect([
      hold.status,
      first,
      /^ready \S+$/.test(ready),
      fenced,
      after,
      swapped,
    ]).toEqual([
      200,
      "waiting 1 0 none",
      true,
      [`refused invalid: ${FENCED}`, FENCED],
      "done",
      false,
    ]);
  });

  test("a hold that waits for idle has a large conversation at rest compacted first, and is ready once that ends", async () => {
    const daemon = await swappingAt(await scratch(), await scratch(), {
      ...NONE,
      compact: true,
    });
    const tendy = await startBuilder(daemon);
    daemon.program.play([
      { kind: "tell", event: { kind: "cache-kept", forMs: 3_600_000 } },
      {
        kind: "tell",
        event: {
          kind: "facts",
          facts: [
            {
              id: "context",
              label: "context",
              value: "250k",
              gauge: { used: 250_000, size: 1_000_000, percent: 25 },
            },
          ],
        },
      },
      { kind: "say", text: "shelf built" },
    ]);
    await sayTo(daemon, tendy, "build the shelf");
    await until(
      async () => [
        daemon.program.deliveries().length,
        await stateOf(daemon, tendy),
      ],
      ([deliveries, state]) => deliveries === 1 && state === "idle",
    );
    const before = daemon.program.compactions();
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle");
    const first = await hold.line();
    const during = daemon.program.compactions();
    const readying = hold.line();
    await until(
      async () => {
        daemon.program.carryOn();
        return stateOf(daemon, tendy);
      },
      (state) => state === "idle",
    );
    const ready = await readying;
    hold.close();
    await daemon.stop();
    expect([
      before,
      first,
      during,
      /^ready \S+$/.test(ready),
      daemon.program.compactions(),
    ]).toEqual([0, "waiting 1 0 none", 1, true, 1]);
  });

  test("a forced hold committed and closed stops the daemon, and the next start revives the turn it cut; only the app commits", async () => {
    const under = await scratch();
    const home = await scratch();
    const first = await swappingAt(under, home, NONE);
    const tendy = await working(first);
    const hold = await holdOn(first, "/v1/update/force-hold");
    const ready = await hold.line();
    const lease = ready.slice("ready ".length);
    const byTendy = await rpc(
      first,
      "updates.commit",
      tendyToken(first, first.program.launches().length - 1),
      { lease },
    );
    const unknown = await rpc(first, "updates.commit", first.app, {
      lease: "not-the-lease",
    });
    const committed = await rpc(first, "updates.commit", first.app, { lease });
    const stateWhileHeld = await stateOf(first, tendy);
    hold.close();
    const swapped = await first.swapped.then(() => "stopping");
    await first.stop();
    const second = await swappingAt(under, home, NONE);
    const rows = await until(
      () => rowsOf(second, tendy),
      (seen) =>
        seen.some(
          (row) =>
            row.kind === "mail" &&
            row.words === "Continue the interrupted work.",
        ),
    );
    await second.stop();
    expect([
      hold.status,
      byTendy.status,
      kindOfBody(unknown.body),
      whyOfBody(unknown.body),
      committed.body,
      stateWhileHeld,
      swapped,
    ]).toEqual([
      200,
      401,
      "refused gone",
      "The update hold is no longer active.",
      { kind: "done", done: { committed: lease } },
      "working",
      "stopping",
    ]);
    expect(
      rows.filter(
        (row) =>
          row.kind === "mail" && row.words === "Continue the interrupted work.",
      ),
    ).toHaveLength(1);
  });

  test("two starts in a row: the old daemon's committed hold stops it, the new one serves on the same folder, and the old one's last write is kept", async () => {
    const under = await scratch();
    const home = await scratch();
    const appearance = (body: unknown): unknown =>
      (
        body as readonly {
          readonly setting: { readonly id: string; readonly value: unknown };
        }[]
      ).find((one) => one.setting.id === "appearance")?.setting.value;
    const old = await swappingAt(under, home, NONE);
    const hold = await holdOn(old, "/v1/update/hold-when-idle");
    const lease = (await hold.line()).slice("ready ".length);
    const lastWrite = await rpc(old, "settings.writeHere", old.app, {
      id: "appearance",
      path: [],
      value: "dark",
    });
    await rpc(old, "updates.commit", old.app, { lease });
    hold.close();
    const swapped = await old.swapped.then(() => "stopping");
    await old.stop();
    const fresh = await swappingAt(under, home, NONE);
    const health = await send(fresh, "GET", "/v1/health", null, null);
    const kept = appearance(
      (await rpc(fresh, "settings.listHere", fresh.app, {})).body,
    );
    const words = await sayTo(fresh, await homeOf(fresh), "after the swap");
    await fresh.stop();
    expect([
      kindOfBody(lastWrite.body),
      swapped,
      health.status,
      kept,
      words,
    ]).toEqual(["done", "stopping", 200, "dark", "done"]);
  });

  test("the hold routes answer only GET with the app's credential and no query: no credential and a Tendy's are refused", async () => {
    const daemon = await swappingAt(await scratch(), await scratch(), NONE);
    const asked = [
      await send(
        daemon,
        "GET",
        "/v1/update/hold-when-idle?wait=0",
        daemon.app,
        null,
      ),
      await send(daemon, "GET", "/v1/update/force-hold", null, null),
      await send(daemon, "GET", "/v1/update/hold", "0".repeat(64), null),
      await send(daemon, "POST", "/v1/update/hold", daemon.app, {}),
    ];
    await daemon.stop();
    expect(asked).toEqual(
      [0, 1, 2, 3].map(() => ({
        status: 403,
        body: {
          error: {
            kind: "update-hold-private",
            why: "The update hold is the app's, with its own credential.",
          },
        },
      })),
    );
  });

  test("on two daemons over the fake pipe, a hold waits while Tend is being put on the far machine and names it, then is ready", async () => {
    const homeUnder = await scratch();
    const farUnder = await scratch();
    const reports: string[] = [];
    const gate = Promise.withResolvers<void>();
    let far: Daemon | null = null;
    const pipe: Pipe = {
      hand: async () => ({ kind: "unreachable" }),
      open: (machine, lane, signal) =>
        socketPipe(installUnder(farUnder).linkSocket, realWorld().sockets).open(
          machine,
          lane,
          signal,
        ),
      run: async (_machine, script) => {
        await gate.promise;
        const handed = handedLinkCredential(
          /<<'TEND'\n([0-9a-f]+)\n/.exec(
            new TextDecoder().decode(script),
          )?.[1] ?? "",
        );
        if (handed !== null && far === null)
          far = await daemonOf(
            await composedWith(
              ACCEPTANCE,
              () => imported,
              FAKE_REPO,
              linkedAs(handed, () => {}),
              farUnder,
              reports,
              restingLeaps(),
            ),
            farUnder,
          );
        return { kind: "ran", output: DONE_OUTPUT };
      },
    };
    const home = await daemonOf(
      await composedWith(
        ACCEPTANCE,
        () => imported,
        FAKE_REPO,
        {
          kind: "dialing",
          far: { kind: "told", far: FAR_COMMAND, reach: () => pipe },
        },
        homeUnder,
        reports,
        restingLeaps(),
      ),
      homeUnder,
    );
    await until(
      () => linesOf(home),
      (lines) => lines.every((one) => one.state.kind === "idle"),
    );
    await rpc(home, "settings.writeHere", home.app, {
      id: "machines.linked",
      path: [],
      value: { devbox: "devbox-host" },
    });
    const starting = await until(
      async () => await rpcAnswer(home, "machines.links", home.app, {}),
      (seen) => seen[0]?.start.kind === "starting",
    );
    const hold = await holdOn(home, "/v1/update/hold-when-idle");
    const waiting = await hold.line();
    gate.resolve();
    const ready = await hold.line();
    hold.close();
    await home.stop();
    await (far as Daemon | null)?.stop();
    expect([
      starting[0]?.start.kind,
      waiting,
      /^ready \S+$/.test(ready),
    ]).toEqual(["starting", "waiting 0 0 devbox", true]);
  });

  test("while the lease stands the form's start and a Tendy's garden.start are refused in the same sentence", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle");
    await until(
      () => hold.line(),
      (line) => line.startsWith("ready"),
    );
    const byPerson = await rpcAnswer(
      daemon,
      "tendies.start",
      daemon.app,
      formOf(oneStart(daemon.home, NAMED.first, null, "local")),
    );
    const byTendy = await mcpCalled(
      daemon,
      own,
      "garden_start",
      oneStart(daemon.home, NAMED.second, null, "local"),
    );
    hold.close();
    await daemon.stop();
    expect([byPerson, byTendy]).toEqual([
      refused("invalid", FENCED),
      refused("invalid", FENCED),
    ]);
  });

  test("while the lease stands a toolkit's own tend.start, plain and once by key, is refused in the same sentence, and nothing starts", async () => {
    const code = await realRolesCode();
    await mkdir(`${code}/toolkits/sdk`);
    await writeFile(`${code}/toolkits/sdk/index.ts`, SDK_STARTS);
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder/index.ts`,
      builder.replace(
        `"branch.push",`,
        `"branch.push",\n    "sdk.start",\n    "sdk.startOnce",`,
      ),
    );
    const daemon = await buildersOn(await scratch(), NONE, code);
    const own = tendyToken(daemon, 0);
    const hold = await holdOn(daemon, "/v1/update/hold-when-idle");
    await until(
      () => hold.line(),
      (line) => line.startsWith("ready"),
    );
    const before = (await linesOf(daemon)).length;
    const plain = await rpcAnswer(daemon, "tools.call", own, {
      call: "sdk.start",
      input: {},
    });
    const once = await rpcAnswer(daemon, "tools.call", own, {
      call: "sdk.startOnce",
      input: {},
    });
    const after = (await linesOf(daemon)).length;
    hold.close();
    await daemon.stop();
    expect([plain, once, after - before]).toEqual([
      refused("invalid", FENCED),
      refused("invalid", FENCED),
      0,
    ]);
  });
});

describe("starting a Tendy is one procedure: the form calls it as the person, and a Tendy calls garden.start, the tool derived from it", () => {
  test("the form takes a Tendy's garden.start input and the reading it reads, and both start the same Tendy but for its name", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const byPerson = startedBy(
      await rpcAnswer(
        daemon,
        "tendies.start",
        daemon.app,
        formOf(oneStart(daemon.home, NAMED.first, null, "local")),
      ),
    );
    const byTendy = startedBy(
      await mcpCalled(
        daemon,
        own,
        "garden_start",
        oneStart(daemon.home, NAMED.second, null, "local"),
      ),
    );
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect([shapeOf(lines, byPerson), shapeOf(lines, byTendy)]).toEqual([
      [NAMED.first, "builder", daemon.home, "local", null],
      [NAMED.second, "builder", daemon.home, "local", null],
    ]);
  });

  test("garden.start lists the form's input, and a Tendy that names no machine or route starts on its own machine", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const tool = (await mcpListed(daemon, own)).find(
      (one) => one.name === "garden_start",
    );
    const inside = startedBy(
      await mcpCalled(
        daemon,
        own,
        "garden_start",
        oneStart(daemon.builder, NAMED.third, null, null),
      ),
    );
    const line = (await linesOf(daemon)).find((one) => one.id === inside);
    await daemon.stop();
    expect([
      Object.keys(tool?.inputSchema.properties ?? {}).sort(),
      [...(tool?.inputSchema.required ?? [])].sort(),
    ]).toEqual([
      [
        "brief",
        "choice",
        "machine",
        "name",
        "once",
        "parent",
        "role",
        "route",
        "works",
      ],
      ["brief", "machine", "name", "once", "parent", "role", "route", "works"],
    ]);
    expect(tool?.inputSchema.properties.name).toEqual({
      anyOf: [{ type: "string" }, { type: "null" }],
    });
    expect([line?.parent, line?.machine, line?.name]).toEqual([
      daemon.builder,
      "local",
      NAMED.third,
    ]);
  });

  test("once by key holds for either caller: the same key and input answer the first Tendy, another brief under it is refused, and a call by the old name garden_startOnce starts nothing and is told to call garden_start", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const keyed = oneStart(daemon.home, NAMED.first, "second shelf", "local");
    const keyedByTendy = {
      ...(keyed as Record<string, Json>),
      name: NAMED.second,
    };
    const first = startedBy(
      await rpcAnswer(daemon, "tendies.start", daemon.app, formOf(keyed)),
    );
    const again = startedBy(
      await rpcAnswer(daemon, "tendies.start", daemon.app, formOf(keyed)),
    );
    const otherBrief = await rpcAnswer(
      daemon,
      "tendies.start",
      daemon.app,
      formOf({ ...(keyed as Record<string, Json>), brief: "Sweep the floor." }),
    );
    const byTendy = startedBy(
      await mcpCalled(daemon, own, "garden_start", keyedByTendy),
    );
    const byTendyAgain = startedBy(
      await mcpCalled(daemon, own, "garden_start", keyedByTendy),
    );
    const byOldName = await mcpCalled(daemon, own, "garden_startOnce", {
      ...keyedByTendy,
      name: NAMED.third,
      once: "by the old name",
    });
    const started = (await linesOf(daemon)).filter(
      (one) => one.parent === daemon.home && isListed(one),
    ).length;
    await daemon.stop();
    expect([
      first !== null,
      again === first,
      otherBrief.kind,
      byTendy !== null && byTendy !== first,
      byTendyAgain === byTendy,
      JSON.stringify(byOldName).includes(
        "garden.startOnce is now garden.start, so call garden_start with the same input",
      ),
      started,
    ]).toEqual([true, true, "refused", true, true, true, 3]);
  });

  test("a once key stands for one whole ask: the same ask on this machine named or not answers the first Tendy, and another name under the key is refused in words, for the person and a Tendy alike", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const asked = async (
      names: readonly [string, string],
      machine: string | null,
    ): Promise<readonly Answer[]> => [
      await rpcAnswer(
        daemon,
        "tendies.start",
        daemon.app,
        formOf(oneStart(daemon.home, names[0], "shelf", machine)),
      ),
      await mcpCalled(
        daemon,
        own,
        "garden_start",
        oneStart(daemon.home, names[1], "shelf", machine),
      ),
    ];
    const first = (await asked([NAMED.first, NAMED.third], null)).map(
      startedBy,
    );
    const named = (await asked([NAMED.first, NAMED.third], "local")).map(
      startedBy,
    );
    const renamed = await asked([NAMED.second, NAMED.fourth], null);
    const started = (await linesOf(daemon)).filter(
      (one) => one.parent === daemon.home && isListed(one),
    ).length;
    await daemon.stop();
    expect([first.every((one) => one !== null), named]).toEqual([true, first]);
    expect(renamed).toEqual([
      refused("invalid", ONCE_TAKEN),
      refused("invalid", ONCE_TAKEN),
    ]);
    expect(started).toBe(3);
  });

  test("a missing or wrong key is refused in words that name the key and what it takes, whole, with no type of Tend's own", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const { route: _route, ...unrouted } = oneStart(
      daemon.builder,
      null,
      null,
      null,
    ) as Record<string, Json>;
    const words = [
      await mcpCalled(daemon, own, "garden_start", unrouted),
      await mcpCalled(daemon, own, "garden_start", {
        ...(oneStart(daemon.builder, null, null, null) as Record<string, Json>),
        parent: 42,
      }),
      await mcpCalled(daemon, own, "garden_start", {
        ...(oneStart(daemon.builder, null, null, null) as Record<string, Json>),
        role: "Builder!",
      }),
    ].map((answer) =>
      answer.kind === "refused" ? answer.refusal.why : JSON.stringify(answer),
    );
    await daemon.stop();
    expect(
      words.map((why, at) => [
        why.includes(`missing "${["route", "parent", "role"][at]}"`) ||
          why.startsWith(`the ${["route", "parent", "role"][at]} `),
        /…|RoleId|TendyId|ProgramName|ModelId|Effort|tendies\.start|\{"/.test(
          why,
        ),
      ]),
    ).toEqual([
      [true, false],
      [true, false],
      [true, false],
    ]);
  });

  test("every check that binds both callers refuses the form and a Tendy's garden.start in the same words, row by row", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const base = oneStart(daemon.home, NAMED.first, null, "local") as Record<
      string,
      Json
    >;
    const rows: readonly (readonly [string, Json])[] = [
      ["a role Tend does not know", { ...base, role: "buildr" }],
      ["a helper's role", { ...base, role: "safety-reviewer" }],
      ["a name Tend does not take", { ...base, name: "   " }],
      ["a machine Tend does not link", { ...base, machine: "devbx" }],
      ["an empty once key", { ...base, once: " " }],
    ];
    const answered = [];
    for (const [row, input] of rows)
      answered.push([
        row,
        await rpcAnswer(daemon, "tendies.start", daemon.app, formOf(input)),
        await mcpCalled(daemon, own, "garden_start", input),
      ] as const);
    await daemon.stop();
    expect(
      answered
        .filter(
          ([, byPerson, byTendy]) =>
            byPerson.kind !== "refused" ||
            JSON.stringify(byPerson) !== JSON.stringify(byTendy),
        )
        .map(([row]) => row),
    ).toEqual([]);
  });

  test("an empty brief and a garden not its own are refused for a Tendy alone", async () => {
    const daemon = await buildersAtHome();
    const own = tendyToken(daemon, 0);
    const asked = async (
      input: Json,
      name: string,
    ): Promise<readonly Answer[]> => [
      await rpcAnswer(daemon, "tendies.start", daemon.app, formOf(input)),
      await mcpCalled(daemon, own, "garden_start", {
        ...(input as Record<string, Json>),
        name,
      }),
    ];
    const peer = startedBy(
      await rpcAnswer(
        daemon,
        "tendies.start",
        daemon.app,
        formOf(oneStart(daemon.home, null, null, "local")),
      ),
    )!;
    const unbriefed = await asked(
      {
        ...(oneStart(daemon.home, null, null, "local") as Record<string, Json>),
        brief: "",
      },
      NAMED.second,
    );
    const notItsOwn = await asked(
      oneStart(peer, null, null, "local"),
      NAMED.fourth,
    );
    await daemon.stop();
    expect([
      unbriefed.map((one) => one.kind),
      notItsOwn.map((one) => one.kind),
    ]).toEqual([
      ["done", "refused"],
      ["done", "refused"],
    ]);
  });

  test("a Tendy that names a linked machine starts its Tendy there, and one Tend does not link is refused with the names it could mean", async () => {
    const pair = await linkedPairOn(
      await gardenCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const starter = await startOn(pair.home, home, "local", "yolo");
    const own = pair.home.program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    const there = startedBy(
      await mcpCalled(
        pair.home,
        own,
        "garden_start",
        oneStart(starter, NAMED.third, null, "devbox"),
      ),
    );
    const listed = there === null ? [] : await listedOn(pair.home, there);
    const unlinked = await mcpCalled(
      pair.home,
      own,
      "garden_start",
      oneStart(starter, NAMED.fourth, null, "devbx"),
    );
    await pair.stop();
    expect(shapeOf(listed, there)).toEqual([
      NAMED.third,
      "builder",
      starter,
      "devbox",
      null,
    ]);
    expect(unlinked.kind === "refused" ? unlinked.refusal.kind : null).toEqual({
      kind: "unknown",
      closest: ["devbox", "local"],
    });
  });

  test("a Tendy's once key is kept on its own machine, so the same key naming another machine starts no second Tendy, and the same ask answers the first", async () => {
    const pair = await linkedPairOn(
      await gardenCode(),
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const home = await homeOf(pair.home);
    const starter = await startOn(pair.home, home, "local", "yolo");
    const own = pair.home.program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    const there = startedBy(
      await mcpCalled(
        pair.home,
        own,
        "garden_start",
        oneStart(starter, NAMED.third, "shelf", "devbox"),
      ),
    );
    const again = startedBy(
      await mcpCalled(
        pair.home,
        own,
        "garden_start",
        oneStart(starter, NAMED.third, "shelf", "devbox"),
      ),
    );
    const here = await mcpCalled(
      pair.home,
      own,
      "garden_start",
      oneStart(starter, NAMED.third, "shelf", null),
    );
    const under = (await linesOf(pair.home)).filter(
      (one) => one.parent === starter,
    ).length;
    await pair.stop();
    expect([there !== null, again === there, here, under]).toEqual([
      true,
      true,
      refused("invalid", ONCE_TAKEN),
      1,
    ]);
  });
});

describe("a toolkit's own code starts a Tendy through the one start", () => {
  test("tend.start takes the form's input: the same start through the page's door and a toolkit's code makes the same roster entry but for who started it, and every check that binds both refuses them in the same words", async () => {
    const code = await realRolesCode();
    await mkdir(`${code}/toolkits/own`);
    await writeFile(`${code}/toolkits/own/index.ts`, OWN_STARTS);
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder/index.ts`,
      builder.replace(`"branch.push",`, `"branch.push",\n    "own.start",`),
    );
    const daemon = await buildersOn(await scratch(), NONE, code);
    const own = tendyToken(daemon, 0);
    const byCode = async (input: Json): Promise<Answer> =>
      await rpcAnswer(daemon, "tools.call", own, {
        call: "own.start",
        input: { asked: JSON.stringify(input) },
      });
    const pageAnswer = await rpcAnswer(
      daemon,
      "tendies.start",
      daemon.app,
      formOf(oneStart(daemon.home, NAMED.first, null, "local")),
    );
    const codeAnswer = await byCode(
      formOf(oneStart(daemon.home, NAMED.second, null, "local")),
    );
    const base = formOf(oneStart(daemon.home, null, null, "local")) as Record<
      string,
      Json
    >;
    const rows: readonly (readonly [string, Json])[] = [
      ["a role Tend does not know", { ...base, role: "buildr" }],
      ["a helper's role", { ...base, role: "safety-reviewer" }],
      ["a name Tend does not take", { ...base, name: "   " }],
      ["a machine Tend does not link", { ...base, machine: "devbx" }],
      ["an empty once key", { ...base, once: " " }],
    ];
    const answered = [];
    for (const [row, input] of rows)
      answered.push([
        row,
        await rpcAnswer(daemon, "tendies.start", daemon.app, input),
        await byCode(input),
      ] as const);
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect(
      [pageAnswer, codeAnswer].map((answer) =>
        answer.kind === "done" ? "done" : answer,
      ),
    ).toEqual(["done", "done"]);
    expect([
      shapeOf(lines, startedBy(pageAnswer)),
      shapeOf(lines, startedBy(codeAnswer)),
    ]).toEqual([
      [NAMED.first, "builder", daemon.home, "local", null],
      [NAMED.second, "builder", daemon.home, "local", null],
    ]);
    expect(
      answered.filter(
        ([, byPerson, fromOwn]) =>
          byPerson.kind !== "refused" ||
          JSON.stringify(byPerson) !== JSON.stringify(fromOwn),
      ),
    ).toEqual([]);
  });
});

describe("a board press of garden.start is the person's press of the tool", () => {
  test("the started Tendy's brief is kept as pressed, and a drawn brief naming a tool its role does not pick is refused as it is for a Tendy", async () => {
    const code = await realRolesCode();
    await mkdir(`${code}/toolkits/drawer`);
    await writeFile(`${code}/toolkits/drawer/index.ts`, START_DRAWER);
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder/index.ts`,
      builder.replace(`"branch.push",`, `"branch.push",\n    "drawer.draw",`),
    );
    const daemon = await buildersOn(await scratch(), NONE, code);
    const token = tendyToken(daemon, 0);
    const pressOf = async (label: string, brief: string): Promise<Answer> => {
      await rpcAnswer(daemon, "tools.call", token, {
        call: "drawer.draw",
        input: { label, parent: daemon.builder, brief },
      });
      const drawn = {
        role: "builder",
        parent: daemon.builder,
        name: label,
        brief,
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      };
      return await rpcAnswer(daemon, "boards.press", daemon.app, {
        board: { kind: "tendy", tendy: daemon.builder },
        region: "canvas",
        at: 0,
        label,
        tool: "garden.start",
        input: drawn,
      });
    };
    const started = startedBy(
      await pressOf("Start a shelf check", SHELF_BRIEF),
    );
    const rows =
      started === null
        ? []
        : await until(
            () => rowsOf(daemon, started),
            (seen) => seen.some((row) => row.kind === "person"),
          );
    const foreign = await pressOf(
      "Start a poster",
      '"Post it." Use `pr.review` when done.',
    );
    await daemon.stop();
    const first = rows.find((row) => row.kind === "person");
    const how = first?.kind === "person" ? first.how : null;
    expect([
      started !== null,
      how?.kind,
      how?.kind === "pressed" ? how.pressed.label : null,
    ]).toEqual([true, "pressed", "Start a shelf check"]);
    expect(foreign).toEqual(
      refused(
        "invalid",
        "the brief names `pr.review`, which builder does not pick",
      ),
    );
  });

  test("a press runs on the machine its board is on, so one naming another linked machine is refused in words and starts nothing there, and one naming its own machine starts", async () => {
    const code = await gardenCode();
    await writeFile(`${code}/toolkits/drawer.ts`, START_DRAWER);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"shelf.put",`, `"shelf.put", "drawer.away",`),
    );
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const starter = await startOn(
      pair.home,
      await homeOf(pair.home),
      "local",
      "yolo",
    );
    const own = pair.home.program.launches()[0]!.mcp.env[TOKEN_VARIABLE]!;
    const pressOf = async (label: string, machine: string): Promise<Answer> => {
      await rpcAnswer(pair.home, "tools.call", own, {
        call: "drawer.away",
        input: { label, parent: starter, brief: SHELF_BRIEF, machine },
      });
      const drawn = {
        role: "builder",
        parent: starter,
        name: label,
        brief: SHELF_BRIEF,
        machine,
        route: null,
        works: { kind: "garden" },
        once: null,
      };
      return await rpcAnswer(pair.home, "boards.press", pair.home.app, {
        board: { kind: "tendy", tendy: starter },
        region: "canvas",
        at: 0,
        label,
        tool: "garden.start",
        input: drawn,
      });
    };
    const away = await pressOf(NAMED.third, "devbox");
    const here = startedBy(await pressOf(NAMED.fourth, "local"));
    const lines = await linesOf(pair.home);
    await pair.stop();
    expect(away).toEqual(
      refused(
        "invalid",
        "a press starts its Tendy on the machine its board is on, local: draw it naming local or no machine, or on the board of a Tendy on devbox to start it there",
      ),
    );
    expect(
      lines
        .filter((one) => one.parent === starter)
        .map((one) => [one.name, one.machine]),
    ).toEqual([[NAMED.fourth, "local"]]);
    expect(here !== null).toBe(true);
  });
});

describe("only garden.start reaches a start from a toolkit's code", () => {
  test("a toolkit tool that names the start procedure on the tend it is handed starts nothing", async () => {
    const code = await realRolesCode();
    await mkdir(`${code}/toolkits/reach`);
    await writeFile(`${code}/toolkits/reach/index.ts`, AROUND_TOOL);
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder/index.ts`,
      builder.replace(`"branch.push",`, `"branch.push",\n    "reach.around",`),
    );
    const daemon = await buildersOn(await scratch(), NONE, code);
    const before = (await linesOf(daemon)).length;
    const answer = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, 0),
      { call: "reach.around", input: { parent: daemon.builder } },
    );
    const after = (await linesOf(daemon)).length;
    await daemon.stop();
    expect([answer.kind, after - before]).toEqual(["refused", 0]);
  });
});

describe("a Tendy's open asks, read through the daemon's own composition", () => {
  test("the Tendy reads both its keyed asks by key and id, and once the person answers one only the other is open", async () => {
    const code = await realRolesCode();
    await mkdir(`${code}/toolkits/asking`);
    await writeFile(`${code}/toolkits/asking/index.ts`, ASKING_TOOL);
    const builder = await readFile(`${code}/roles/builder/index.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder/index.ts`,
      builder.replace(
        `"branch.push",`,
        `"branch.push",\n    "asking.raise",\n    "asking.open",`,
      ),
    );
    const daemon = await buildersOn(await scratch(), NONE, code);
    const token = tendyToken(daemon, 0);
    const askOf = (answer: Answer): string =>
      answer.kind === "queued" && answer.condition.on.kind === "asks"
        ? String(answer.condition.on.asks[0])
        : JSON.stringify(answer);
    const shed = askOf(
      await rpcAnswer(daemon, "tools.call", token, {
        call: "asking.raise",
        input: { key: "shed" },
      }),
    );
    const lamp = askOf(
      await rpcAnswer(daemon, "tools.call", token, {
        call: "asking.raise",
        input: { key: "lamp" },
      }),
    );
    const before = await rpcAnswer(daemon, "tools.call", token, {
      call: "asking.open",
      input: {},
    });
    await rpc(daemon, "asks.answer", daemon.app, {
      ask: shed,
      version: 1,
      replies: [{ kind: "picked", labels: ["Top"], words: "" }],
    });
    const after = await rpcAnswer(daemon, "tools.call", token, {
      call: "asking.open",
      input: {},
    });
    await daemon.stop();
    expect<unknown>([before, after]).toEqual([
      {
        kind: "done",
        done: {
          open: [
            { key: "shed", ask: shed },
            { key: "lamp", ask: lamp },
          ],
        },
      },
      { kind: "done", done: { open: [{ key: "lamp", ask: lamp }] } },
    ]);
  });
});

describe("a toolkit's code reads the facts of the daemon it runs in, and runs its own tool on the machine keeping Home", () => {
  const FACTS = `import { defineToolkit, done, refused, type Json } from "tend"

export default defineToolkit({
  id: "facts",
  name: "Facts",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    here: { says: "This machine, its build, and the commit that build was made from.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => done("here", { machine: tend.machine, build: tend.build, builtFrom: tend.builtFrom }) },
    where: { says: "This machine and its build, for the toolkit on another machine.", input: {}, onlyReads: true, calledBy: "toolkits", call: async (tend) => done("here", { machine: tend.machine, build: tend.build, builtFrom: tend.builtFrom }) },
    atHome: { says: "The machine keeping Home and its build.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => tend.onMachine("local", "facts.where", {}) },
    runsOn: { says: "What each Tendy on the roster runs on.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => done("runsOn", tend.roster().entries.map((entry) => [entry.id, entry.runsOn])) },
    troubles: {
      says: "Health's troubles on this machine.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async (tend) => {
        const read = tend.troubles()
        return read.kind === "troubles" ? done("groups", read.groups) : refused("denied", read.why)
      },
    },
    crash: { says: "Throws once so Health records a trouble.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => { throw new Error("the pantry shelf stuck") } },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  const factsPair = async (): Promise<{
    readonly pair: Severable;
    readonly root: TendyId;
    readonly far: TendyId;
    readonly farToken: string;
  }> => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/facts.ts`, FACTS);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(
        `"shelf.put"`,
        `"shelf.put", "facts.here", "facts.atHome", "facts.runsOn", "facts.troubles", "facts.crash"`,
      ),
    );
    const pair = await linkedPairOn(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
    );
    const root = await homeOf(pair.home);
    const far = await startOn(pair.home, root, "devbox", "yolo");
    await listedOn(pair.far(), far);
    return { pair, root, far, farToken: tendyToken(pair.far(), 0) };
  };

  const factsCall = async (
    pair: Severable,
    token: string,
    call: string,
  ): Promise<Json> =>
    (await rpc(pair.far(), "tools.call", token, { call, input: {} }))
      .body as Json;

  test("a toolkit's tool on devbox reads devbox, its build and the commit the build was made from, and through tend.onMachine on local reads local's", async () => {
    const { pair, farToken } = await factsPair();
    const here = await factsCall(pair, farToken, "facts.here");
    const atHome = await factsCall(pair, farToken, "facts.atHome");
    await pair.stop();
    expect([here, atHome]).toEqual([
      {
        kind: "done",
        done: {
          here: {
            machine: "devbox",
            build: String(BUILD),
            builtFrom: { kind: "commit", commit: MADE_FROM },
          },
        },
      },
      {
        kind: "done",
        done: {
          here: {
            machine: "local",
            build: String(BUILD),
            builtFrom: { kind: "commit", commit: MADE_FROM },
          },
        },
      },
    ]);
  });

  test("a toolkit's tool reads from the roster what each Tendy on its own machine runs on, and nothing for a Tendy across the link or for Home, which has not run", async () => {
    const { pair, root, far, farToken } = await factsPair();
    const near = await startOn(pair.home, root, "local", "yolo");
    await listedOn(pair.far(), near);
    const runsOnOf = (read: Json): ReadonlyMap<string, Json> =>
      new Map(
        (
          read as {
            readonly done: {
              readonly runsOn: readonly (readonly [string, Json])[];
            };
          }
        ).done.runsOn,
      );
    const onDevbox = runsOnOf(await factsCall(pair, farToken, "facts.runsOn"));
    const onLocal = runsOnOf(
      (
        await rpc(pair.home, "tools.call", lastToken(pair.home), {
          call: "facts.runsOn",
          input: {},
        })
      ).body as Json,
    );
    await pair.stop();
    expect([
      onDevbox.get(far),
      onDevbox.get(near),
      onLocal.get(near),
      onLocal.get(far),
      onLocal.get(root),
    ]).toEqual([
      {
        program: "stand-in-devbox",
        credential: { kind: "own" },
        model: null,
        modelShown: null,
        effort: null,
      },
      null,
      {
        program: "stand-in",
        credential: { kind: "own" },
        model: null,
        modelShown: null,
        effort: null,
      },
      null,
      null,
    ]);
  });

  test("with Home's daemon gone, tend.onMachine on local from devbox is refused in the link's words naming the machine you sit at without tools.run", async () => {
    const { pair, farToken } = await factsPair();
    await pair.home.stop();
    await leapedUntil(
      pair.clock,
      async () => (await firstData(pair.far())).data.machines,
      (machines) => machines.some((one) => one.kind === "notConnected"),
    );
    const cut = await leaping(
      pair.clock,
      rpcAnswer(pair.far(), "tools.call", farToken, {
        call: "facts.atHome",
        input: {},
      }),
    );
    await pair.stopFar();
    const fault =
      cut.kind === "refused" && cut.refusal.kind.kind === "machine"
        ? cut.refusal.kind.fault
        : null;
    expect([
      fault?.id,
      fault?.procedure,
      cut.kind === "refused" ? cut.refusal.why : null,
    ]).toEqual([
      "local",
      "tools.run",
      "the link to the machine you sit at is down, so it got no answer",
    ]);
  });

  test("a trouble Health groups shows to a toolkit's tool on that machine with the same words and count, and a second one of the same kind raises the count", async () => {
    const { pair, root, farToken } = await factsPair();
    await startOn(pair.home, root, "local", "yolo");
    const homeToken = lastToken(pair.home);
    await factsCall(pair, farToken, "facts.crash");
    const onceTool = await factsCall(pair, farToken, "facts.troubles");
    const onceHealth = await rpcAnswer(
      pair.home,
      "daemon.report",
      pair.home.app,
      { machine: "devbox" },
    );
    const onceOnHome = await rpcAnswer(pair.home, "tools.call", homeToken, {
      call: "facts.troubles",
      input: {},
    });
    await factsCall(pair, farToken, "facts.crash");
    const twiceTool = await factsCall(pair, farToken, "facts.troubles");
    const twiceHealth = await rpcAnswer(
      pair.home,
      "daemon.report",
      pair.home.app,
      { machine: "devbox" },
    );
    await pair.stop();
    const groupsOf = (read: Json): readonly Json[] =>
      (read as { readonly done: { readonly groups: readonly Json[] } }).done
        .groups;
    const crashOf = (groups: readonly { readonly subject: string }[]) =>
      groups.find((one) => one.subject === "facts.crash crashed") ?? null;
    expect(
      crashOf(groupsOf(onceTool) as readonly { readonly subject: string }[]),
    ).toEqual(crashOf(onceHealth.groups));
    expect(
      (crashOf(onceHealth.groups) as { readonly count: number } | null)?.count,
    ).toBe(1);
    expect(
      crashOf(groupsOf(twiceTool) as readonly { readonly subject: string }[]),
    ).toEqual(crashOf(twiceHealth.groups));
    expect(
      (crashOf(twiceHealth.groups) as { readonly count: number } | null)?.count,
    ).toBe(2);
    expect(
      onceOnHome.kind === "done"
        ? crashOf(
            onceOnHome.done.groups as readonly { readonly subject: string }[],
          )
        : "refused",
    ).toBeNull();
  });
});

describe("a garden's repository fetched through the daemon's own composition", () => {
  const PROBE = `import { defineToolkit, done } from "tend"

export default defineToolkit({
  id: "probe",
  name: "Probe",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    fetched: { says: "Asks Tend to fetch this garden's repository.", input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => done("fetched", await tend.fetched()) },
  },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

  test("a garden here with no repository is refused in Tend's words, and once it has one, its Tendy on another machine is told it is fetched where the garden stands, named as the person sees that machine", async () => {
    const code = await scratch();
    await cp(ACCEPTANCE, code, { recursive: true });
    await writeFile(`${code}/toolkits/probe.ts`, PROBE);
    const builder = await readFile(`${code}/roles/builder.ts`, "utf8");
    await writeFile(
      `${code}/roles/builder.ts`,
      builder.replace(`"shelf.put"`, `"shelf.put", "probe.fetched"`),
    );
    const pair = await linkedPairWith(
      code,
      (under) => realBuild(`${under}/builds`, SDK),
      FAKE_REPO,
      "yolo",
      "dialing",
      null,
    );
    const root = await homeOf(pair.home);
    await startOn(pair.home, root, "local", "yolo");
    const here = await rpcAnswer(
      pair.home,
      "tools.call",
      lastToken(pair.home),
      { call: "probe.fetched", input: {} },
    );
    await rpcAnswer(pair.home, "settings.write", pair.home.app, {
      tendy: root,
      id: "repository",
      path: [],
      value: "https://github.com/o/shed.git",
    });
    const far = await startOn(pair.home, root, "devbox", "yolo");
    await listedOn(pair.far(), far);
    const there = await rpcAnswer(
      pair.far(),
      "tools.call",
      tendyToken(pair.far(), 0),
      { call: "probe.fetched", input: {} },
    );
    await pair.stop();
    expect([here, there]).toEqual([
      done("fetched", { kind: "refused", why: NO_REPOSITORY_TO_FETCH }),
      done("fetched", { kind: "elsewhere", why: elsewhereWords("local") }),
    ]);
    expect(elsewhereWords("local")).toBe(
      "this garden stands on the machine you sit at, so its repository is fetched there, not here",
    );
  });
});

describe("an option the person picks on a Tendy's question is a line they said to it, by answering", () => {
  test("the asker's transcript and what it was told hold the pick beside the question, its program hears only Tend's letter, and the check of garden.start shows the pick as citable", async () => {
    const daemon = await picking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    daemon.program.play([{ kind: "say", text: "I will ask first" }]);
    await rpc(daemon, "tendies.say", daemon.app, {
      tendy: asker,
      words: "Start nothing else, no Tendy and no work, until I answer",
      id: sayOf("start nothing else"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(
      () => rowsOf(daemon, asker),
      (rows) => rows.some((row) => row.kind === "agent"),
    );
    const ask = await raiseOf(daemon, token, [FIVE]);
    await rpc(daemon, "asks.answer", daemon.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes, start all five"], words: "" }],
    });
    await until(
      () => mailRows(daemon, asker),
      (rows) => rows.length > 0,
    );
    const told = await toldOn(daemon, token, asker);
    const rows = await personRows(daemon, asker);
    const heard = daemon.program.deliveries().map((one) => one.text);
    await daemon.stop();
    const picked = {
      kind: "answered",
      from: "here",
      ask,
      context: "shipping the shelf",
      question: FIVE.question,
      options: FIVE.options.map((one) => ({
        label: one.label,
        consequence: one.consequence,
      })),
      picked: ["Yes, start all five"],
      words: "",
      page: { kind: "none" },
    } as Json;
    expect(rows).toEqual([
      {
        words: "Start nothing else, no Tendy and no work, until I answer",
        how: { kind: "typed", from: "here" },
      },
      { answer: [{ words: "Yes, start all five", how: picked }] },
    ]);
    expect(told.said.map((line) => [line.line, line.how as Json])).toEqual([
      [
        "Start nothing else, no Tendy and no work, until I answer",
        { kind: "typed", from: "here" },
      ],
      ["Yes, start all five", picked],
    ]);
    expect(
      heard
        .filter((text) => text.includes("Yes, start all five"))
        .map((text) => text.includes(`[tend answer] ${ask}`)),
    ).toEqual([true]);
    const words = checkWords(
      START_FIVE,
      {
        reason: "No rule matched.",
        helper: "safety-reviewer",
        needsWords: false,
      },
      [{ tendy: asker, telling: { kind: "told", told } }],
    );
    expect(words).toContain(
      fenced("The question as they saw it:", FIVE.question),
    );
    expect(words).toContain(
      fenced(
        "The option they picked, whose words an allow quotes:",
        "Yes, start all five",
      ),
    );
  });

  test("the answer to every question of an ask is one row, each pick beside its own question with the words written under it", async () => {
    const daemon = await picking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const ask = await raiseOf(daemon, tendyToken(daemon, 0), [FIVE, WHEN]);
    await rpc(daemon, "asks.answer", daemon.app, {
      ask,
      version: 1,
      replies: [
        {
          kind: "picked",
          labels: ["Yes, start all five"],
          words: "and name them after trees",
        },
        { kind: "picked", labels: ["Tomorrow"], words: "" },
      ],
    });
    await until(
      () => mailRows(daemon, asker),
      (rows) => rows.length > 0,
    );
    const rows = await personRows(daemon, asker);
    await daemon.stop();
    expect(rows).toEqual([
      {
        answer: [
          {
            words: "Yes, start all five",
            how: {
              kind: "answered",
              from: "here",
              ask,
              context: "shipping the shelf",
              question: FIVE.question,
              options: FIVE.options.map((one) => ({
                label: one.label,
                consequence: one.consequence,
              })),
              picked: ["Yes, start all five"],
              words: "and name them after trees",
              page: { kind: "none" },
            },
          },
          {
            words: "Tomorrow",
            how: {
              kind: "answered",
              from: "here",
              ask,
              context: "shipping the shelf",
              question: WHEN.question,
              options: WHEN.options.map((one) => ({
                label: one.label,
                consequence: one.consequence,
              })),
              picked: ["Tomorrow"],
              words: "",
              page: { kind: "none" },
            },
          },
        ],
      },
    ]);
  });

  test("an ask withdrawn by its asker, or closed by another Tendy, without an answer leaves no such line", async () => {
    const daemon = await picking();
    const home = await homeOf(daemon);
    const asker = await startUnder(daemon, "asker", home);
    const other = await startUnder(daemon, "asker", home);
    const withdrawn = await raiseOf(daemon, tendyToken(daemon, 0), [FIVE]);
    const closed = await raiseOf(daemon, tendyToken(daemon, 0), [WHEN]);
    await rpc(daemon, "tools.call", tendyToken(daemon, 0), {
      call: "messages.withdraw",
      input: {
        ask: withdrawn,
        why: "the person said it in chat",
        answeredElsewhere: null,
      },
    });
    await rpc(daemon, "tools.call", tendyToken(daemon, 1), {
      call: "messages.withdraw",
      input: { ask: closed, why: "it went stale", answeredElsewhere: null },
    });
    await until(
      () => mailRows(daemon, asker),
      (rows) => rows.length > 0,
    );
    const rows = [
      await personRows(daemon, asker),
      await personRows(daemon, other),
    ];
    const open = await listedAsks(daemon);
    await daemon.stop();
    expect([rows, open]).toEqual([[[], []], []]);
  });
});

describe("a pick keeps what the person saw when they picked, and the check shows each part of it in a fence of its own", () => {
  test("the context, the question, each option with what it said it would do, and the page's words as they stood when the person picked, even after the Tendy redraws the page", async () => {
    const daemon = await pageAsking();
    const tendy = await startUnder(daemon, "builder", await homeOf(daemon));
    const token = tendyToken(daemon, 0);
    const tool = async (call: string, input: Json): Promise<Answer> =>
      await rpcAnswer(daemon, "tools.call", token, { call, input });
    await tool("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: FIVE_WORDS },
    });
    const asked = await tool("messages.ask", {
      ...(shelfAsk() as Record<string, Json>),
      context: "starting the project gardens",
      argument: { kind: "page", region: "canvas" },
      questions: [FIVE],
    });
    const ask =
      asked.kind === "queued" && asked.condition.on.kind === "asks"
        ? asked.condition.on.asks[0]!
        : JSON.stringify(asked);
    await rpc(daemon, "asks.answer", daemon.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes, start all five"], words: "" }],
    });
    await tool("board.page", {
      region: "canvas",
      page: "plan",
      body: {
        kind: "markdown",
        markdown: "Boathouse: the slip and the doors.",
      },
    });
    const told = await toldOn(daemon, token, tendy);
    await daemon.stop();
    const options = FIVE.options.map((one) => ({
      label: one.label,
      consequence: one.consequence,
    }));
    expect(told.said.map((line) => [line.line, line.how as Json])).toEqual([
      [
        "Yes, start all five",
        {
          kind: "answered",
          from: "here",
          ask,
          context: "starting the project gardens",
          question: FIVE.question,
          options,
          picked: ["Yes, start all five"],
          words: "",
          page: { kind: "shown", words: FIVE_WORDS },
        },
      ],
    ]);
    const words = checkWords(
      START_FIVE,
      {
        reason: "No rule matched.",
        helper: "safety-reviewer",
        needsWords: false,
      },
      [{ tendy, telling: { kind: "told", told } }],
    );
    expect(words).toContain(
      fenced(
        "An option the person picked in answer to a question this Tendy asked them, which an allow may cite as words: [{ tendy, quote }] for a call that does what the question asked. What the Tendy said it was doing when it asked:",
        "starting the project gardens",
      ),
    );
    expect(words).toContain(
      fenced("The question as they saw it:", FIVE.question),
    );
    expect(words).toContain(
      fenced(
        "The option they picked, whose words an allow quotes:",
        "Yes, start all five",
      ),
    );
    expect(words).toContain(
      fenced(
        "What the option they picked said it would do:",
        "the five gardens start",
      ),
    );
    expect(words).toContain(
      fenced("Another option they were shown:", "Change first"),
    );
    expect(words).toContain(
      fenced("What it said it would do:", "nothing starts yet"),
    );
    expect(words).toContain(
      fenced(
        "The page the question pointed at, as it stood when they picked:",
        FIVE_WORDS,
      ),
    );
    expect(words).not.toContain("Boathouse");
  });
});

describe("a line the person picked on an ask", () => {
  test("is not a point to go back to, since its words were Tend's option and not typed into the composer", async () => {
    const daemon = await picking();
    const asker = await startUnder(daemon, "asker", await homeOf(daemon));
    const ask = await raiseOf(daemon, tendyToken(daemon, 0), [FIVE]);
    await rpc(daemon, "asks.answer", daemon.app, {
      ask,
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes, start all five"], words: "" }],
    });
    const rows = await until(
      async () =>
        (
          await rpcAnswer(daemon, "tendies.transcript", daemon.app, {
            tendy: asker,
            at: null,
          })
        ).rows,
      (all) => all.some((one) => one.row.kind === "answer"),
    );
    const row = rows.find((one) => one.row.kind === "answer")!.n;
    const back = await until(
      async () =>
        (await rpc(daemon, "tendies.goBack", daemon.app, { tendy: asker, row }))
          .body,
      (body) => !JSON.stringify(body).includes(BACK_UNSETTLED),
    );
    await daemon.stop();
    expect(back).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: BACK_NOT_YOURS },
    });
  });
});

describe("the page a pick keeps is only words Tend can show were the ones in view", () => {
  test("a page drawn as html is not kept as words, since its source can hold what the person never saw", async () => {
    const page = await pagePicked(
      async (tool) => {
        await tool("board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "html", html: `<p>Kitchen</p><p hidden>Boathouse</p>` },
        });
      },
      async () => {},
    );
    expect(page).toEqual({ kind: "unkept", region: "canvas" });
  });

  test("a page redrawn while the ask was open is not kept, since the person may have answered on either", async () => {
    const page = await pagePicked(
      async (tool) => {
        await tool("board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: FIVE_WORDS },
        });
      },
      async (tool) => {
        await tool("board.page", {
          region: "canvas",
          page: "plan",
          body: {
            kind: "markdown",
            markdown: "Boathouse: the slip and the doors.",
          },
        });
      },
    );
    expect(page).toEqual({ kind: "unkept", region: "canvas" });
  });

  test("a page redrawn to other words and back while the ask was open is not kept, since the person may have read the other words", async () => {
    const page = await pagePicked(
      async (tool) => {
        await tool("board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: FIVE_WORDS },
        });
      },
      async (tool) => {
        await tool("board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: "Kitchen: cupboards only." },
        });
        await tool("board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: FIVE_WORDS },
        });
      },
    );
    expect(page).toEqual({ kind: "unkept", region: "canvas" });
  });
});
