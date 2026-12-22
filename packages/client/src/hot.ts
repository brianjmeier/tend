import {
  decodeWith,
  struct,
  text,
  union,
  whole,
  type Decoder,
} from "../../protocol/src/index";
import type { Bridge, Bridged, Ended, Route } from "./bridge";

export const HOT = {
  call: "tend:call",
  called: "tend:called",
  stream: "tend:stream",
  line: "tend:line",
  ended: "tend:ended",
  stop: "tend:stream-stop",
  gone: "vite:ws:disconnect",
} as const;

export type HotLink = {
  readonly send: (event: string, data: unknown) => void;
  readonly on: (event: string, heard: (data: unknown) => void) => void;
};

export type CallFrame = {
  readonly id: number;
  readonly name: string;
  readonly body: string;
};

export type StreamFrame = { readonly id: number; readonly route: Route };

export type StopFrame = { readonly id: number };

type CalledFrame = { readonly id: number; readonly called: Bridged };

type LineFrame = { readonly id: number; readonly text: string };

type EndedFrame = { readonly id: number; readonly ended: Ended };

export const callFrame: Decoder<CallFrame> = struct<CallFrame>({
  id: whole,
  name: text,
  body: text,
});

export const streamFrame: Decoder<StreamFrame> = struct<StreamFrame>({
  id: whole,
  route: union<Route>({
    data: {},
    live: { ask: text },
    terminal: { ask: text },
  }),
});

export const stopFrame: Decoder<StopFrame> = struct<StopFrame>({ id: whole });

const calledFrame: Decoder<CalledFrame> = struct<CalledFrame>({
  id: whole,
  called: union<Bridged>({
    answered: { status: whole, body: text },
    unreachable: {},
    refused: { why: text },
  }),
});

const lineFrame: Decoder<LineFrame> = struct<LineFrame>({ id: whole, text });

const endedFrame: Decoder<EndedFrame> = struct<EndedFrame>({
  id: whole,
  ended: union<Ended>({
    closed: {},
    stopped: {},
    unreachable: {},
    unstarted: { why: text },
    refused: { status: whole, body: text },
    "too-long": { bound: whole },
  }),
});

type Following = {
  readonly seen: (line: string) => void;
  readonly ended: (ended: Ended) => void;
};

const heardAs =
  <T>(decoder: Decoder<T>, act: (frame: T) => void) =>
  (data: unknown): void => {
    const frame = decodeWith(decoder, data);
    if (frame.kind === "decoded") act(frame.value);
  };

export const hotBridge = (link: HotLink): Bridge => {
  let made = 0;
  const calls = new Map<number, (called: Bridged) => void>();
  const streams = new Map<number, Following>();

  link.on(
    HOT.called,
    heardAs(calledFrame, ({ id, called }) => {
      calls.get(id)?.(called);
      calls.delete(id);
    }),
  );
  link.on(
    HOT.line,
    heardAs(lineFrame, ({ id, text }) => streams.get(id)?.seen(text)),
  );
  link.on(
    HOT.ended,
    heardAs(endedFrame, ({ id, ended }) => {
      const following = streams.get(id);
      streams.delete(id);
      following?.ended(ended);
    }),
  );
  link.on(HOT.gone, () => {
    const waiting = [...calls.values()];
    const following = [...streams.values()];
    calls.clear();
    streams.clear();
    waiting.forEach((answer) => answer({ kind: "unreachable" }));
    following.forEach((one) => one.ended({ kind: "unreachable" }));
  });

  return {
    call: (name, body) =>
      new Promise<Bridged>((resolve) => {
        made += 1;
        calls.set(made, resolve);
        link.send(HOT.call, { id: made, name, body });
      }),
    stream: (route, signal, seen) =>
      new Promise<Ended>((resolve) => {
        made += 1;
        const id = made;
        const quit = (): void => {
          if (!streams.delete(id)) return;
          link.send(HOT.stop, { id });
          over({ kind: "stopped" });
        };
        const over = (ended: Ended): void => {
          signal.removeEventListener("abort", quit);
          resolve(ended);
        };
        streams.set(id, { seen, ended: over });
        signal.addEventListener("abort", quit, { once: true });
        link.send(HOT.stream, { id, route });
        if (signal.aborted) quit();
      }),
  };
};
