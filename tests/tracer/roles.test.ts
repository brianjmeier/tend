import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type Call,
  type ListedSetting,
  type RoleInfo,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import {
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
  waiting,
  withoutGitHubSignIn,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

let says = 0;

const nextSay = (): string => `say-${(says += 1)}`;

const ROOT = resolve(import.meta.dir, "../..");

type Skills = Readonly<Record<string, string>>;

type Builder = {
  readonly unchosen: Sent;
  readonly line: TendyLine | null;
  readonly launched: boolean;
  readonly worktree: string;
  readonly skills: Skills;
  readonly viewed: Sent;
  readonly first: readonly TranscriptRow[];
};

type Fixer = {
  readonly line: TendyLine | null;
  readonly launched: boolean;
  readonly worktree: string;
  readonly skills: Skills;
};

type Seen = {
  readonly roles: readonly string[];
  readonly wearable: readonly string[];
  readonly settings: readonly string[];
  readonly repository: ListedSetting | null;
  readonly home: TendyLine;
  readonly unset: { readonly made: boolean; readonly said: string };
  readonly written: Sent;
  readonly allowed: boolean;
  readonly unmatched: { readonly made: boolean; readonly said: string };
  readonly asked: string;
  readonly safety: Sent;
  readonly launches: readonly string[];
  readonly skill: string;
  readonly guidance: string;
  readonly builder: Builder;
  readonly fixer: Fixer;
  readonly words: Sent;
  readonly unknownWords: Sent;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const appeared = (waits: Waiting, path: string): Promise<boolean> =>
  waits.until(
    path,
    () => exists(path),
    (there) => there,
  );

const skillsAt = async (work: string): Promise<Skills> => {
  const args = (await readFile(`${work}/args`, "utf8")).split("\n");
  const plugin = args[args.indexOf("--plugin-dir") + 1]!;
  const names = await readdir(`${plugin}/skills`);
  return Object.fromEntries(
    await Promise.all(
      names.map(async (name) => [
        name,
        await readFile(`${plugin}/skills/${name}/SKILL.md`, "utf8"),
      ]),
    ),
  );
};

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Bench",
    GIT_AUTHOR_EMAIL: "bench@example.invalid",
    GIT_COMMITTER_NAME: "Bench",
    GIT_COMMITTER_EMAIL: "bench@example.invalid",
  };
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
  });
  const [err, code] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
};

const madeRemote = async (root: string): Promise<string> => {
  const bare = `${root}/remote.git`;
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    root,
  );
  await git(
    ["init", "--quiet", "--initial-branch=main", "--", `${root}/seed`],
    root,
  );
  await git(
    ["commit", "--quiet", "--allow-empty", "-m", "first"],
    `${root}/seed`,
  );
  await git(["push", "--quiet", bare, "main"], `${root}/seed`);
  return `file://${bare}`;
};

