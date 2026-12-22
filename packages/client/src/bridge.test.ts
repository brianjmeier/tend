import { describe, expect, test } from "bun:test";

import { lineBetween, TendyId, textsOf } from "../../protocol/src/index";
import { fixture } from "../../view/src/fake";
import {
  bridgeClient,
  endedWords,
  type Bridge,
  type Ended,
  type Route,
} from "./bridge";
import { clientContract } from "./contract";
import { wireLines, type Frame, type Scene } from "./fake";
import { isRefused, OlderPage, WAITS_STATUS } from "./index";

const bodyOf = (
  frame: Frame,
): { readonly status: number; readonly body: string } => {
  if (frame.kind === "error")
    return {
      status: frame.status,
      body: JSON.stringify({ error: frame.error }),
    };
  if (frame.kind === "waits")
    return {
      status: WAITS_STATUS,
      body: JSON.stringify({ waits: { id: frame.id, machine: frame.machine } }),
    };
  return { status: 200, body: JSON.stringify(frame.body) };
};

const held = (signal: AbortSignal): Promise<Ended> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve({ kind: "stopped" });
    signal.addEventListener("abort", () => resolve({ kind: "stopped" }), {
      once: true,
    });
  });

type Scripted = Bridge & { readonly routes: Route[] };

const scripted = (scene: Scene): Scripted => {
  const routes: Route[] = [];
  return {
    routes,
    call: async (name, body) => {
      if (!scene.reachable) return { kind: "unreachable" };
      const script = (
        scene.script as Record<string, ((input: unknown) => Frame) | undefined>
      )[name];
      if (script === undefined)
        return {
          kind: "answered",
          ...bodyOf({
            kind: "error",
            status: 404,
            error: { kind: "unknown", why: `no procedure ${name}` },
          }),
        };
      return { kind: "answered", ...bodyOf(script(JSON.parse(body))) };
    },
    stream: async (route, signal, seen) => {
      routes.push(route);
      if (!scene.reachable) return { kind: "unreachable" };
      const lines =
        route.kind === "data"
          ? wireLines(scene.stream)
          : scene.live.map((line) => JSON.stringify(line));
      lines.forEach(seen);
      return held(signal);
    },
  };
};

clientContract("the client over the shell's bridge", async (scene) => ({
  client: bridgeClient(scripted(scene)),
  close: async () => {},
}));

const ending = (ended: Ended, lines: readonly string[]): Bridge => ({
  call: async () => ({
    kind: "refused",
    why: '"a/b" is not the name of a procedure',
  }),
  stream: async (_route, _signal, seen) => {
    lines.forEach(seen);
    return ended;
  },
});

describe("the client over the shell's bridge", () => {
  test("a stream the shell says ended fails in the words the page already knows", async () => {
    const said = (ended: Ended): Promise<void> =>
      bridgeClient(ending(ended, [])).data(
        new AbortController().signal,
        () => {},
      );
    await expect(said({ kind: "closed" })).rejects.toThrow(
      "the daemon ended the data stream",
    );
    await expect(said({ kind: "unreachable" })).rejects.toThrow(
      "nothing answers at the daemon's address",
    );
    await expect(
      said({ kind: "unstarted", why: "no user session" }),
    ).rejects.toThrow("no user session");
    await expect(said({ kind: "too-long", bound: 64 })).rejects.toThrow(
      "a line of the data stream was longer than 64 bytes, so the window stopped reading it",
    );
    await expect(
      said({
        kind: "refused",
        status: 401,
        body: JSON.stringify({
          error: { kind: "unauthorized", why: "no credential" },
        }),
      }),
    ).rejects.toThrow("the data stream was refused: no credential");
    await expect(
      said({ kind: "refused", status: 500, body: "boom" }),
    ).rejects.toThrow("the data stream answered 500");
  });

  test("a line that does not decode ends the stream with why, the shell is told to stop, and nothing of it is handed on", async () => {
    let stopped = false;
    const bridge: Bridge = {
      call: async () => ({ kind: "unreachable" }),
      stream: async (_route, signal, seen) => {
        seen(wireLines([fixture()])[0]!);
        seen(JSON.stringify({ sequence: 1, data: { roles: "none" } }));
        seen(wireLines([fixture()])[0]!);
        stopped = signal.aborted;
        return { kind: "stopped" };
      },
    };
    const seen: unknown[] = [];
    await expect(
      bridgeClient(bridge).data(new AbortController().signal, (data) =>
        seen.push(data),
      ),
    ).rejects.toThrow("does not decode");
    expect([seen.length, stopped]).toEqual([1, true]);
  });

  test("a line naming a part the page does not know ends the stream as a page older than its daemon, and any other refusal does not", async () => {
    const ended = (line: string): Promise<unknown> =>
      bridgeClient(ending({ kind: "closed" }, [line]))
        .data(new AbortController().signal, () => {})
        .catch((error: unknown) => error);
    const { descriptions: _left, ...without } = fixture();
    const older = await ended(
      lineBetween(null, textsOf({ ...fixture(), almanacs: [] }), 0),
    );
    const broken = await ended(lineBetween(null, textsOf(without), 0));
    expect([
      older instanceof OlderPage,
      (older as Error).message,
      broken instanceof OlderPage,
      broken instanceof Error,
    ]).toEqual([
      true,
      "a line of the data stream does not apply: the whole line names a part, almanacs, that the document does not have",
      false,
      true,
    ]);
  });

  test("a line of changes asks the shell for the Tendy and where it left off", async () => {
    const bridge = scripted({
      reachable: true,
      script: {},
      stream: [],
      live: [],
    });
    const stop = new AbortController();
    const following = bridgeClient(bridge).live(
      { tendy: TendyId.spelled("t-moss"), since: { epoch: "e-0", n: 9 } },
      stop.signal,
      () => {},
    );
    stop.abort();
    await following;
    expect(bridge.routes).toEqual([
      {
        kind: "live",
        ask: JSON.stringify({ tendy: "t-moss", since: { epoch: "e-0", n: 9 } }),
      },
    ]);
  });

  test("a name the shell refused comes back as a refusal with the shell's words", async () => {
    const answer = await bridgeClient(ending({ kind: "closed" }, [])).call(
      "tendies.list",
      {},
    );
    expect(isRefused(answer)).toBe(true);
    expect(answer).toMatchObject({
      kind: "invalid",
      why: '"a/b" is not the name of a procedure',
    });
  });

  test("a stopped stream is said as the window's own stop", () => {
    expect(endedWords("the data stream", { kind: "stopped" })).toBe(
      "the window stopped reading the data stream",
    );
  });
});
