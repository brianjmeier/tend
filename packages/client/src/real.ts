import type { ProcedureName } from "../../protocol/src/index";
import {
  answerOf,
  parsedJson,
  readingData,
  readingLive,
  readingTerminal,
  refusal,
  refusedWords,
  type Client,
  type Read,
} from "./index";

export const UNREACHABLE = "nothing answers at the daemon's address";

export const CUT_OFF =
  "the answer was cut off, so whether it was done is not known";

const follow = async (
  what: string,
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  read: (text: string) => Read,
): Promise<void> => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let held = "";
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        if (signal.aborted) return;
        throw new Error(`the daemon ended ${what}`);
      }
      const text = held + decoder.decode(chunk.value, { stream: true });
      let start = 0;
      let end = text.indexOf("\n", start);
      while (end >= 0) {
        const segment = text.slice(start, end);
        if (segment.trim().length > 0) {
          const line = read(segment);
          if (line.kind === "broken") throw line.error;
        }
        start = end + 1;
        end = text.indexOf("\n", start);
      }
      held = start === 0 ? text : text.slice(start);
    }
  } finally {
    reader.releaseLock();
  }
};

const sent = (url: string, init: RequestInit): Promise<Response | null> =>
  fetch(url, init).then(
    (response) => response,
    () => null,
  );

const streamed = async (
  what: string,
  sending: Promise<Response | null>,
  signal: AbortSignal,
  read: (text: string) => Read,
): Promise<void> => {
  const response = await sending;
  if (signal.aborted) return;
  if (response === null) throw new Error(UNREACHABLE);
  if (response.status !== 200 || response.body === null)
    throw new Error(refusedWords(what, response.status, await response.text()));
  try {
    await follow(what, response.body, signal, read);
  } catch (error) {
    if (signal.aborted) return;
    throw error;
  }
};

export const realClient = (origin: string): Client => ({
  call: async <N extends ProcedureName>(name: N, input: unknown) => {
    const response = await sent(`${origin}/v1/rpc/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    if (response === null) return refusal("unreachable", UNREACHABLE);
    const text = await response.text().catch(() => null);
    if (text === null) return refusal("unreachable", CUT_OFF);
    const parsed = parsedJson(text);
    if (parsed.kind === "broken")
      return refusal("undecodable", `${name}: ${parsed.why}`);
    return answerOf(name, response.status, parsed.value);
  },
  data: (signal, seen) =>
    streamed(
      "the data stream",
      sent(`${origin}/v1/data/stream`, { signal }),
      signal,
      readingData(seen),
    ),
  live: (ask, signal, seen) =>
    streamed(
      "the line of changes",
      sent(`${origin}/v1/live`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(ask),
        signal,
      }),
      signal,
      readingLive(seen),
    ),
  terminal: (ask, signal, seen) =>
    streamed(
      "the terminal stream",
      sent(`${origin}/v1/terminals/stream`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(ask),
        signal,
      }),
      signal,
      readingTerminal(seen),
    ),
});