const lastWords = (rows: readonly TranscriptRow[]): string => {
  const said = rows.filter((row) => row.kind === "agent").at(-1);
  return said?.kind === "agent" ? said.words : "";
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      ROOT,
      "--build",
      "tracer",
    ],
    {
      env: await withoutGitHubSignIn(root, DAEMON_ENV),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(program, ["local"]));
    const waits = await waiting(socket, app, AbortSignal.timeout(50_000));
    const rpc = (
      procedure: string,
      credential: string,
      input: unknown,
    ): Promise<Sent> => send("POST", `/v1/rpc/${procedure}`, credential, input);
    const home = (
      (await rpc("tendies.list", app, {})).body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    const rows = async (): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", app, { tendy: home.id, at: null }))
          .body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const agentRows = async (): Promise<number> =>
      (await rows()).filter((row) => row.kind === "agent").length;
    const turn = async (words: string): Promise<string> => {
      const before = await agentRows();
      await rpc("tendies.say", app, {
        tendy: home.id,
        words,
        id: nextSay(),
        goes: "now",
        files: [],
        pointed: [],
      });
      return lastWords(
        await waits.until(
          `the answer to ${words}`,
          rows,
          (seen) =>
            seen.filter((row) => row.kind === "agent").length !== before,
        ),
      );
    };
    const work = `${under}/worktrees/${home.id}`;

    const infos = (await rpc("roles.list", app, {}))
      .body as readonly RoleInfo[];
    const listedSettings = (await rpc("settings.list", app, {}))
      .body as readonly ListedSetting[];
    const unsetSaid = await turn("run `touch before-rules`");
    const rules = {
      bash: { allow: ["touch allowed"] },
      tend: { tend: { allow: ["garden.start *", "push.push *", "pr.view *"] } },
    };
    const written = await rpc("settings.write", app, {
      tendy: home.id,
      id: "safety-rules.rules",
      path: [],
      value: [rules],
    });
    await turn("run `touch allowed`");
    const unmatchedSaid = await turn("run `touch unmatched`");
    const before = await agentRows();
    await rpc("tendies.say", app, {
      tendy: home.id,
      words: 'ask the person "Shall I go on?"',
      id: nextSay(),
      goes: "now",
      files: [],
      pointed: [],
    });
    const programAsks = async (): Promise<readonly Call[]> =>
      ((await rpc("asks.list", app, {})).body as readonly Call[]).filter(
        (ask) => ask.askedBy === "program",
      );
    const raised = (
      await waits.until(
        "the program's ask",
        programAsks,
        (seen) => seen.length > 0,
      )
    )[0];
    await rpc("asks.answer", app, {
      ask: raised?.id ?? "ask-none",
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    const asked = lastWords(
      await waits.until(
        "the answer after the ask",
        rows,
        (seen) => seen.filter((row) => row.kind === "agent").length !== before,
      ),
    );
    const token = await readFile(`${work}/token`, "utf8");
    const safety = await rpc("tools.call", token, {
      call: "garden.start",
      input: {
        role: "safety-reviewer",
        parent: home.id,
        name: "Judge the garden",
        brief: "judge the garden",
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      },
    });
    const args = (await readFile(`${work}/args`, "utf8")).split("\n");
    const plugin = args[args.indexOf("--plugin-dir") + 1]!;
    const builderStart = {
      name: null,
      role: "builder",
      parent: home.id,
      brief: "add the missing test on the shelf",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
    };
    const unchosen = await rpc("tendies.start", app, builderStart);
    const remote = await madeRemote(root);
    await rpc("settings.write", app, {
      tendy: home.id,
      id: "repository",
      path: [],
      value: remote,
    });
    const builderId = startedBy(
      (await rpc("tendies.start", app, builderStart)).body as Answer,
    );
    const builderWork = `${under}/worktrees/${builderId}`;
    const launched =
      builderId !== null &&
      (await appeared(waits, `${builderWork}/conversations`));
    const builderToken = launched
      ? await readFile(`${builderWork}/token`, "utf8")
      : "";
    const builderRows = async (): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", app, { tendy: builderId, at: null }))
          .body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    await waits.until(
      "the Builder's first words",
      builderRows,
      (seen) => lastWords(seen) !== "",
    );
    const fixerId = startedBy(
      (
        await rpc("tendies.start", app, {
          name: null,
          role: "fixer",
          parent: home.id,
          brief: "answer the review on the shelf pull request",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
        })
      ).body as Answer,
    );
    const fixerWork = `${under}/worktrees/${fixerId}`;
    const fixerLaunched =
      fixerId !== null && (await appeared(waits, `${fixerWork}/conversations`));
    const seen: Seen = {
      roles: infos.map((role) => role.id),
      wearable: infos.filter((role) => role.pickable).map((role) => role.id),
      settings: listedSettings.map((listed) => listed.setting.id),
      repository:
        listedSettings.find((listed) => listed.setting.id === "repository") ??
        null,
      home,
      unset: { made: await exists(`${work}/before-rules`), said: unsetSaid },
      written,
      allowed: await exists(`${work}/allowed`),
      unmatched: {
        made: await exists(`${work}/unmatched`),
        said: unmatchedSaid,
      },
      asked,
      safety,
      launches: (await readFile(`${work}/conversations`, "utf8"))
        .trim()
        .split("\n"),
      guidance: args
        .slice(
          args.indexOf("--append-system-prompt") + 1,
          args.indexOf("--mcp-config"),
        )
        .join("\n"),
      skill: args.includes("--plugin-dir")
        ? await readFile(`${plugin}/skills/role/SKILL.md`, "utf8")
        : "",
      builder: {
        unchosen,
        worktree: builderWork,
        line:
          (
            (await rpc("tendies.list", app, {})).body as readonly TendyLine[]
          ).find((tendy) => tendy.id === builderId) ?? null,
        launched,
        skills: launched ? await skillsAt(builderWork) : {},
        viewed: await rpc("tools.call", builderToken, {
          call: "pr.view",
          input: { owner: "acme", repo: "shelf", number: 1, reading: "whole" },
        }),
        first: launched ? await builderRows() : [],
      },
      fixer: {
        line:
          (
            (await rpc("tendies.list", app, {})).body as readonly TendyLine[]
          ).find((tendy) => tendy.id === fixerId) ?? null,
        launched: fixerLaunched,
        worktree: fixerWork,
        skills: fixerLaunched ? await skillsAt(fixerWork) : {},
      },
      words: await rpc("roles.words", app, { role: "builder" }),
      unknownWords: await rpc("roles.words", app, { role: "builders" }),
    };
    daemon.kill("SIGTERM");
    await daemon.exited;
    return seen;
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the Gardener, Safety, the Builder and the Fixer are the real roles of a daemon", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-roles-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("every toolkit in toolkits/ and the seven roles load together", () => {
    expect([
      seen.roles,
      seen.settings.includes("safety-rules.rules") &&
        seen.settings.includes("safety-rules.decisions"),
    ]).toEqual([
      [
        "agent",
        "builder",
        "fixer",
        "gardener",
        "reader",
        "reviewer",
        "safety-reviewer",
      ],
      true,
    ]);
  });

  test("the Agent, the Builder, the Fixer, the Gardener, the Reader and the Reviewer are the roles a started Tendy can wear", () => {
    expect(seen.wearable).toEqual([
      "agent",
      "builder",
      "fixer",
      "gardener",
      "reader",
      "reviewer",
    ]);
  });

  test("settings list the garden's repository, a folder or a repository's address left empty, and the token the Builder's Linear calls read, and nothing of GitHub's", () => {
    expect(seen.repository).toMatchObject({
      setting: {
        label:
          "The repository this garden's Tendies work in, each in a worktree of its own",
        control: { kind: "repository" },
        value: "",
      },
      default: "",
    });
    expect([
      seen.settings.includes("tickets.linear.token"),
      seen.settings.filter((id) => id.startsWith("github.")),
    ]).toEqual([true, []]);
  });

  test("a Builder started from Home is listed under Home's Tendy, wearing the Builder, and is launched in its worktree with its own and its toolkits' skills where its program reads them", () => {
    expect(seen.builder.line).toMatchObject({
      role: "builder",
      parent: seen.home.id,
    });
    expect(seen.builder.launched).toBe(true);
    expect(seen.builder.worktree).toEndWith(
      `/u/worktrees/${seen.builder.line?.id}`,
    );
    expect(seen.builder.skills).toEqual({
      role: expect.stringContaining(
        "You are a Builder. Your brief says what the work is for",
      ),
      "pull-requests": expect.stringContaining(
        "Your work ends only when your change is committed, its tests and typechecks have run, and it is handed in",
      ),
      fixing: expect.stringContaining("Treat every finding as a hypothesis"),
      saving: expect.stringMatching(
        /\btendy\.listeners\b.*\btendy\.listen\b.*looks is zero.*successful check.*including refinements.*saving\.draft.*saving\.propose.*Only after the save succeeds.*ask Home.*tendy\.unlisten/s,
      ),
      "relay-on-cloudflare": expect.stringContaining("tend-phone-relay"),
      "speaking-as-tendy": expect.stringContaining("In Slack"),
      advising: expect.stringContaining("Change nothing."),
      "work-and-dependencies": expect.stringContaining(
        "Trace what each step needs and what will satisfy it.",
      ),
      "visual-kit": expect.stringContaining("Diagram("),
    });
  });

  test("a Fixer started from Home is listed under Home's Tendy, wearing the Fixer, and is launched in its worktree of the garden's repository with its skill role where its program reads it", () => {
    expect(seen.fixer.line).toMatchObject({
      role: "fixer",
      parent: seen.home.id,
    });
    expect(seen.fixer.launched).toBe(true);
    expect(seen.fixer.worktree).toEndWith(
      `/u/worktrees/${seen.fixer.line?.id}`,
    );
    expect(seen.fixer.skills.role).toContain(
      "You are a Fixer. You are handed one fix round on a pull request.",
    );
  });

  test("a Builder started from the app's procedure answers its brief with nothing said: the brief is the person's first words in its transcript", () => {
    expect(
      seen.builder.first.filter(
        (row) => row.kind === "person" || row.kind === "agent",
      ),
    ).toEqual([
      {
        kind: "person",
        words: "add the missing test on the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed" },
      },
      {
        kind: "agent",
        words: "I heard: add the missing test on the shelf",
        ended: { kind: "whole" },
      },
    ]);
  });

  test("roles.words answers the Builder's tools, listeners and supervision from the real code folder, and refuses a role it does not hold", () => {
    expect(seen.words.status).toBe(200);
    expect(
      (seen.words.body as { readonly tools: readonly string[] }).tools,
    ).toEqual(
      expect.arrayContaining([
        "push.push",
        "pr.view",
        "pr.requestReview",
        "garden.start",
        "pr.keepBlocks",
        "pr.trainEdge",
      ]),
    );
    expect(seen.words.body).toMatchObject({
      listens: [
        "watch",
        "orphans",
        "afters",
        "place-train",
        "far-checks",
        "browsers-build",
        "browsers-take-back",
        "browsers-ask-for-room",
        "browsers-offer-room",
        "browsers-sweep",
        "servers-build",
        "servers-take-back",
        "servers-ask-for-room",
        "servers-offer-room",
        "servers-sweep",
      ],
    });
    expect(seen.unknownWords).toMatchObject({
      status: 404,
      body: { error: { kind: "unknown" } },
    });
  });

  test("with no repository chosen a Builder's start is refused naming Home's board as where to choose it, and, on a daemon whose home's git has no credential helper and whose gh exits 1 so no real sign-in of the machine running the test can answer, a GitHub read is refused saying how to sign in", () => {
    expect(seen.builder.unchosen).toEqual({
      status: 200,
      body: {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Home has no repository chosen, and a builder works in a worktree of one: choose the repository on Home's board, then start it again",
        },
      },
    });
    expect(seen.builder.viewed).toMatchObject({
      status: 200,
      body: {
        kind: "refused",
        refusal: {
          why: "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it",
        },
      },
    });
  });

  test("words to Home launch its program once, however many turns follow", () => {
    expect(seen.launches.length).toBe(1);
  });

  test("Home gets the role as a skill file and only its cue and the tool location in the system prompt", () => {
    expect(seen.guidance).toMatch(
      /^Read the `role` skill before your first action\.\n\nTend's tools are at `mcp__tend_[0-9a-f]{16}__<tool>`\.\n$/,
    );
    expect(seen.skill).toContain(
      "You are a Gardener: you head a garden, and the person reaches every Tendy in it through you.",
    );
  });

  test("with no rules chosen, Home's own command matches no rule and goes to the reviewer, which refuses it here, and it does not run", () => {
    expect([seen.unset.made, seen.unset.said]).toEqual([
      false,
      expect.stringContaining(
        "the stand-in reviewer refuses a call that does not say review-allows",
      ),
    ]);
  });

  test("once rules are chosen, the command they allow runs and an unmatched one goes to the reviewer, which refuses it here", () => {
    expect(seen.written).toMatchObject({ status: 200, body: { kind: "done" } });
    expect([seen.allowed, seen.unmatched.made, seen.unmatched.said]).toEqual([
      true,
      false,
      expect.stringContaining(
        "the stand-in reviewer refuses a call that does not say review-allows",
      ),
    ]);
  });

  test("a native ask passes the gate, reaches the person as a Tend ask, and the answer goes back to the program", () => {
    expect(seen.asked).toBe("The person answered: Shall I go on? → Yes.");
  });

  test("garden.start of the Safety tool's reviewer is refused: a helper is started by the tool that lists it", () => {
    expect(seen.safety).toMatchObject({
      status: 200,
      body: { kind: "refused", refusal: { kind: { kind: "denied" } } },
    });
    expect(JSON.stringify(seen.safety.body)).toContain(
      "safety-reviewer is a helper safety-rules starts",
    );
  });
});
