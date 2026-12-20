import { isRecord, type Tend } from "tend";
import { ask } from "./conversation";
import { isTimestamp, jsonOf, type Hit } from "./search";

export const CHECKS = 5;
export type ReadState = "read" | "unread" | "unknown";

const threadOf = (hit: Hit) =>
  hit.thread_ts === hit.ts ? null : hit.thread_ts;
const keyOf = (hit: Hit) => `${hit.channel_id}:${threadOf(hit) ?? "channel"}`;

const markerIn = (body: unknown, thread: string | null): string | null => {
  if (!isRecord(body)) return null;
  const data = isRecord(body["slack_data"]) ? body["slack_data"] : body;
  const marker =
    data[thread === null ? "conversation_read_state" : "thread_read_state"];
  return isRecord(marker) && isTimestamp(marker["last_read"])
    ? marker["last_read"]
    : null;
};

const lastRead = async (tend: Tend, hit: Hit) => {
  const thread = threadOf(hit);
  const args = {
    channel_id: hit.channel_id,
    response_format: "detailed",
    limit: 1,
  };
  const result =
    thread === null
      ? await ask(tend, "slack_read_channel", args)
      : await ask(tend, "slack_read_thread", {
          ...args,
          message_ts: thread,
          include_structured_content: true,
        });
  if (result.kind === "refused") return { kind: "unavailable" } as const;
  const marker =
    markerIn(result.structured, thread) ??
    markerIn(jsonOf(result.words), thread);
  return { kind: "checked", marker } as const;
};

export const checked = async (
  tend: Tend,
  newest: readonly Hit[],
  stop: number,
) => {
  const markers = new Map<string, string | null>();
  for (const hit of newest) {
    if (markers.size >= CHECKS || tend.world.clock.monotonic() >= stop) break;
    const key = keyOf(hit);
    if (!markers.has(key)) {
      const read = await lastRead(tend, hit);
      if (read.kind === "unavailable") break;
      markers.set(key, read.marker);
    }
  }
  return (hit: Hit): ReadState => {
    const marker = markers.get(keyOf(hit));
    if (!marker) return "unknown";
    return hit.ts > marker ? "unread" : "read";
  };
};
