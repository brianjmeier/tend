import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  cp,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { realClient } from "../../packages/client/src/real";
import { lines } from "../../packages/programs/src/lines";
import {
  SayId,
  startedBy,
  type Answer,
  type LiveLine,
  type TendyId,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  ORIGIN,
  hearing,
  programmed,
  sender,
  waiting,
} from "./daemon";

const OPENCODE_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/opencode/stand-in.ts",
);
const GROWING = "run `printf one; sleep 0.2; printf two`";

const GATEKEEPER = `import { defineToolkit, done, type Gated, type GatedCall, type Ruling, type Tend } from "tend"

type Own = Exclude<Gated, { readonly kind: "tool" }>

const own = async (_tend: Tend, call: GatedCall): Promise<Own | null> => (call.gated.kind === "tool" ? null : call.gated)

const judge = async (_tend: Tend, _call: GatedCall, gated: Own): Promise<Ruling> => {
  if (gated.kind === "program") return { kind: "refuse", reason: \`the hook judged \${gated.tool}, which Tend judges already\`, stands: "until the person speaks" }
  if (gated.line.includes("kept-out")) return { kind: "refuse", reason: "the gatekeeper keeps kept-out out", stands: "until the person speaks" }
  return { kind: "allow", reason: "the gatekeeper lets it in", words: null }
}

export default defineToolkit({
  id: "gatekeeper",
  name: "Gatekeeper",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { lets: { says: "What the gatekeeper lets in.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("lets", "all but kept-out") } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: { covers: "owner", supervisors: [{ id: "own-calls", when: own, then: judge }], helpers: [] },
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
})
`;

const launcher = (
  standIn: string,
  root: string,
  version: "1" | "2",
): string => `#!/bin/sh
printf '%s %s\\n' "$*" "$PWD" >> "${root}/launched"
OPENCODE_STAND_IN_VERSION="${version}" exec "${process.execPath}" "${standIn}" "$@"
`;

type Step = {
  readonly kind: string;
  readonly item: string;
  readonly row: string | null;
};

type Seen = {
  readonly builder: string;
  readonly launched: readonly string[];
  readonly growing: readonly LiveLine[];
  readonly rows: readonly TranscriptRow[];
  readonly keptOut: boolean;
};

let says = 0;
const nextSay = (): SayId => SayId.spelled(`say-${(says += 1)}`);

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const stepsOf = (got: readonly LiveLine[]): readonly Step[] => {
  const steps: Step[] = [];
  let lastRow: string | null = null;
  for (const line of got) {
    const change = line.kind === "change" ? line.change : null;
    if (change?.kind === "row") lastRow = change.row.row.kind;
    if (change?.kind === "opened")
      steps.push({
        kind: `opened ${change.open.kind}`,
        item: change.open.item,
        row: null,
      });
    if (change?.kind === "grew")
      steps.push({
        kind: `grew ${change.grown.kind}`,
        item: change.item,
        row: null,
      });
    if (change?.kind === "closed")
      steps.push({ kind: "closed", item: change.item, row: lastRow });
  }
  return steps;
};

const lifeOf = (steps: readonly Step[], opened: string): readonly string[] => {
  const item =
    steps.find((step) => step.kind === `opened ${opened}`)?.item ?? null;
  return steps
    .filter((step) => step.item === item)
    .map((step) =>
      step.kind === "closed" ? `closed as ${step.row}` : step.kind,
    )
    .filter((kind, at, all) => at === 0 || all[at - 1] !== kind);
};

const outputsOf = (got: readonly LiveLine[]): readonly string[] => {
  const changes = got.flatMap((line) =>
    line.kind === "change" ? [line.change] : [],
  );
  const tool =
    changes.flatMap((change) =>
      change.kind === "opened" && change.open.kind === "tool"
        ? [change.open.item]
        : [],
    )[0] ?? null;
  return changes.flatMap((change) =>
    change.kind === "grew" &&
    change.item === tool &&
    (change.grown.kind === "output" || change.grown.kind === "replaced")
      ? [`${change.grown.kind} ${change.grown.text}`]
      : [],
  );
};

