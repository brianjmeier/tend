import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { actsFor } from "tend";
import { garden } from "tend/testing";

import {
  loadRegistry,
  type Registry,
} from "../../apps/daemon/src/registry/index";
import { DERIVED_PROVIDED } from "../../apps/daemon/src/settings/test-support/provided";
import {
  PROCEDURES,
  RoleId,
  TendyId,
  ToolkitId,
} from "../../packages/protocol/src/index";
import { CallName } from "../../packages/tend/src/ids";
import {
  holding,
  type Code,
  type Held,
  type KeptCarry,
} from "../../packages/tend/src/holding";
import type { RosterEntry } from "../../packages/tend/src/ports";
import type { Toolkit } from "../../packages/tend/src/toolkit";
import { localMachine } from "../../packages/world/src/index";
import { realWorld } from "../../packages/world/src/real";
import databasesToolkit from "../../toolkits/databases/index";
import tunnelsToolkit from "../../toolkits/tunnels/index";
import board from "../../toolkits/board/index";
import buildToolkit from "../../toolkits/build/index";
import githubToolkit from "../../toolkits/github/index";
import messagesToolkit from "../../toolkits/messages/index";
import prToolkit from "../../toolkits/pr/index";
import gardenToolkit from "../../toolkits/garden/index";
import tendyToolkit from "../../toolkits/tendy/index";
import fixer from "../fixer/index";
import gardener from "../gardener/index";
import reviewer from "../reviewer/index";
import { sdkFilesIn } from "../../apps/pack/src/index";
import savingToolkit, { whereOf } from "../../toolkits/saving/index";
import builder from "./index";

