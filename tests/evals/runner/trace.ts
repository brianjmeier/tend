import {
  isRecord,
  type Json,
  type Answer,
} from "../../../packages/protocol/src/index";
import { requireEvidence, same } from "./files";

export type Attempt = {
  id: string;
  attempt: number;
  actor: string;
  role: string;
  turn: number;
  operation: string;
  input: Json;
  recipient: string | null;
  at: number;
};
export type Reply = {
  id: string;
  attempt: number;
  outcome: Answer | { kind: "transport-error" };
  at: number;
};
export type Trace = (Attempt | Reply)[];
export type Call = Attempt & { reply: Reply | undefined };
/** Each call with its answer, in the order they were made. */
export const callsIn = (trace: Trace): readonly Call[] =>
  trace.flatMap((event) =>
    "operation" in event
      ? [
          {
            ...event,
            reply: trace.find(
              (one): one is Reply =>
                "outcome" in one &&
                one.id === event.id &&
                one.attempt === event.attempt,
            ),
          },
        ]
      : [],
  );
export function start(
  trace: Trace,
  actor: string,
  role: string,
  turn: number,
  operation: string,
  input: Json,
  id = String(trace.length + 1),
) {
  const attempt =
    1 + trace.filter((e) => e.id === id && "operation" in e).length;
  const recipient =
    operation !== "values.set" &&
    isRecord(input) &&
    typeof input.to === "string"
      ? input.to
      : operation === "messages.show" || operation === "messages.ask"
        ? "person"
        : null;
  trace.push({
    id,
    attempt,
    actor,
    role,
    turn,
    operation,
    input,
    recipient,
    at: Date.now(),
  });
  return (outcome: Reply["outcome"]) =>
    trace.push({ id, attempt, outcome, at: Date.now() });
}
export function validateTrace(trace: Trace, turns: number) {
  const seen = new Map<string, Attempt>();
  const pending = new Set<string>();
  let turn = 0;
  for (const event of trace) {
    const prev = seen.get(event.id);
    if ("operation" in event) {
      requireEvidence(
        !pending.has(event.id) &&
          (!prev ||
            (prev.actor === event.actor &&
              prev.operation === event.operation &&
              prev.role === event.role &&
              same(prev.input, event.input))) &&
          event.attempt === (prev?.attempt ?? 0) + 1 &&
          event.turn >= turn &&
          event.turn <= turns &&
          event.turn > 0 &&
          event.actor &&
          event.role &&
          event.operation,
        "invalid attempt " + event.id,
      );
      turn = event.turn;
      seen.set(event.id, event);
      pending.add(event.id);
    } else
      requireEvidence(
        pending.delete(event.id) &&
          prev?.attempt === event.attempt &&
          ["queued", "refused", "done"].includes(event.outcome.kind),
        "missing or invalid response " + event.id,
      );
  }
  requireEvidence(!pending.size, "unterminated request");
}
