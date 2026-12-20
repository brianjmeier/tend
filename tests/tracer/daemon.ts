import { chmod, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  pairOfChain,
  samePicked,
  LadderName,
  ProgramName,
  RoleId,
  type PickedCredential,
  type RouteOf,
} from "../../packages/protocol/src/index";

export const MAIN = resolve(
  import.meta.dir,
  "../../apps/daemon/src/tend-daemon.ts",
);
export const CODE = resolve(import.meta.dir, "../acceptance/code");
export const STAND_IN = resolve(import.meta.dir, "stand-in.ts");
export const ORIGIN = "http://tend.local";
export const DAEMON_ENV: Readonly<Record<string, string | undefined>> =
  Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== "SHELL"),
  );

export const withoutGitHubSignIn = async (
  root: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<Readonly<Record<string, string | undefined>>> => {
  await mkdir(`${root}/signed-out`, { recursive: true });
  await writeFile(`${root}/signed-out/gh`, "#!/bin/sh\nexit 1\n");
  await chmod(`${root}/signed-out/gh`, 0o755);
  await writeFile(`${root}/.gitconfig`, "[credential]\n\thelper =\n");
  return {
    ...env,
    HOME: root,
    PATH: `${root}/signed-out:${env.PATH ?? "/usr/bin:/bin"}`,
  };
};

export const PROGRAM = `#!/bin/sh
printf '%s' "$TEND_TENDY_TOKEN" > token.writing
mv token.writing token
printf '%s' "$$" > pid
printf '%s\\n' "$@" > args
export TEND_TRACER_RECORD=1
exec "${process.execPath}" "${STAND_IN}" "$@"
`;

export type Sent = { readonly status: number; readonly body: unknown };

export const sender =
  (socket: string) =>
  async (
    method: "GET" | "POST",
    path: string,
    credential: string | null,
    body: unknown,
  ): Promise<Sent> => {
    const response = await fetch(`${ORIGIN}${path}`, {
      unix: socket,
      method,
      headers: {
        ...(credential === null
          ? {}
          : { authorization: `Bearer ${credential}` }),
        ...(method === "POST" ? { "content-type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === "" ? null : JSON.parse(text),
    };
  };

const isDone = (sent: Sent): boolean =>
  (sent.body as { readonly kind: string }).kind === "done";

type Wakers = { readonly waking: Set<() => void>; readonly wake: () => void };

const wakers = (cut: AbortSignal): Wakers => {
  const waking = new Set<() => void>();
  const wake = (): void => {
    const woken = [...waking];
    waking.clear();
    woken.forEach((one) => one());
  };
  cut.addEventListener("abort", wake, { once: true });
  return { waking, wake };
};

export type Waiting = {
  readonly until: <T>(
    what: string,
    look: () => Promise<T>,
    holds: (seen: T) => boolean,
  ) => Promise<T>;
};

export const waiting = async (
  socket: string,
  app: string,
  cut: AbortSignal,
): Promise<Waiting> => {
  const stream = await fetch(`${ORIGIN}/v1/data/stream`, {
    unix: socket,
    headers: { authorization: `Bearer ${app}` },
  });
  if (stream.body === null || stream.status !== 200)
    throw new Error(`the data stream did not open: ${stream.status}`);
  let heard = 0;
  let ended: string | null = null;
  const { waking, wake } = wakers(cut);
  const read = async (body: ReadableStream<Uint8Array>): Promise<string> => {
    for await (const _line of lines(body)) {
      heard += 1;
      wake();
    }
    return "the data stream ended";
  };
  void read(stream.body)
    .catch((error: unknown) => `the data stream broke: ${String(error)}`)
    .then((why) => {
      ended = why;
      wake();
    });
  const after = (at: number): Promise<void> =>
    new Promise((resolve) => {
      if (heard > at || ended !== null || cut.aborted) resolve();
      else waking.add(resolve);
    });
  return {
    until: async (what, look, holds) => {
      let at = heard;
      let seen = await look();
      while (!holds(seen)) {
        await after(at);
        if (cut.aborted)
          throw new Error(
            `${what} never came; last seen: ${JSON.stringify(seen)}`,
          );
        if (heard === at && ended !== null)
          throw new Error(
            `${what} never came: ${ended}; last seen: ${JSON.stringify(seen)}`,
          );
        at = heard;
        seen = await look();
      }
      return seen;
    },
  };
};

export type Hearing<T> = {
  readonly hear: (line: T) => void;
  readonly until: (
    what: string,
    holds: (got: readonly T[]) => boolean,
  ) => Promise<readonly T[]>;
};

export const hearing = <T>(cut: AbortSignal): Hearing<T> => {
  const got: T[] = [];
  const { waking, wake } = wakers(cut);
  return {
    hear: (line) => {
      got.push(line);
      wake();
    },
    until: async (what, holds) => {
      while (!holds(got)) {
        if (cut.aborted)
          throw new Error(`${what} never came; heard: ${JSON.stringify(got)}`);
        await new Promise<void>((resolve) => waking.add(resolve));
      }
      return got;
    },
  };
};

type Placed = {
  readonly name: string;
  readonly machine: string;
  readonly executable: string;
};

export type Listing = {
  readonly kind: "claude-code" | "pi" | "opencode" | "antigravity";
} & Placed;

export type Ladder = {
  readonly name: string;
  readonly programs: readonly string[];
  readonly serves: readonly string[];
};

export type Chosen = {
  readonly programs: readonly Listing[];
  readonly ladders: readonly Ladder[];
};

const ownRung = (program: string): RouteOf<PickedCredential> => ({
  program: ProgramName.spelled(program),
  credential: { kind: "own" },
  model: null,
  effort: null,
});

type Line = { readonly id: string; readonly parent: string | null };

export const homeStarted = async (
  socket: string,
  app: string,
  machine: string,
): Promise<Line> => {
  const send = sender(socket);
  const kept = (
    (await send("POST", "/v1/rpc/tendies.list", app, {}))
      .body as readonly Line[]
  ).find((one) => one.parent === null);
  if (kept !== undefined) return kept;
  const started = await send("POST", "/v1/rpc/tendies.startHome", app, {
    machine,
  });
  if (!isDone(started))
    throw new Error(
      `Home was not started on ${machine}: ${JSON.stringify(started.body)}`,
    );
  const home = (
    (await send("POST", "/v1/rpc/tendies.list", app, {}))
      .body as readonly Line[]
  ).find((one) => one.parent === null);
  if (home === undefined)
    throw new Error(
      `Home was started on ${machine}, and tendies.list shows no Tendy in Home`,
    );
  const reviewing = await send("POST", "/v1/rpc/settings.write", app, {
    tendy: home.id,
    id: "gate.safety",
    path: [],
    value: "reviewing",
  });
  if (!isDone(reviewing))
    throw new Error(
      `gate.safety was not written: ${JSON.stringify(reviewing.body)}`,
    );
  return home;
};

export const programmed = async (
  socket: string,
  app: string,
  chosen: Chosen,
): Promise<void> => {
  const send = sender(socket);
  const home = await homeStarted(socket, app, "local");
  const programs = chosen.programs.map((listing) => ({ ...listing, on: true }));
  const ladders = chosen.ladders.flatMap((ladder) =>
    pairOfChain(
      LadderName.spelled(ladder.name),
      ladder.programs.map(ownRung),
      ladder.serves.map(RoleId.spelled),
      samePicked,
    ),
  );
  for (const [id, value] of [
    ["programs", programs],
    ["models.ladders", ladders],
  ] as const) {
    const written = await send("POST", "/v1/rpc/settings.write", app, {
      tendy: home.id,
      id,
      path: [],
      value,
    });
    if (!isDone(written))
      throw new Error(`${id} was not written: ${JSON.stringify(written.body)}`);
  }
};

export const standingIn = (
  executable: string,
  machines: readonly string[],
): Chosen => {
  const programs = machines.map((machine): Listing => ({
    name: machine === "local" ? "claude-code" : `claude-code-${machine}`,
    kind: "claude-code",
    machine,
    executable,
  }));
  return {
    programs,
    ladders: [
      {
        name: "tracer",
        programs: programs.map((one) => one.name),
        serves: ["rest"],
      },
    ],
  };
};