const ran = async (root: string, version: "1" | "2"): Promise<Seen> => {
  const under = `${root}/u`;
  const code = `${root}/code`;
  const socket = installUnder(under).socket;
  await cp(CODE, code, { recursive: true });
  await rm(`${code}/toolkits/safety-review.ts`);
  await rm(`${code}/roles/safety-reviewer.ts`);
  await writeFile(`${code}/toolkits/gatekeeper.ts`, GATEKEEPER);
  await writeFile(
    `${root}/opencode`,
    launcher(OPENCODE_STAND_IN, root, version),
  );
  await chmod(`${root}/opencode`, 0o755);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      code,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  const app = { credential: "" };
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    idleTimeout: 0,
    fetch: async (request) => {
      const path = new URL(request.url).pathname;
      const body = request.method === "POST" ? await request.text() : null;
      return fetch(`${ORIGIN}${path}`, {
        unix: socket,
        method: request.method,
        headers: {
          authorization: `Bearer ${app.credential}`,
          "content-type": "application/json",
        },
        body,
        signal: request.signal,
      });
    },
  });
  const following = new AbortController();
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    app.credential = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app.credential, {
      programs: [
        {
          name: "opencode",
          kind: "opencode",
          machine: "local",
          executable: `${root}/opencode`,
        },
      ],
      ladders: [{ name: "builders", programs: ["opencode"], serves: ["rest"] }],
    });
    const send = sender(socket);
    const waits = await waiting(
      socket,
      app.credential,
      AbortSignal.timeout(50_000),
    );
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app.credential, input)).body;
    const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find(
      (one) => one.parent === null,
    )!;
    const answer = (await rpc("tendies.start", {
      name: null,
      role: "builder",
      parent: home.id,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    })) as Answer;
    const builder = startedBy(answer);
    if (builder === null)
      throw new Error(
        `tendies.start did not start a builder: ${JSON.stringify(answer)}`,
      );
    const rows = async (tendy: TendyId): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", { tendy, at: null })) as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const agentRows = async (tendy: TendyId): Promise<number> =>
      (await rows(tendy)).filter((row) => row.kind === "agent").length;
    const turn = async (tendy: TendyId, words: string): Promise<void> => {
      const before = await agentRows(tendy);
      await rpc("tendies.say", {
        tendy,
        words,
        id: nextSay(),
        goes: "now",
        files: [],
        pointed: [],
      });
      await waits.until(
        `the answer to ${words}`,
        () => agentRows(tendy),
        (agents) => agents !== before,
      );
    };
    const client = realClient(`http://127.0.0.1:${proxy.port}`);
    const followed = async (
      tendy: TendyId,
      words: string,
    ): Promise<readonly LiveLine[]> => {
      const heard = hearing<LiveLine>(AbortSignal.timeout(50_000));
      const ended = client.live(
        { tendy, since: null },
        following.signal,
        heard.hear,
      );
      await heard.until(`${tendy}'s first line`, (got) => got.length > 0);
      const said = await client.call("tendies.say", {
        tendy,
        words,
        id: nextSay(),
        goes: "now",
        files: [],
        pointed: [],
      });
      if ("error" in (said as object))
        throw new Error(`tendies.say was refused: ${JSON.stringify(said)}`);
      const got = await heard.until(`${tendy}'s answer on its line`, (lines) =>
        lines.some(
          (line) =>
            line.kind === "change" &&
            line.change.kind === "row" &&
            line.change.row.row.kind === "agent",
        ),
      );
      void ended.catch(() => {});
      return got;
    };
    const growing = await followed(builder, GROWING);
    await turn(builder, "run `touch kept-out`");
    await turn(builder, "put jam on the shelf");
    const launched = [
      ...new Set(
        (await readFile(`${root}/launched`, "utf8")).trim().split("\n"),
      ),
    ]
      .filter((line) => !line.endsWith(" /"))
      .sort();
    return {
      builder,
      launched,
      growing,
      rows: await rows(builder),
      keptOut: await exists(`${under}/work/${builder}/kept-out`),
    };
  } finally {
    following.abort();
    await proxy.stop(true);
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

const runs: Record<"1" | "2", { root: string; seen: Seen | null }> = {
  "1": { root: "", seen: null },
  "2": { root: "", seen: null },
};

beforeAll(async () => {
  await Promise.all(
    (["1", "2"] as const).map(async (version) => {
      const root = await mkdtemp(`${tmpdir()}/tend-opencode-v${version}-`);
      runs[version].root = root;
      runs[version].seen = await ran(root, version);
    }),
  );
}, 60_000);

afterAll(async () => {
  await Promise.all(
    (["1", "2"] as const).map((version) =>
      runs[version].root === ""
        ? Promise.resolve()
        : rm(runs[version].root, { recursive: true, force: true }),
    ),
  );
});

for (const version of ["1", "2"] as const) {
  describe(`the tracer: a Tendy on OpenCode ${version}.x stand-in, gated by its own permission asks`, () => {
    const seen = (): Seen => runs[version].seen!;

    test("the Tendy is launched as `opencode acp` in its own work folder", () => {
      const { builder, launched } = seen();
      expect(
        launched.map((line) => [line.split(" ")[0], line.includes(builder)]),
      ).toEqual([["acp", true]]);
    });

    test("the thinking and the reply grow on the Tendy's line before their rows close, and a command the gate let in shows its arguments and its output as it grows, then whole, before its row", () => {
      const steps = stepsOf(seen().growing);
      expect(lifeOf(steps, "thinking")).toEqual([
        "opened thinking",
        "grew words",
        "closed as thinking",
      ]);
      expect(lifeOf(steps, "message")).toEqual([
        "opened message",
        "grew words",
        "closed as agent",
      ]);
      expect(lifeOf(steps, "tool")).toEqual([
        "opened tool",
        "grew input",
        "grew called",
        "grew input",
        "grew replaced",
        "closed as tool",
      ]);
      expect(outputsOf(seen().growing)).toEqual([
        "replaced one",
        "replaced onetwo",
        "replaced onetwo",
      ]);
    });

    test("a command the gate refuses is rejected, never runs, and closes blocked", () => {
      expect(seen().keptOut).toBe(false);
      const refused = seen().rows.findIndex(
        (row) => row.kind === "person" && row.words === "run `touch kept-out`",
      );
      const [thought, tool, said] = seen().rows.slice(refused + 1, refused + 4);
      expect(thought?.kind).toBe("thinking");
      expect(
        tool?.kind === "tool" ? [tool.called, tool.outcome] : tool,
      ).toEqual([
        {
          kind: "program",
          does: "shell",
          title: "touch kept-out",
          gist: "touch kept-out",
          served: null,
        },
        { kind: "blocked", why: "Tend's gate declined OpenCode's ask for it" },
      ]);
      expect(said).toEqual({
        kind: "agent",
        words: "I could not run `touch kept-out`: Tend's gate declined it.",
        ended: { kind: "whole" },
      });
    });

    test("Tend's own tool is reached through the helper during the turn and closes done", () => {
      const put = seen().rows.findIndex(
        (row) => row.kind === "person" && row.words === "put jam on the shelf",
      );
      const after = seen().rows.slice(put + 1);
      const tool = after.find((row) => row.kind === "tool");
      expect(tool?.kind === "tool" ? [tool.tool, tool.outcome] : tool).toEqual([
        "shelf.put",
        { kind: "done" },
      ]);
      expect(after.at(-1)).toEqual({
        kind: "agent",
        words: "I put jam on the shelf.",
        ended: { kind: "whole" },
      });
    });
  });
}
