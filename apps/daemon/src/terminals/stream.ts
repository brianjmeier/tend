import {
  terminalRead,
  type Hand,
  type TerminalLease,
  type TerminalRead,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type {
  Clock,
  Ids,
  MachineId,
} from "../../../../packages/world/src/index";
import type { Link } from "../link/index";
import { forwarded, readOf } from "../machines/forwarded";
import type { Host } from "../machines/route";
import type { TerminalFollow } from "../serve/index";
import type { Terminals } from "./index";

const TERMINAL_OWNER = "person";

const PERSON: Hand = { kind: "person" };

const READ_DECODER = readOf(terminalRead);

export type TerminalFollowOptions = {
  readonly shells: Pick<Terminals, "stream">;
  readonly host: (tendy: TendyId) => Host;
  readonly link: (machine: MachineId) => Link | null;
  readonly ids: Ids;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
};

async function* relayed(
  reached: Link,
  machine: MachineId,
  ids: Ids,
  clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">,
  ask: TerminalLease,
  signal: AbortSignal,
): AsyncGenerator<TerminalRead> {
  while (!signal.aborted) {
    const sent = await forwarded(
      reached,
      machine,
      ids.mint(),
      "terminals.read",
      { tendy: ask.tendy, lease: ask.lease },
      PERSON,
      signal,
      READ_DECODER,
      { clock, limitMs: null },
    );
    if (signal.aborted) return;
    if (sent.kind === "refused") {
      yield { kind: "failed", why: sent.refusal.why };
      return;
    }
    if (sent.value.kind === "refused") {
      yield { kind: "failed", why: sent.value.why };
      return;
    }
    const { answer } = sent.value;
    if (answer.kind !== "output" || answer.chunks.length > 0) {
      yield answer;
      if (answer.kind !== "output") return;
    }
  }
}

export const terminalFollow =
  (options: TerminalFollowOptions) =>
  (ask: TerminalLease, signal: AbortSignal): TerminalFollow => {
    const at = options.host(ask.tendy);
    if (at.kind === "ended")
      return {
        kind: "refused",
        error: "gone",
        why: `${at.name} has ended on ${at.machine}`,
      };
    if (at.kind === "away") {
      const reached = options.link(at.machine);
      if (reached === null)
        return {
          kind: "refused",
          error: "machine",
          why: `Tend links no machine ${at.machine}, where ${ask.tendy} runs`,
        };
      return {
        kind: "follows",
        lines: relayed(
          reached,
          at.machine,
          options.ids,
          options.clock,
          ask,
          signal,
        ),
      };
    }
    const followed = options.shells.stream(TERMINAL_OWNER, ask.lease, signal);
    return followed.kind === "refused"
      ? { kind: "refused", error: "invalid", why: followed.why }
      : followed;
  };
