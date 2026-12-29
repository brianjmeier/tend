import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { realClient } from "../../packages/client/src/real";
import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type LiveLine,
  type TendyId,
  type TendyLine,
  SayId,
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
  STAND_IN,
} from "./daemon";

let says = 0;

const nextSay = (): SayId => SayId.spelled(`say-${(says += 1)}`);

const PI_STAND_IN = resolve(
  import.meta.dir,
  "../../packages/programs/src/pi/stand-in.ts",
);

const launcher = (standIn: string): string => `#!/bin/sh
exec "${process.execPath}" "${standIn}" "$@"
`;

type Step = {
  readonly kind: string;
  readonly item: string;
  readonly row: string | null;
};

type Seen = {
  readonly builder: readonly LiveLine[];
  readonly reviewer: readonly LiveLine[];
};

let root = "";
let seen: Seen | null = null;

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

const toolOf = (
  got: readonly LiveLine[],
): {
  readonly tool: string | null;
  readonly input: unknown;
  readonly output: string | null;
} => {
  const changes = got.flatMap((line) =>
    line.kind === "change" ? [line.change] : [],
  );
  const opened =
    changes.flatMap((change) =>
      change.kind === "opened" && change.open.kind === "tool"
        ? [change.open]
        : [],
    )[0] ?? null;
  const grown = changes.flatMap((change) =>
    change.kind === "grew" && opened !== null && change.item === opened.item
      ? [change.grown]
      : [],
  );
  const input =
    grown.flatMap((one) => (one.kind === "input" ? [one.input] : []))[0] ??
    null;
  const output =
    grown.flatMap((one) =>
      one.kind === "replaced" || one.kind === "output" ? [one.text] : [],
    )[0] ?? null;
  return { tool: opened?.tool ?? null, input, output };
};

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  for (const [kind, standIn] of [
    ["claude-code", STAND_IN],
    ["pi", PI_STAND_IN],
  ] as const) {
    await writeFile(`${root}/${kind}`, launcher(standIn));
    await chmod(`${root}/${kind}`, 0o755);
  }
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      CODE,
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
          name: "claude-code",
          kind: "claude-code",
          machine: "local",
          executable: `${root}/claude-code`,
        },
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi` },
      ],
      ladders: [
        { name: "builders", programs: ["claude-code"], serves: ["builder"] },
        { name: "reviewers", programs: ["pi"], serves: ["reviewer"] },
      ],
    });
    const send = sender(socket);
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app.credential, input)).body;
    const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find(
      (one) => one.parent === null,
    )!;
    await rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    const start = async (role: string): Promise<TendyId> => {
      const answer = (await rpc("tendies.start", {
        name: null,
        role,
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
      const id = startedBy(answer);
      if (id === null)
        throw new Error(
          `tendies.start did not start a ${role}: ${JSON.stringify(answer)}`,
        );
      return id;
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
    const builder = await start("builder");
    const reviewer = await start("reviewer");
    const [builderLines, reviewerLines] = await Promise.all([
      followed(builder, "put jam on the shelf"),
      followed(reviewer, "run `printf 'one\\ntwo\\n'`"),
    ]);
    return { builder: builderLines, reviewer: reviewerLines };
  } finally {
    following.abort();
    await proxy.stop(true);
    daemon.kill("SIGTERM");
    await daemon.exited;
  }
};

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-live-`);
  seen = await ran();
}, 60_000);

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the tracer: a Tendy's line of changes, followed by the page's client from a real daemon", () => {
  test("the first line says where things stand, and every change after it is numbered one by one", () => {
    for (const got of [seen!.builder, seen!.reviewer]) {
      expect(got[0]?.kind).toBe("stand");
      expect(
        got
          .slice(1)
          .every(
            (line, at) => line.kind === "change" && line.n === got[at]!.n + 1,
          ),
      ).toBe(true);
    }
  });

  test("on Claude Code's stand-in the thinking and the reply grow word by word before their rows close, and the shelf.put opens with its arguments before its row", () => {
    const steps = stepsOf(seen!.builder);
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
      "grew replaced",
      "closed as tool",
    ]);
    expect(toolOf(seen!.builder)).toEqual({
      tool: "shelf.put",
      input: { item: "jam" },
      output: JSON.stringify({ kind: "done", done: { items: ["jam"] } }),
    });
  });

  test("on Pi's stand-in the thinking and the reply grow before their rows close, and the running command shows its output so far before its row", () => {
    const steps = stepsOf(seen!.reviewer);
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
      "grew replaced",
      "closed as tool",
    ]);
    expect(toolOf(seen!.reviewer)).toEqual({
      tool: "bash",
      input: { command: "printf 'one\\ntwo\\n'" },
      output: "one",
    });
  });
});
