import {
  at,
  decodeWith,
  filledSince,
  list,
  nullable,
  struct,
  TendyId as TendyIdCodec,
  text,
  union,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  CALLS_PER_TENDY,
  type CallOutcome,
  type RecentCall,
} from "../../../../packages/tend/src/ports";
import type { Report } from "../scope/task";
import type { PartKey, Writer } from "../state/index";
import type { Timers } from "../../../../packages/world/src/index";
import { partKey } from "./stores";

export const RECENT_CALLS = partKey(["runtime", "calls"]);

export const CALL_NAME_MAX_BYTES = 128;

export const OUTCOME_WORDS_MAX_BYTES = 512;

export const CALLS_KEPT_MAX_BYTES = 64 * 1024;

export const CALLS_WRITTEN_EVERY_MS = 5_000;

type KeptTendyCalls = {
  readonly tendy: TendyId;
  readonly calls: readonly RecentCall[];
};

const callOutcomeCodec = union<CallOutcome>({
  done: {},
  queued: { waitsFor: text },
  refused: { why: text },
  failed: { why: text },
});

const recentCallCodec = filledSince(
  { id: null },
  struct<RecentCall>({
    id: nullable(text),
    call: text,
    at,
    outcome: callOutcomeCodec,
  }),
);

const keptTendyCallsCodec = list(
  struct<KeptTendyCalls>({ tendy: TendyIdCodec, calls: list(recentCallCodec) }),
);

const encoder = new TextEncoder();

const utf8Bytes = (value: string): number => encoder.encode(value).byteLength;

const jsonBytes = (value: unknown): number => utf8Bytes(JSON.stringify(value));

const keptWithin = (
  words: string,
  bound: number,
  tooLong: (bytes: number) => string,
): string => (utf8Bytes(words) <= bound ? words : tooLong(utf8Bytes(words)));

const tooLongWords = (bytes: number): string =>
  `the words were ${bytes} bytes long, more than the ${OUTCOME_WORDS_MAX_BYTES} bytes kept for them, so they were not kept`;

const tooLongName = (bytes: number): string =>
  `the call's name was ${bytes} bytes long, more than the ${CALL_NAME_MAX_BYTES} bytes kept for it, so it was not kept`;

const boundedOutcome = (outcome: CallOutcome): CallOutcome => {
  if (outcome.kind === "done") return outcome;
  if (outcome.kind === "queued")
    return {
      kind: "queued",
      waitsFor: keptWithin(
        outcome.waitsFor,
        OUTCOME_WORDS_MAX_BYTES,
        tooLongWords,
      ),
    };
  return {
    kind: outcome.kind,
    why: keptWithin(outcome.why, OUTCOME_WORDS_MAX_BYTES, tooLongWords),
  };
};

const boundedCall = (entry: RecentCall): RecentCall => ({
  ...(entry.id == null ? {} : { id: entry.id }),
  call: keptWithin(entry.call, CALL_NAME_MAX_BYTES, tooLongName),
  at: entry.at,
  outcome: boundedOutcome(entry.outcome),
});

const boundedTails = (entries: readonly KeptTendyCalls[]): KeptTendyCalls[] =>
  entries
    .map((one) => ({
      tendy: one.tendy,
      calls: one.calls.map(boundedCall).slice(-CALLS_PER_TENDY),
    }))
    .filter((one) => one.calls.length > 0);

const withinBytes = (
  tails: readonly KeptTendyCalls[],
  bytesOf: (call: RecentCall) => number,
): KeptTendyCalls[] => {
  const frames = tails.map((one) => jsonBytes({ tendy: one.tendy, calls: [] }));
  const sizes = tails.map((one) => one.calls.map(bytesOf));
  const groupBytes = (at: number): number =>
    frames[at]! +
    sizes[at]!.reduce((sum, size) => sum + size, 0) +
    sizes[at]!.length -
    1;
  let total =
    2 +
    Math.max(0, tails.length - 1) +
    tails.reduce((sum, _one, at) => sum + groupBytes(at), 0);
  let group = 0;
  let call = 0;
  while (group < tails.length && total > CALLS_KEPT_MAX_BYTES) {
    if (tails[group]!.calls.length - call <= 1) {
      total -=
        frames[group]! +
        sizes[group]![call]! +
        (group < tails.length - 1 ? 1 : 0);
      group += 1;
      call = 0;
    } else {
      total -= sizes[group]![call]! + 1;
      call += 1;
    }
  }
  return tails
    .slice(group)
    .map((one, at) =>
      at === 0 && call > 0
        ? { tendy: one.tendy, calls: one.calls.slice(call) }
        : one,
    );
};

export type RecentCalls = {
  of(tendy: TendyId): readonly RecentCall[];
  record(tendy: TendyId, entry: RecentCall): void;
  end(): Promise<void>;
};

const callsOf = (
  kept: readonly KeptTendyCalls[],
  tendy: TendyId,
): readonly RecentCall[] =>
  kept.filter((one) => one.tendy === tendy).flatMap((one) => one.calls);

type Due =
  | { readonly kind: "written" }
  | { readonly kind: "due"; readonly timer: unknown };

export const openRecentCalls = (
  writer: Writer,
  timers: Timers,
  listed: () => Pick<ReadonlySet<TendyId>, "has">,
  report: Report,
): RecentCalls => {
  const sized = new WeakMap<RecentCall, number>();
  const bytesOf = (call: RecentCall): number => {
    const known = sized.get(call);
    if (known !== undefined) return known;
    const bytes = jsonBytes(call);
    sized.set(call, bytes);
    return bytes;
  };
  const keptOf = (part: Json | null): KeptTendyCalls[] => {
    if (part === null) return [];
    const read = decodeWith(keptTendyCallsCodec, part);
    if (read.kind === "decoded")
      return withinBytes(boundedTails(read.value), bytesOf);
    report(
      `the recent calls kept at ${RECENT_CALLS} do not read, so the call tail starts empty`,
      new Error(read.why),
    );
    return [];
  };
  let kept = keptOf(writer.doc().part(RECENT_CALLS));
  let due: Due = { kind: "written" };

  const write = (): Promise<void> => {
    due = { kind: "written" };
    const current = listed();
    kept = kept.filter((one) => current.has(one.tendy));
    return writer
      .commit(
        () =>
          new Map<PartKey, Json | null>([
            [
              RECENT_CALLS,
              kept.length === 0 ? null : (kept as unknown as Json),
            ],
          ]),
      )
      .then(
        () => undefined,
        (error: unknown) =>
          report(
            "the last calls of the Tendies were not kept in this daemon's state, so a restart does not list them",
            error,
          ),
      );
  };

  return {
    of: (tendy) => callsOf(kept, tendy),
    record: (tendy, entry) => {
      const others = kept.filter((one) => one.tendy !== tendy);
      kept = withinBytes(
        [
          ...others,
          {
            tendy,
            calls: [...callsOf(kept, tendy), boundedCall(entry)].slice(
              -CALLS_PER_TENDY,
            ),
          },
        ],
        bytesOf,
      );
      if (due.kind === "written")
        due = {
          kind: "due",
          timer: timers.setTimeout(() => void write(), CALLS_WRITTEN_EVERY_MS),
        };
    },
    end: async () => {
      if (due.kind === "written") return;
      timers.clearTimeout(due.timer);
      await write();
    },
  };
};