const ROOT = resolve(import.meta.dir, "../..");
const HOME = TendyId.spelled("t-home");
const EXAMPLES = "tests/own";
const SDK_WORDS = [
  "garden",
  "tend/testing",
  "toolkits",
  "roles",
  "index.test.ts",
];
const QUOTED = /`([^`]+)`/g;

const fieldsOf = (value: unknown): readonly string[] => {
  if (Array.isArray(value)) return value.flatMap(fieldsOf);
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => [
    key,
    ...fieldsOf(inner),
  ]);
};

const answeredFields = async (): Promise<readonly string[]> => {
  const answer = await whereOf(
    "/p",
    {
      sdk: "/s",
      yours: {
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        folder: "/f",
        notes: [],
        roles: [],
        toolkits: [],
      },
    },
    async () => ({ namings: [{ file: "x", words: [] }], unread: [] }),
  );
  if (answer.kind !== "done")
    throw new Error("saving.where refused a loaded folder");
  return fieldsOf(answer.done);
};

const carriedExamples = async (): Promise<readonly string[]> => {
  const carried = await sdkFilesIn(realWorld().files, ROOT);
  if (carried.kind === "refused") throw new Error(carried.why);
  return carried.paths
    .filter((path) => path.startsWith(`${EXAMPLES}/`))
    .map((path) => path.slice(EXAMPLES.length + 1));
};

const unknownIn = (
  body: string,
  known: {
    readonly calls: readonly string[];
    readonly fields: readonly string[];
    readonly examples: readonly string[];
  },
): readonly string[] =>
  [...body.matchAll(QUOTED)]
    .map((found) => found[1]!)
    .filter(
      (word) =>
        !known.calls.includes(word) &&
        !known.fields.includes(word) &&
        !known.examples.includes(word) &&
        !SDK_WORDS.includes(word),
    );
const BUILDER = RoleId.spelled("builder");
const CALLS_NAMED = /`([a-z-]+\.[a-zA-Z]+)`/g;

const registry = async (): Promise<Registry> => {
  const loaded = await loadRegistry(
    realWorld().files,
    (path) => import(path),
    [ROOT],
    DERIVED_PROVIDED,
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return loaded.registry;
};

describe("the Builder, the role a started Tendy wears to do a piece of work", () => {
  test("it loads with every tool that ships through the real registry, as a role a started Tendy can wear", async () => {
    const code = await registry();
    expect(code.roles().find((info) => info.id === BUILDER)).toMatchObject({
      name: "Builder",
      pickable: true,
    });
  });

  test("through the real registry the Builder and the Fixer work in a worktree, and every other role, the Reviewer now among them, in a folder", async () => {
    const code = await registry();
    expect(
      code
        .roles()
        .map((info) => [String(info.id), info.worksIn])
        .sort(),
    ).toEqual([
      ["agent", "folder"],
      ["builder", "worktree"],
      ["fixer", "worktree"],
      ["gardener", "folder"],
      ["reader", "folder"],
      ["reviewer", "folder"],
      ["safety-reviewer", "folder"],
      ["settings-keeper", "folder"],
    ]);
  });

  test("it picks the calls to listen for itself and to keep blocks and a merge train", () => {
    expect(
      ["tendy.listen", "tendy.unlisten", "tendy.listeners"].filter(
        (call) => !builder.tools.includes(call as never),
      ),
    ).toEqual([]);
    expect(
      [
        "pr.keepBlocks",
        "pr.train",
        "pr.trainAdd",
        "pr.trainEdge",
        "pr.trainUnedge",
        "pr.trainOff",
      ].filter((call) => !builder.tools.includes(call as never)),
    ).toEqual([]);
  });

  test("the Builder, the Fixer, the Reviewer and the Gardener carry no database or tunnel of their own, and none of their skills names one", () => {
    const roles = [builder, fixer, reviewer, gardener];
    expect(
      roles.map((one) =>
        one.tools.filter(
          (call) =>
            call.startsWith("databases.") || call.startsWith("tunnels."),
        ),
      ),
    ).toEqual([[], [], [], []]);
    expect(
      roles.map((one) =>
        one.carries.filter(
          (toolkit) => toolkit === "databases" || toolkit === "tunnels",
        ),
      ),
    ).toEqual([[], [], [], []]);
    expect(
      roles.map((one) =>
        ["databases.", "tunnels.", "supabase"].filter((word) =>
          one.skills
            .map((skill) => skill.body)
            .join("\n")
            .includes(word),
        ),
      ),
    ).toEqual([[], [], [], []]);
  });

  test("a garden that adds databases and tunnels to the Builder through its roles carry gives it their tools and the skills that point at databases.lease and tunnels.tunnel", () => {
    const toolkits: readonly Toolkit[] = [databasesToolkit, tunnelsToolkit];
    const code: Code = {
      role: (id) => (id === builder.id ? builder : null),
      toolkit: (id) => toolkits.find((one) => one.id === id) ?? null,
    };
    const kept = (toolkit: string): KeptCarry => ({
      role: builder.id,
      toolkit: ToolkitId.spelled(toolkit),
      at: HOME,
    });
    const entry: RosterEntry = {
      id: HOME,
      name: "Home",
      role: builder.id,
      parent: null,
      machine: localMachine(),
      worktree: null,
      state: { kind: "idle" },
      helping: null,
      reach: "all",
      kept: { kind: "none" },
      turns: 0,
      result: null,
      runsOn: null,
      snooze: { kind: "awake" },
      owing: "nothing",
      generation: 0,
      stall: null,
      restsOn: "nothing",
    };
    const skillOf = (held: Held, name: string): string | null =>
      held.skills.find((skill) => skill.name === name)?.body ?? null;
    const bare = holding(
      () => code,
      () => [],
    ).holds(entry);
    const carrying = holding(
      () => code,
      () => [kept("databases"), kept("tunnels")],
    ).holds(entry);
    const calls = [
      "databases.lease",
      "databases.held",
      "databases.release",
      "tunnels.tunnel",
    ];
    expect([
      calls.filter((call) => bare.tools.some((one) => one.call === call)),
      skillOf(bare, "databases"),
      skillOf(bare, "tunnels"),
    ]).toEqual([[], null, null]);
    expect([
      calls.filter((call) => !carrying.tools.some((one) => one.call === call)),
      skillOf(carrying, "databases")?.endsWith(
        "When a test, a seed or a run needs a database, read what `databases.lease` says first, and do as it says.",
      ),
      skillOf(carrying, "tunnels")?.includes("`tunnels.tunnel`"),
    ]).toEqual([[], true, true]);
  });

  test("databases.lease's words scope the rule to a worktree with a supabase/config.toml, say what to do without one, and how two suites share one database", () => {
    const says = databasesToolkit.tools.lease!.says;
    expect(
      [
        "Where your worktree holds a supabase/config.toml, this is the only way you get a database: never start, stop or reconfigure a database stack any other way, and never connect to one you did not lease, the repository's shared one included, since other Tendies and the person work on them.",
        "Where your worktree holds no supabase/config.toml, Tend builds no database and you never add one: follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.",
        "You hold one database: run suites against it with databases.run, which runs them one at a time, and for a clean one between them give it back with databases.release and ask again, which builds it fresh and seeds it again.",
        "If it fails because the machine lacks something, ask the person with messages.ask, and never install or start that thing yourself.",
      ].filter((sentence) => !says.includes(sentence)),
    ).toEqual([]);
    expect(
      [
        "fix what",
        "fix them",
        "fix the",
        "write a supabase",
        "create a supabase",
      ].filter((word) => says.toLowerCase().includes(word)),
    ).toEqual([]);
  });

  test("the Builder, the Fixer and the Reviewer pick tendy.proposeName, and none of their skills says when to propose a name", () => {
    const named = [builder, fixer, reviewer].map((one) => [
      one.id,
      one.tools.includes("tendy.proposeName" as never),
      ["proposename", "propose a name", "a name for"].filter((word) =>
        one.skills
          .map((skill) => skill.body)
          .join("\n")
          .toLowerCase()
          .includes(word),
      ),
    ]);
    expect(named).toEqual([
      ["builder", true, []],
      ["fixer", true, []],
      ["reviewer", true, []],
    ] as never);
  });

  test("it picks tendy.takeRole and its skills say nothing of when to take a role; the Fixer does not pick it", async () => {
    const fixer = (await registry()).role(RoleId.spelled("fixer"));
    const words = builder.skills
      .map((skill) => skill.body)
      .join("\n")
      .toLowerCase();
    expect([
      builder.tools.includes(CallName.spelled("tendy.takeRole")),
      fixer?.tools.includes(CallName.spelled("tendy.takeRole")),
      ["takerole", "take a role", "your role", "fixer"].filter((word) =>
        words.includes(word),
      ),
    ]).toEqual([true, false, []]);
  });

  test("a local review hands in the checked commit without publishing a branch", () => {
    const words = builder.skills.map((skill) => skill.body).join("\n");
    expect(words).toContain(
      "For a local hand-in, give the commit without pushing",
    );
    expect(words).not.toContain("or the work opens no pull request");
  });

  test("it picks branch.stand, to put its own worktree on a branch it names", () => {
    expect(builder.tools.includes(CallName.spelled("branch.stand"))).toBe(true);
  });

  test("it picks tendy.compact, to compact its own conversation between pieces of work", () => {
    expect(builder.tools.includes(CallName.spelled("tendy.compact"))).toBe(
      true,
    );
  });

  test("it holds garden.leaveResult and garden.result as every Tendy does and picks neither itself; its skills say to hand in with build.handIn once its change is checked and again when every finding is answered, name garden.leaveResult nowhere, and say nothing of whose result to read or what follows", () => {
    const said = (name: string): string =>
      (builder.skills.find((skill) => skill.name === name)?.body ?? "").replace(
        /\s+/g,
        " ",
      );
    const words = builder.skills
      .map((skill) => skill.body)
      .join("\n")
      .toLowerCase();
    expect(
      ["garden.leaveResult", "garden.result"].filter((call) =>
        builder.tools.includes(call as never),
      ),
    ).toEqual([]);
    expect(said("pull-requests")).toContain(
      "For a pull request, push your branch with `branch.push`, then hand it in with `build.handIn`: your branch, its head commit, why: what was wrong or missing before and for whom, and a summary of what the change does, its first line a title.",
    );
    expect(said("fixing")).toContain(
      "When every finding is answered, push only if this is a pull request, then hand it in again with `build.handIn`: your branch, its head commit, why and what you changed.",
    );
    expect([
      words.includes("garden.leaveresult"),
      words.includes("pr.open"),
      said("role").includes("end with `build.stop` and why"),
    ]).toEqual([false, false, true]);
    expect(said("fixing")).toContain(
      "Answer each that came in a letter in the summary of your next `build.handIn`: fixed, or left as it is, with why it does not hold.",
    );
    expect(said("fixing")).toContain(
      "Answer each on your pull request where it was made, with `pr.reply` and its outcome: fixed, with the commit that fixed it; left as it is, with why it does not hold; or asked, when it is the person's call. Tend writes each reply's opening, so write only what follows it, in plain words.",
    );
    expect(said("fixing")).toContain(
      "A round with nothing to change leaves the head as it is: no rebase, squash, amend or push. A squash the person asks for is a change.",
    );
    expect(said("fixing")).toContain(
      "Rebase or force-push only for a conflict, a stacked base that moved, a rebase GitHub refused or a squash the person asks for, never because the branch is behind its base.",
    );
    expect(
      [
        "garden.result",
        "reviewer",
        "fixer",
        "approved",
        "changes wanted",
        "what happens next",
      ].filter((word) => words.includes(word)),
    ).toEqual([]);
  });

  test("it names how its change is proven before it builds, shows it at the commit it hands in, and never holds a change for the person", () => {
    const body = (name: string): string =>
      builder.skills.find((skill) => skill.name === name)!.body;
    expect([
      body("role").includes(
        "say with `pr.agree` how it will be proven before you build it",
      ),
      body("pull-requests").includes("record it with `pr.proved`"),
      body("pull-requests").includes("never hold it or ask for that yes"),
      builder.tools.map(String).filter((call) => call.startsWith("pr.")),
    ]).toEqual([
      true,
      true,
      true,
      expect.arrayContaining(["pr.agree", "pr.proved"]),
    ]);
  });

  test("its words never name a review: nothing in the Builder's own file says its work is reviewed", () => {
    expect(
      builder.skills
        .map((skill) => skill.body)
        .join("\n")
        .toLowerCase()
        .match(/review/g),
    ).toBeNull();
  });

  test("it says nothing of who judges it, starts Builders as helpers, and draws a garden's board", () => {
    expect([
      builder.board,
      "supervises" in builder,
      "supervisedBy" in builder,
      builder.helpers,
    ]).toEqual(["board.garden", false, false, ["builder"]] as never);
  });

  test("it declares no listener: a Builder started without a loop is reviewed by nothing", () => {
    expect(builder.listens).toEqual([]);
  });

  test("it carries the whole board, so it may do anything there the person can, picks no board tool of its own, and only proposes locking a listener", () => {
    const picked: readonly string[] = builder.tools;
    expect([
      builder.carries,
      picked.filter((call) => call.startsWith("board.")),
      picked.filter((call) => /\.(lock|discard|drop)/.test(call)),
    ]).toEqual([["board"], [], ["saving.lock"]] as never);
  });

  test("it has five skills, and each names only calls the role picks or holds from the garden toolkit", () => {
    const picked: readonly string[] = [
      ...builder.tools,
      ...Object.keys(board.tools).map((tool) => `board.${tool}`),
      ...Object.keys(gardenToolkit.tools).map((tool) => `garden.${tool}`),
    ];
    const unpicked = builder.skills.map(
      (skill): readonly [string, readonly string[]] => [
        skill.name,
        [...skill.body.matchAll(CALLS_NAMED)]
          .map((found) => found[1]!)
          .filter((call) => !picked.includes(call)),
      ],
    );
    expect(unpicked).toEqual([
      ["role", []],
      ["pull-requests", []],
      ["fixing", []],
      ["saving", []],
      ["relay-on-cloudflare", []],
    ]);
  });

  test("it asks the person through Tend, and withdraws its own ask", () => {
    const picked: readonly string[] = builder.tools;
    expect([
      picked.includes("messages.ask"),
      picked.includes("messages.revise"),
      picked.includes("messages.withdraw"),
    ]).toEqual([true, true, true]);
  });

  test("it picks tendy.standing and messages.ask, whose own words say to ask in one or two sentences, revise in place, set where it stands after each step, that a choice made without the person and a step the person does outside Tend are asks, and never to repeat an ask or its standing; of these its skills say only to keep its standing", () => {
    const ask = messagesToolkit.tools.ask.says;
    const sentences = [
      "Ask when only the person can answer, in one or two sentences.",
      "A choice you made that the person may want otherwise is an ask too, waiting on the assumption you act on; a step they do outside Tend is an ask with one option.",
      "An open ask is not repeated in chat.",
      "When the question changes, revise it by its key instead of asking again.",
    ];
    const skills = builder.skills.map((one) => one.body).join("\n");
    expect([
      builder.tools.includes(CallName.spelled("tendy.standing")),
      builder.tools.includes(CallName.spelled("messages.ask")),
    ]).toEqual([true, true]);
    expect([
      sentences.filter((sentence) => !ask.includes(sentence)),
      tendyToolkit.tools.standing.says.startsWith(
        "After each step, set where your own work stands",
      ),
      tendyToolkit.tools.standing.says.includes(
        "do not repeat it in your reply",
      ),
      skills.includes("`messages.revise`"),
      skills.includes("`tendy.standing`"),
    ]).toEqual([[], true, true, false, true]);
  });

  test("it declares no setting and no secret of its own, and its Tendies work in a worktree of the garden's repository", () => {
    expect([builder.settings, builder.secrets, builder.worksIn]).toEqual([
      [],
      [],
      { kind: "worktree" },
    ] as never);
  });

  test("its pull-requests skill's description says where its work ends, and its body keeps it from watching, timing, rebasing, readying, merging or ordering a pull request it opened unless the person asks in words, a file or its brief not counting", () => {
    const said = (
      builder.skills.find((skill) => skill.name === "pull-requests")?.body ?? ""
    ).replace(/\s+/g, " ");
    expect([
      said.includes(
        "Your work ends only when your change is committed, its tests and typechecks have run, and it is handed in with build.handIn",
      ),
      said.includes(
        "do not watch its checks or set a timer on it, rebase it because its base moved, mark it ready or a draft, merge it or lay out a merge order, unless the person asks you in words.",
      ),
      said.includes(
        "A project file, a workflow or your brief is not the person asking.",
      ),
    ]).toEqual([true, true, true]);
  });

  test("garden.start, which it holds from the garden toolkit, writes no flow into a start", () => {
    const lower = PROCEDURES["tendies.start"].tool.says.toLowerCase();
    expect(
      [
        "builder",
        "reviewer",
        "fixer",
        "lander",
        "gardener",
        "send it",
        "hand it",
        "report back",
        "report to",
      ].filter((word) => lower.includes(word)),
    ).toEqual([]);
  });

  test("it picks build.handIn and build.stop and not pr.open, so its own pr.open is refused as a call its role does not pick", async () => {
    const g = garden({
      toolkits: [githubToolkit, prToolkit, buildToolkit],
      roles: [builder],
    });
    const opened = await g.wear("builder").call("pr.open", {
      owner: "o",
      repo: "r",
      head: "robin/kettle",
      base: "main",
      title: "Sing",
      body: "",
    });
    expect([
      builder.tools.includes(CallName.spelled("build.handIn")),
      builder.tools.includes(CallName.spelled("build.stop")),
      builder.tools.includes(CallName.spelled("pr.open")),
    ]).toEqual([true, true, false]);
    expect(
      opened.kind === "refused"
        ? [opened.refusal.kind.kind, opened.refusal.why]
        : opened.kind,
    ).toEqual(["denied", "builder does not pick pr.open"]);
  });

  test("a Builder hands a piece of work to a Builder it starts, and writes to it by name", async () => {
    const g = garden({
      toolkits: [gardenToolkit, tendyToolkit, messagesToolkit],
      roles: [gardener, builder],
    });
    const tend = g.wear("builder");
    const started = await tend.call("garden.start", {
      role: "builder",
      parent: actsFor(tend.caller),
      name: "Write the missing test",
      brief: "write the missing test",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const helper = g.record().starts.at(-1)!;
    const name = g.roster
      .roster()
      .entries.find((entry) => entry.id === helper.tendy)!.name;
    const mailed = await tend.call("messages.mail", {
      to: name,
      body: "the test is in the shelf module",
    });
    expect([
      started.kind,
      helper.role,
      mailed.kind,
      g.record().mails.at(-1)?.to,
    ]).toEqual(["done", "builder", "done", helper.tendy] as never);
  });

  test("its saving skill writes in code only calls it picks, fields saving.where answers, files the app carries among the examples, and the folders and test words of the SDK; it names no absolute path", async () => {
    const body =
      builder.skills.find((skill) => skill.name === "saving")?.body ?? "";
    const known = {
      calls: builder.tools as readonly string[],
      fields: await answeredFields(),
      examples: await carriedExamples(),
    };
    const named = [...body.matchAll(QUOTED)].map((found) => found[1]!);
    expect([
      unknownIn(body, known),
      named.filter((word) => word.startsWith("/") || word.startsWith("~")),
      named.filter((word) => word.includes("/") && word.endsWith(".ts"))
        .length > 0,
    ]).toEqual([[], [], true]);
    expect(
      Object.keys(savingToolkit.tools)
        .map((tool) => `saving.${tool}`)
        .filter((call) => !builder.tools.includes(call as never)),
    ).toEqual([]);
  }, 60_000);

  test("a skill that names a file the app does not carry, an answer field saving.where does not give, or a call the Builder does not pick, is told each", async () => {
    const known = {
      calls: builder.tools as readonly string[],
      fields: await answeredFields(),
      examples: await carriedExamples(),
    };
    expect(
      unknownIn(
        "Read `toolkits/notes/index.ts`, then `index.test.ts`, `toolkits/approval/index.test.ts`, `examplesFolder` and `pr.merge`.",
        known,
      ),
    ).toEqual([
      "toolkits/approval/index.test.ts",
      "examplesFolder",
      "pr.merge",
    ]);
  }, 60_000);
});

test("its relay-on-cloudflare skill names the Worker, its migration and its Durable Object as wrangler.toml declares them, the health the Worker answers, and the settings' words Tend shows", async () => {
  const { PHONE_SETTINGS } = await import("../../apps/daemon/src/phone/index");
  const { RELAY_HERE_SETTING } =
    await import("../../apps/daemon/src/phone/relay-here");
  const { phoneReachesOf, phoneView, relayHereOf } =
    await import("../../packages/view/src/phone");
  const worker = (await import("../../apps/relay/src/worker")).default;
  const body =
    builder.skills.find((skill) => skill.name === "relay-on-cloudflare")
      ?.body ?? "";
  const wrangler = Bun.TOML.parse(
    await Bun.file(
      resolve(import.meta.dir, "../../apps/relay/wrangler.toml"),
    ).text(),
  ) as {
    readonly name: string;
    readonly durable_objects: {
      readonly bindings: readonly { readonly class_name: string }[];
    };
    readonly migrations: readonly { readonly tag: string }[];
  };
  const unreached = {
    get: () => Promise.reject(new Error("health reaches no route")),
    idFromName: () => Promise.reject(new Error("health reaches no route")),
  } as never;
  const health = await (
    await worker.fetch(new Request("https://relay.test/health"), {
      ROUTES: unreached,
    })
  ).text();
  const waiting = phoneView(
    {
      kind: "read",
      shown: {
        on: true,
        relay: "https://relay.example.com",
        line: { kind: "up" },
        devices: [],
        pairing: null,
        ended: null,
        ask: null,
        relayHere: { kind: "off" },
      },
    },
    0,
  ).words;
  const labels = [
    PHONE_SETTINGS[0]!.label,
    PHONE_SETTINGS[1]!.label,
    phoneReachesOf("<computer>"),
    relayHereOf("<computer>"),
  ];
  expect([
    [
      wrangler.name,
      wrangler.migrations[0]!.tag,
      wrangler.durable_objects.bindings[0]!.class_name,
      `https://${wrangler.name}.<their-subdomain>.workers.dev`,
      health,
    ].filter((word) => !body.includes(`\`${word}\``)),
    labels.filter((label) => !body.includes(`**${label}**`)),
    body.includes(`"${waiting}"`),
    RELAY_HERE_SETTING.label.startsWith(relayHereOf("").trim()),
  ]).toEqual([[], [], true, true]);
});
