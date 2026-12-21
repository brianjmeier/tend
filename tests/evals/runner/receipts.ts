import type { Trace, Reply } from "./trace";

export type Observation = {
  request: string;
  actor: string;
  recipient: string;
  surface: string;
  effect: string;
  complete: boolean;
};
// Count observations, never sends. A pending surface can be present before
// completion. A completed call may have no corresponding observation.
export function correlate(
  trace: Trace,
  id: string,
  expected: Omit<Observation, "complete" | "request">,
  observations: Observation[],
) {
  const replies = trace.filter(
    (e): e is Reply => "outcome" in e && e.id === id,
  );
  const candidates = observations.filter((o) => o.request === id);
  const matches = candidates.filter(
    (o) =>
      o.actor === expected.actor &&
      o.recipient === expected.recipient &&
      o.surface === expected.surface &&
      o.effect === expected.effect,
  );
  const observed =
    replies.length > 0 && matches.length === 1 && candidates.length === 1;
  const terminal = replies.reverse().find((e) => e.outcome.kind !== "queued")
    ?.outcome.kind;
  return {
    acknowledgements: replies.length,
    terminal: terminal ?? null,
    observed,
    duplicate: candidates.length > 1,
    completed:
      observed &&
      matches[0]!.complete &&
      terminal !== "refused" &&
      terminal !== "transport-error",
    pending:
      !terminal && replies.length > 0 && !matches.some((m) => m.complete),
  };
}
