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

import { lines } from "../../packages/programs/src/lines";
import {
  RoleId,
  startedBy,
  type Answer,
  type TendyLine,
} from "../../packages/protocol/src/index";
import {
  CODE,
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
  waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

type Seen = {
  readonly before: Sent;
  readonly after: Sent;
  readonly refusedUntilReload: boolean;
  readonly started: string;
  readonly listed: readonly (readonly string[])[];
};

const reloaded = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const code = `${root}/code`;
  const socket = installUnder(under).socket;
  const program = `${root}/program`;
  await cp(CODE, code, { recursive: true });
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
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
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(program, ["local"]));
    const { until } = await waiting(socket, app, AbortSignal.timeout(25_000));
    const roster = async (): Promise<readonly TendyLine[]> =>
      (await send("POST", "/v1/rpc/tendies.list", app, {}))
        .body as readonly TendyLine[];
    const home = (await roster()).find((tendy) => tendy.parent === null)!;
    const answer = (
      await send("POST", "/v1/rpc/tendies.start", app, {
        role: RoleId.spelled("builder"),
        parent: home.id,
        name: null,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
        reach: "all",
      })
    ).body as Answer;
    const started = startedBy(answer);
    if (started === null)
      throw new Error(
        `tendies.start did not start a Builder: ${JSON.stringify(answer)}`,
      );
    const tokenFile = `${under}/work/${started}/token`;
    await until(
      tokenFile,
      () =>
        stat(tokenFile).then(
          () => true,
          () => false,
        ),
      (there) => there,
    );
    const token = await readFile(tokenFile, "utf8");
    const count = () =>
      send("POST", "/v1/rpc/tools.call", token, {
        call: "shelf.count",
        input: {},
      });

    const before = await count();
    const role = `${code}/roles/builder.ts`;
    await writeFile(
      role,
      (await readFile(role, "utf8")).replace(
        '"shelf.put"',
        '"shelf.put", "shelf.count"',
      ),
    );
    const seen: Sent[] = [];
    const after = await until(
      "shelf.count once the role is reloaded",
      count,
      (sent) => {
        if ((sent.body as Answer).kind === "done") return true;
        seen.push(sent);
        return false;
      },
    );
    const listed = (await roster()).map((tendy): readonly string[] => [
      tendy.id,
      tendy.role,
    ]);

    daemon.kill("SIGTERM");
    await daemon.exited;
    return {
      before,
      after,
      refusedUntilReload: seen.every(
        (one) => (one.body as Answer).kind === "refused",
      ),
      started,
      listed,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: a role edited on disk while the daemon runs", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-reload-`);
    seen = await reloaded(root);
  }, 30_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the Builder's credential is refused shelf.count, then answered once the role picks it, with no restart", () => {
    expect(seen.before).toMatchObject({
      status: 200,
      body: { kind: "refused", refusal: { kind: { kind: "denied" } } },
    });
    expect([seen.refusedUntilReload, seen.after]).toEqual([
      true,
      { status: 200, body: { kind: "done", done: { count: 0 } } },
    ]);
  });

  test("the Builder is the same Tendy, still wearing builder", () => {
    expect(seen.listed.filter(([id]) => id === seen.started)).toEqual([
      [seen.started, "builder"],
    ]);
  });
});
