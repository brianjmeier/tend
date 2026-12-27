import {
  lineBetween,
  textsOf,
  type InputOf,
  type LiveAsk,
  type LiveLine,
  type ProcedureName,
  type Texts,
} from "../../protocol/src/index";
import type { Data } from "../../view/src/index";
import {
  answerOf,
  dataReader,
  isRefused,
  isWaits,
  refusal,
  WAITS_STATUS,
  type Client,
  type WireError,
} from "./index";
import { UNREACHABLE } from "./real";

export type Frame =
  | { readonly kind: "answer"; readonly body: unknown }
  | {
      readonly kind: "error";
      readonly status: number;
      readonly error: WireError;
    }
  | { readonly kind: "waits"; readonly id: string; readonly machine: string };

export type Script = {
  readonly [N in ProcedureName]?: (input: InputOf<N>) => Frame;
};

export type Scene = {
  readonly reachable: boolean;
  readonly script: Script;
  readonly stream: readonly Data[];
  readonly live: readonly LiveLine[];
};

export type Called = { readonly name: ProcedureName; readonly input: unknown };

export type FakeClient = Client & {
  readonly calls: readonly Called[];
  readonly dials: () => number;
  readonly reaches: (reachable: boolean) => void;
  readonly show: (data: Data) => void;
  readonly breaks: (why: string) => void;
  readonly ends: () => void;
  readonly holds: () => () => void;
  readonly follows: readonly LiveAsk[];
  readonly tell: (line: LiveLine) => void;
  readonly cuts: (why: string) => void;
};

export const answered = (body: unknown): Frame => ({ kind: "answer", body });

export const failed = (status: number, kind: string, why: string): Frame => ({
  kind: "error",
  status,
  error: { kind, why },
});

export const waiting = (id: string, machine: string): Frame => ({
  kind: "waits",
  id,
  machine,
});

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

type Watcher<T> = {
  readonly seen: (value: T) => void;
  readonly broke: (why: string) => void;
  readonly ended: () => void;
};

const watched = <T>(
  watchers: Set<Watcher<T>>,
  signal: AbortSignal,
  seen: (value: T) => void,
  already: readonly T[],
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const watcher: Watcher<T> = {
      seen,
      broke: (why) => {
        watchers.delete(watcher);
        reject(new Error(why));
      },
      ended: () => {
        watchers.delete(watcher);
        resolve();
      },
    };
    watchers.add(watcher);
    signal.addEventListener("abort", () => {
      watchers.delete(watcher);
      resolve();
    });
    already.forEach((value) => seen(value));
  });

export const wireLines = (stream: readonly Data[]): readonly string[] =>
  stream.map((data, sequence) =>
    lineBetween(
      sequence === 0 ? null : textsOf(stream[sequence - 1]!),
      textsOf(data),
      sequence,
    ),
  );

const overTheWire = (seen: (data: Data) => void): ((data: Data) => void) => {
  const read = dataReader();
  let sent: Texts | null = null;
  let sequence = 0;
  return (data) => {
    const now = textsOf(data);
    const line = read(lineBetween(sent, now, sequence));
    sent = now;
    sequence += 1;
    if (line.kind === "broken") throw line.error;
    seen(line.data);
  };
};

export const fakeClient = (scene: Scene): FakeClient => {
  const calls: Called[] = [];
  const watchers = new Set<Watcher<Data>>();
  const followers = new Set<Watcher<LiveLine>>();
  const lines: Data[] = [...scene.stream];
  const told: LiveLine[] = [...scene.live];
  const follows: LiveAsk[] = [];
  let reachable = scene.reachable;
  let dials = 0;
  let held: Promise<void> = Promise.resolve();
  const call: Client["call"] = async (name, input) => {
    calls.push({ name, input });
    await held;
    if (!reachable) return refusal("unreachable", UNREACHABLE);
    const scripted = scene.script[name] as
      ((input: unknown) => Frame) | undefined;
    if (scripted === undefined)
      return answerOf(name, 404, {
        error: { kind: "unknown", why: `no procedure ${name}` },
      });
    const frame = scripted(wire(input));
    if (frame.kind === "error")
      return answerOf(name, frame.status, { error: frame.error });
    if (frame.kind === "waits")
      return answerOf(name, WAITS_STATUS, {
        waits: { id: frame.id, machine: frame.machine },
      });
    return answerOf(name, 200, wire(frame.body));
  };
  return {
    calls,
    dials: () => dials,
    reaches: (now) => {
      reachable = now;
    },
    asksAtOnce: Infinity,
    call,
    data: (signal, seen) => {
      dials += 1;
      if (!reachable) return Promise.reject(new Error(UNREACHABLE));
      return watched(watchers, signal, overTheWire(seen), lines);
    },
    follows,
    live: (ask, signal, seen) => {
      follows.push(wire(ask) as LiveAsk);
      if (!reachable) return Promise.reject(new Error(UNREACHABLE));
      return watched(followers, signal, seen, told.splice(0));
    },
    terminal: async (ask, signal, seen) => {
      while (!signal.aborted) {
        const read = await call("terminals.read", ask);
        if (signal.aborted) return;
        if (isRefused(read)) throw new Error(read.why);
        if (isWaits(read)) throw new Error(`waiting on ${read.machine}`);
        seen(read);
        if (read.kind !== "output") return;
        if (read.chunks.length === 0)
          await new Promise((resolve) => setTimeout(resolve, 10));
      }
    },
    tell: (line) => {
      if (followers.size === 0) told.push(line);
      for (const follower of [...followers]) follower.seen(line);
    },
    cuts: (why) => [...followers].forEach((follower) => follower.broke(why)),
    show: (data) => {
      lines.push(data);
      watchers.forEach((watcher) => watcher.seen(data));
    },
    breaks: (why) => [...watchers].forEach((watcher) => watcher.broke(why)),
    ends: () => [...watchers].forEach((watcher) => watcher.ended()),
    holds: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      held = promise;
      return () => {
        held = Promise.resolve();
        resolve();
      };
    },
  };
};
