import {
  decodeWith,
  liveAsk,
  liveLines,
  PERSON,
  type Json,
  type LiveAsk,
  type LiveLine,
  type Since,
  type TendyId,
  type TranscriptPage,
} from "../../../../packages/protocol/src/index";
import type { LiveFollow } from "../serve/index";
import type { Ids, MachineId } from "../../../../packages/world/src/index";
import { reachedAgain, type Link } from "../link/index";
import { followed, sinceAfter, type LiveNext } from "../turns/live";
import type { Procedure } from "./far";
import { cutOff, type Host } from "./route";

export const FAR_LIVE = "tendies.live";

export type CopiedStand = {
  readonly epoch: string;
  readonly page: TranscriptPage;
};

export type LiveOptions = {
  readonly local: (tendy: TendyId) => LiveNext | null;
  readonly host: (tendy: TendyId) => Host;
  readonly link: (machine: MachineId) => Link | null;
  readonly copied: (tendy: TendyId) => Promise<CopiedStand | null>;
  readonly ids: Ids;
};

export const farLive =
  (local: (tendy: TendyId) => LiveNext | null): Procedure =>
  async (_by, input, signal) => {
    const ask = decodeWith(liveAsk, input);
    if (ask.kind === "refused") return { kind: "failed", why: ask.why };
    const next = local(ask.value.tendy);
    if (next === null)
      return {
        kind: "failed",
        why: `no Tendy ${ask.value.tendy} is kept here`,
      };
    return { kind: "answered", value: await next(ask.value.since, signal) };
  };

const asked = (ask: LiveAsk): Json => ({
  tendy: ask.tendy,
  since: ask.since === null ? null : { epoch: ask.since.epoch, n: ask.since.n },
});

async function* relayed(
  reached: Link,
  ids: Ids,
  tendy: TendyId,
  since: Since | null,
  signal: AbortSignal,
): AsyncGenerator<LiveLine> {
  let at = since;
  let carrying = true;
  while (carrying && !signal.aborted) {
    const sent = await reached
      .request(
        ids.mint(),
        PERSON,
        FAR_LIVE,
        asked({ tendy, since: at }),
        signal,
      )
      .catch(() => null);
    const read =
      sent !== null && sent.kind === "answered"
        ? decodeWith(liveLines, sent.value)
        : null;
    if (read === null || read.kind === "refused") carrying = false;
    const got = read !== null && read.kind === "decoded" ? read.value : [];
    yield* got;
    at = sinceAfter(got, at);
  }
}

async function* copiedOrRelayed(
  reached: Link,
  options: LiveOptions,
  ask: LiveAsk,
  signal: AbortSignal,
): AsyncGenerator<LiveLine> {
  const stand = cutOff(reached) ? await options.copied(ask.tendy) : null;
  if (stand === null)
    return yield* relayed(reached, options.ids, ask.tendy, ask.since, signal);
  yield {
    kind: "stand",
    epoch: stand.epoch,
    n: 0,
    page: stand.page,
    open: [],
    queued: [],
  };
  if (reached.state().kind !== "connected") await reachedAgain(reached, signal);
}

export const liveFollow =
  (options: LiveOptions) =>
  (ask: LiveAsk, signal: AbortSignal): LiveFollow => {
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
        lines: copiedOrRelayed(reached, options, ask, signal),
      };
    }
    const next = options.local(ask.tendy);
    if (next === null)
      return {
        kind: "refused",
        error: "unknown",
        why: `no Tendy ${ask.tendy} is kept here`,
      };
    return { kind: "follows", lines: followed(next, ask.since, signal) };
  };
