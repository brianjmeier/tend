import {
  actsFor,
  alive,
  callerOf,
  decodeWith,
  defineToolkit,
  done,
  doneAll,
  filledSince,
  getTendy,
  isRecord,
  json,
  list,
  NAME_AT_MOST,
  nameKey,
  nullable,
  parseCommitId,
  refused,
  resultRefusal,
  struct,
  text,
  TOOL_DEADLINE_MS,
  union,
  valueOf,
  whole,
  type Answer,
  type Decoder,
  type Json,
  type RosterEntry,
  type Stored,
  type Tend,
  type TendyId,
} from "tend";

import { FIX_THE_KIND } from "../review/index";
import { ticketNamed } from "./title";

type Finding = {
  readonly path: string;
  readonly line: number;
  readonly body: string;
};

type Work =
  | { readonly kind: "brief"; readonly brief: string }
  | {
      readonly kind: "findings";
      readonly findings: readonly Finding[];
      readonly round: number;
      readonly head: string;
    };

export type Result =
  | {
      readonly kind: "handedIn";
      readonly round: number;
      readonly branch: string;
      readonly head: string;
      readonly why: string;
      readonly summary: string;
    }
  | { readonly kind: "stopped"; readonly round: number; readonly why: string };

export type Then =
  { readonly kind: "draft" } | { readonly kind: "tool"; readonly tool: string };

export const DRAFT: Then = { kind: "draft" };

type Claim = { readonly result: Result; readonly at: number };

type Release =
  | { readonly kind: "released" }
  | { readonly kind: "leaving"; readonly over: string | null };

const RELEASED: Release = { kind: "released" };

type Kept = {
  readonly key: string;
  readonly role: string;
  readonly brief: string;
  readonly builder: string | null;
  readonly startName: string | null;
  readonly starts: number;
  readonly round: number;
  readonly then: Then;
  readonly result: Result | null;
  readonly answered: Json;
  readonly claim: Claim | null;
  readonly sent: readonly Finding[];
  readonly release: Release;
  readonly generation: number | null;
};

const finding = struct<Finding>({ path: text, line: whole, body: text });

const workCodec = union<Work>({
  brief: { brief: text },
  findings: { findings: list(finding), round: whole, head: text },
});

const resultNow = union<Result>({
  handedIn: {
    round: whole,
    branch: text,
    head: text,
    why: text,
    summary: text,
  },
  stopped: { round: whole, why: text },
});

export const resultCodec: Decoder<Result> = {
  decode: (value, where, refuse) =>
    resultNow.decode(
      isRecord(value) &&
        value["kind"] === "handedIn" &&
        !Object.hasOwn(value, "why")
        ? { ...value, why: "" }
        : value,
      where,
      refuse,
    ),
};

const claimCodec = struct<Claim>({ result: resultCodec, at: whole });

const releaseCodec = union<Release>({
  released: {},
  leaving: { over: nullable(text) },
});

const thenCodec = union<Then>({ draft: {}, tool: { tool: text } });

const keptThen: Decoder<Then> = {
  decode: (value, where, refuse) =>
    value === null
      ? DRAFT
      : typeof value === "string"
        ? { kind: "tool", tool: value }
        : thenCodec.decode(value, where, refuse),
};

type Builder = { readonly key: string; readonly result: Result | null };

const builderCodec = struct<Builder>({
  key: text,
  result: nullable(resultCodec),
});

const keptCodec = filledSince(
  { release: RELEASED, generation: null, startName: null },
  struct<Kept>({
    key: text,
    role: text,
    brief: text,
    builder: nullable(text),
    startName: nullable(text),
    starts: whole,
    round: whole,
    then: keptThen,
    result: nullable(resultCodec),
    answered: json,
    claim: nullable(claimCodec),
    sent: list(finding),
    release: releaseCodec,
    generation: nullable(whole),
  }),
);

const WORK = "work/";

const BUILDER = "builder/";

const workKey = (key: string): string => `${WORK}${key}`;

const builderKey = (tendy: TendyId): string => `${BUILDER}${tendy}`;

const keptIn = (raw: Json | null): Kept | null => {
  const read = decodeWith(keptCodec, raw);
  return read.kind === "decoded" ? read.value : null;
};

const keptAt = async (tend: Tend, key: string): Promise<Kept | null> =>
  keptIn(await tend.store.get(workKey(key)));

const builderAt = async (
  tend: Tend,
  tendy: TendyId,
): Promise<Builder | null> => {
  const read = decodeWith(
    builderCodec,
    await tend.store.get(builderKey(tendy)),
  );
  return read.kind === "decoded" ? read.value : null;
};

const builderIs = (key: string, result: Result | null): Json =>
  ({ key, result }) as unknown as Json;

const sameResult = (one: Result, other: Result): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export const RESULT_CALLS = "build.handIn or build.stop";

export const HANDED_IN = "handed in";

export const STOPPED = "stopped";

export const DEFAULT_RECEIVER = "pr.handedIn";

export const BUILT_BY_A_TENDY = `only a Builder hands in or stops, in its own call: ${RESULT_CALLS}`;

export const KEPT_NOTHING =
  "build could not keep the result, so nothing changed: hand it in again";

export const UNKEPT_RECEIPT =
  "your result reached what receives it, but build could not keep that it did, so your work is not left: hand it in again";

export const notYourBranchWords = (branch: string, held: string): string =>
  `your worktree holds ${held}, not ${branch}: hand in the branch your worktree holds`;

export const notHandedInWords = (why: string): string =>
  `nothing was handed in: ${why}`;

export const notACommitWords = (head: string): string =>
  `${head} is not a commit: hand in the full commit id of the branch's head`;

export const EMPTY_SUMMARY =
  "the summary cannot be empty: say what the change does";

export const EMPTY_HANDED_IN_WHY =
  "the why cannot be empty: say what was wrong or missing before, and for whom";

export const EMPTY_WHY =
  "the why cannot be empty: say what keeps the work from going on";

export const receivingWords = (round: number): string =>
  `round ${round}'s result is being received in a call still running: ask again once it answers`;

export const roleWords = (role: string): string =>
  `${role} is no role that hands in with build.handIn and stops with build.stop: name a role that picks both`;

export const endedWords = (key: string): string =>
  `the Builder of ${key} has ended, so its findings have no one to fix them: assign the work again as a brief`;

export const noBuilderWords = (key: string): string =>
  `no Builder holds ${key}: assign it as a brief first`;

export const otherReceiverWords = (key: string): string =>
  `${key} is already being built, and its results go to the receiver it was assigned with, not to this one`;

export const otherBriefWords = (key: string): string =>
  `${key} is already built from another brief: findings go to its Builder, and new work takes a key of its own`;

const findingsWords = (
  round: number,
  head: string,
  replaced: boolean,
  findings: readonly Finding[],
): string =>
  [
    replaced
      ? `Round ${round} review of ${head}, a head you have handed in again since: findings. Check each against your newest head, fix what still holds, then hand in again with build.handIn, or stop with build.stop.`
      : `Round ${round} review of ${head}: findings on your change. Check each against the code, fix what holds, then hand in again with build.handIn, or stop with build.stop.`,
    ...findings.map((one) => `- ${one.path}:${one.line}: ${one.body}`),
  ].join("\n");

const nameOf = (
  tend: Tend,
  key: string,
  brief: string,
  start: number,
  stored: Stored,
): string => {
  const goal = [...ticketNamed({ key, brief })];
  const taken = new Set(
    [...tend.roster().entries, ...tend.archived()].map((one) =>
      nameKey(one.name),
    ),
  );
  // Another assignment can have picked a name before its Builder appears.
  for (const at of stored.keys()) {
    if (!at.startsWith(WORK)) continue;
    const pending = stored.get(at);
    if (
      isRecord(pending) &&
      pending.builder === null &&
      typeof pending.startName === "string"
    )
      taken.add(nameKey(pending.startName));
  }
  for (let n = start; ; n += 1) {
    const suffix = n === 1 ? "" : ` ${n}`;
    const name =
      goal
        .slice(0, NAME_AT_MOST - suffix.length)
        .join("")
        .trimEnd() + suffix;
    if (!taken.has(nameKey(name))) return name;
  }
};

const picksBoth = (tend: Tend, role: string): boolean => {
  const picks = (
    tend.startable().find((one) => one.role === role)?.picks ?? []
  ).map(String);
  return picks.includes("build.handIn") && picks.includes("build.stop");
};

const UNKEPT_START =
  "build could not keep the work's key, so nothing started: assign it again";

export const UNKEPT_BUILDER =
  "build started the Builder but could not keep it under the key: assign it again, and the same Builder answers";

const fresh = (key: string, role: string, brief: string, then: Then): Kept => ({
  key,
  role,
  brief,
  builder: null,
  startName: null,
  starts: 0,
  round: 1,
  then,
  result: null,
  answered: null,
  claim: null,
  sent: [],
  release: RELEASED,
  generation: null,
});

type Claimed =
  | { readonly kind: "claimed"; readonly kept: Kept }
  | { readonly kind: "refused"; readonly answer: Answer };

const claimStart = async (
  tend: Tend,
  key: string,
  role: string,
  brief: string,
  then: Then,
): Promise<Claimed> => {
  const claimed: { kept: Kept | null; refusal: Answer | null } = {
    kept: null,
    refusal: null,
  };
  const written = await tend.store.transact((stored) => {
    const now =
      keptIn(stored.get(workKey(key))) ?? fresh(key, role, brief, then);
    if (alive(tend, now.builder) && now.brief !== brief) {
      claimed.refusal = refused("invalid", otherBriefWords(key));
      return new Map();
    }
    if (alive(tend, now.builder)) {
      claimed.kept = now;
      return new Map();
    }
    const starting = now.builder === null && now.starts > 0;
    const next: Kept = starting
      ? now
      : {
          ...now,
          role,
          brief,
          then,
          builder: null,
          // A retry must give the same name even if the first start is now visible.
          startName: nameOf(tend, key, brief, now.starts + 1, stored),
          starts: now.starts + 1,
          round: now.starts === 0 ? now.round : now.round + 1,
          result: null,
          answered: null,
          claim: null,
          sent: [],
          release: RELEASED,
        };
    claimed.kept = next;
    return new Map([[workKey(key), next as unknown as Json]]);
  });
  if (claimed.refusal !== null)
    return { kind: "refused", answer: claimed.refusal };
  return written.kind === "written" && claimed.kept !== null
    ? { kind: "claimed", kept: claimed.kept }
    : { kind: "refused", answer: refused("unreachable", UNKEPT_START) };
};

const startBuilder = async (
  tend: Tend,
  key: string,
  role: string,
  brief: string,
  then: Then,
): Promise<Answer> => {
  if (!picksBoth(tend, role)) return refused("invalid", roleWords(role));
  const claimed = await claimStart(tend, key, role, brief, then);
  if (claimed.kind === "refused") return claimed.answer;
  const kept = claimed.kept;
  const answered = (builder: TendyId, receiver: Then): Answer =>
    JSON.stringify(receiver) === JSON.stringify(then)
      ? done("started", builder)
      : refused("invalid", otherReceiverWords(key));
  if (alive(tend, kept.builder)) return answered(kept.builder, kept.then);
  const started = valueOf(
    await tend.start({
      role,
      parent: actsFor(tend.caller),
      // Older starts were keyed by this exact name.
      name:
        kept.startName ??
        (kept.starts === 1 ? key : `${key} ${kept.starts}`).slice(
          0,
          NAME_AT_MOST,
        ),
      brief,
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: `${key}#${kept.starts}`,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
    "started",
    text,
  );
  if (started.kind !== "value") return started;
  const builder = started.value as TendyId;
  const indexed = await tend.store.update(builderKey(builder), (raw) => {
    const read = decodeWith(builderCodec, raw);
    return builderIs(key, read.kind === "decoded" ? read.value.result : null);
  });
  let receiver = then;
  const written = await tend.store.update(workKey(key), (raw) => {
    const now = keptIn(raw);
    if (now === null) return raw;
    if (now.builder === builder) {
      receiver = now.then;
      return raw;
    }
    receiver = then;
    return { ...now, role, brief, then, builder } as unknown as Json;
  });
  return indexed.kind === "written" && written.kind === "written"
    ? answered(builder, receiver)
    : refused("unreachable", UNKEPT_BUILDER);
};

const assignFindings = async (
  tend: Tend,
  key: string,
  work: Extract<Work, { readonly kind: "findings" }>,
  then: Then,
): Promise<Answer> => {
  const { findings, head } = work;
  const kept = await keptAt(tend, key);
  if (kept === null || kept.builder === null)
    return refused("invalid", noBuilderWords(key));
  if (!alive(tend, kept.builder)) return refused("gone", endedWords(key));
  const opens = work.round + 1;
  if (
    kept.round >= opens &&
    JSON.stringify(kept.sent) === JSON.stringify(findings)
  )
    return done("assigned", { builder: kept.builder, round: kept.round });
  const round = Math.max(kept.round, opens);
  const replaced =
    kept.result?.kind === "handedIn" && kept.result.head !== head;
  const mailed = await tend.assign(
    kept.builder,
    findingsWords(work.round, head, replaced, findings),
    null,
  );
  if (mailed.kind === "refused") return mailed;
  const written = await tend.store.update(workKey(key), (raw) => {
    const now = keptIn(raw);
    return now === null
      ? raw
      : ({ ...now, round, then, sent: findings } as unknown as Json);
  });
  return written.kind === "written"
    ? done("assigned", { builder: kept.builder, round })
    : refused("unreachable", KEPT_NOTHING);
};

const assign = async (
  tend: Tend,
  input: {
    readonly key: string;
    readonly role: string;
    readonly work: Json;
    readonly then: Json;
  },
): Promise<Answer> => {
  const work = decodeWith(workCodec, input.work);
  if (work.kind === "refused")
    return refused(
      "invalid",
      `work is { kind: "brief", brief } or { kind: "findings", findings: [{ path, line, body }], round, head }: ${work.why}`,
    );
  const then = decodeWith(thenCodec, input.then);
  if (then.kind === "refused")
    return refused(
      "invalid",
      `then is { kind: "draft" } or { kind: "tool", tool }: ${then.why}`,
    );
  if (input.key.trim() === "")
    return refused("invalid", "the key cannot be empty: it names the work");
  return work.value.kind === "brief"
    ? startBuilder(tend, input.key, input.role, work.value.brief, then.value)
    : assignFindings(tend, input.key, work.value, then.value);
};

const ownWork = async (tend: Tend, builder: TendyId): Promise<Kept> => {
  const key = (await builderAt(tend, builder))?.key ?? null;
  const kept = key === null ? null : await keptAt(tend, key);
  return (
    kept ?? {
      ...fresh(
        builder,
        tend.caller.role ?? "",
        getTendy(tend.roster(), builder)?.name ?? builder,
        DRAFT,
      ),
      builder,
      starts: 1,
    }
  );
};

const received = async (
  tend: Tend,
  kept: Kept,
  result: Result,
): Promise<Answer> => {
  if (kept.then.kind === "tool")
    return tend.call(kept.then.tool, {
      key: kept.key,
      round: kept.round,
      result: result as unknown as Json,
    });
  if (result.kind === "stopped") return done(STOPPED, result.why);
  const handed = await tend.call(DEFAULT_RECEIVER, {
    branch: result.branch,
    head: result.head,
    why: result.why,
    summary: result.summary,
  });
  return handed.kind === "refused" && handed.refusal.kind.kind === "unknown"
    ? done(HANDED_IN, result.summary)
    : handed;
};

const CLAIM_LOST_MS = 5 * TOOL_DEADLINE_MS;

type Owing = RosterEntry["owing"];

const newWork = (kept: Result, asked: Result, owing: Owing): boolean =>
  owing !== "nothing" || !sameResult(kept, asked);

type Done = Extract<Answer, { readonly kind: "done" }>;

type Judged =
  | {
      readonly kind: "claim";
      readonly kept: Kept;
      readonly result: Result;
      readonly receipt: Done | null;
      readonly generation: number;
    }
  | { readonly kind: "answer"; readonly answer: Answer };

const receiptOf = (kept: Kept): Done => ({
  kind: "done",
  done: kept.answered as Done["done"],
});

const judged = (
  kept: Kept,
  made: (round: number) => Result,
  owing: Owing,
  left: string | null,
  generation: number,
  now: number,
): Judged => {
  const last =
    kept.result !== null && kept.result.round === kept.round
      ? kept.result
      : null;
  const assignedSince =
    kept.generation !== null && kept.generation !== generation;
  const unreleased =
    last !== null &&
    !assignedSince &&
    kept.release.kind === "leaving" &&
    kept.release.over === left &&
    sameResult(last, made(kept.round));
  const opens =
    last !== null && !unreleased && newWork(last, made(kept.round), owing);
  if (last !== null && !opens && !unreleased)
    return { kind: "answer", answer: receiptOf(kept) };
  const round = opens ? kept.round + 1 : kept.round;
  const result = made(round);
  const held =
    kept.claim !== null &&
    kept.claim.result.round === round &&
    now - kept.claim.at < CLAIM_LOST_MS
      ? kept.claim
      : null;
  if (held !== null)
    return {
      kind: "answer",
      answer: refused("invalid", receivingWords(round)),
    };
  return {
    kind: "claim",
    kept: { ...kept, round, claim: { result, at: now } },
    result,
    receipt: unreleased ? receiptOf(kept) : null,
    generation,
  };
};

const claimRound = async (
  tend: Tend,
  builder: TendyId,
  made: (round: number) => Result,
): Promise<Judged> => {
  const base = await ownWork(tend, builder);
  const entry = getTendy(tend.roster(), builder);
  const owing = entry?.owing ?? "nothing";
  const now = tend.world.clock.now();
  const seen: { judged: Judged } = {
    judged: { kind: "answer", answer: refused("unreachable", KEPT_NOTHING) },
  };
  const written = await tend.store.update(workKey(base.key), (raw) => {
    seen.judged = judged(
      keptIn(raw) ?? base,
      made,
      owing,
      entry?.result?.id ?? null,
      entry?.generation ?? 0,
      now,
    );
    return seen.judged.kind === "claim"
      ? (seen.judged.kept as unknown as Json)
      : raw;
  });
  return written.kind === "written"
    ? seen.judged
    : { kind: "answer", answer: refused("unreachable", KEPT_NOTHING) };
};

const unclaim = async (tend: Tend, kept: Kept): Promise<void> => {
  await tend.store.update(workKey(kept.key), (raw) => {
    const now = keptIn(raw);
    return now === null || now.claim === null || now.claim.at !== kept.claim?.at
      ? raw
      : ({ ...now, claim: null } as unknown as Json);
  });
};

const keepReceipt = async (
  tend: Tend,
  builder: TendyId,
  kept: Kept,
  result: Result,
  answered: Json,
  generation: number,
): Promise<boolean> => {
  const written = await tend.store.transact((now) => {
    const was = keptIn(now.get(workKey(kept.key))) ?? kept;
    const over = getTendy(tend.roster(), builder)?.result?.id ?? null;
    const receipt: Kept = {
      ...was,
      round: Math.max(was.round, kept.round),
      result,
      answered,
      claim: null,
      release: { kind: "leaving", over },
      generation,
    };
    return new Map([
      [builderKey(builder), builderIs(kept.key, result)],
      [workKey(kept.key), receipt as unknown as Json],
    ]);
  });
  return written.kind === "written";
};

const leave = async (
  tend: Tend,
  made: (round: number) => Result,
): Promise<Answer> => {
  const builder = callerOf(tend);
  if (builder === null) return refused("denied", BUILT_BY_A_TENDY);
  const claimed = await claimRound(tend, builder, made);
  if (claimed.kind === "answer") return claimed.answer;
  const { kept, result, receipt, generation } = claimed;
  const answer = receipt ?? (await received(tend, kept, result));
  if (answer.kind !== "done") {
    await unclaim(tend, kept);
    return answer;
  }
  if (
    !(await keepReceipt(
      tend,
      builder,
      kept,
      result,
      answer.done as unknown as Json,
      generation,
    ))
  ) {
    await unclaim(tend, kept);
    return refused("unreachable", UNKEPT_RECEIPT);
  }
  const left = await tend.leaveResult(
    result.kind === "handedIn" ? HANDED_IN : STOPPED,
    result.kind === "handedIn" ? result.summary : result.why,
  );
  return left.kind === "refused" ? left : answer;
};

const handIn = async (
  tend: Tend,
  input: {
    readonly branch: string;
    readonly head: string;
    readonly why: string;
    readonly summary: string;
  },
): Promise<Answer> => {
  if (callerOf(tend) === null) return refused("denied", BUILT_BY_A_TENDY);
  const here = await tend.worktree();
  if (here.kind === "none")
    return refused("invalid", notHandedInWords(here.why));
  if (here.branch !== input.branch)
    return refused("invalid", notYourBranchWords(input.branch, here.branch));
  if (typeof parseCommitId(input.head) !== "string")
    return refused("invalid", notACommitWords(input.head));
  if (input.why.trim() === "") return refused("invalid", EMPTY_HANDED_IN_WHY);
  if (input.summary.trim() === "") return refused("invalid", EMPTY_SUMMARY);
  const long = resultRefusal(HANDED_IN, input.summary);
  if (long !== null) return refused("invalid", long);
  return leave(tend, (round) => ({
    kind: "handedIn",
    round,
    branch: input.branch,
    head: input.head,
    why: input.why,
    summary: input.summary,
  }));
};

const stop = async (
  tend: Tend,
  input: { readonly why: string },
): Promise<Answer> => {
  if (input.why.trim() === "") return refused("invalid", EMPTY_WHY);
  const long = resultRefusal(STOPPED, input.why);
  if (long !== null) return refused("invalid", long);
  return leave(tend, (round) => ({ kind: "stopped", round, why: input.why }));
};

const pullUrl = (answered: Json): string | null => {
  const url =
    answered !== null &&
    typeof answered === "object" &&
    !Array.isArray(answered)
      ? (answered as { readonly [field: string]: Json })["url"]
      : null;
  return typeof url === "string" && url.startsWith("https://") ? url : null;
};

const pullOf = async (
  tend: Tend,
  of: TendyId,
  own: Builder | null,
): Promise<string | null> => {
  if (own === null || own.result?.kind !== "handedIn") return null;
  const kept = await keptAt(tend, own.key);
  const ownRound =
    kept !== null &&
    kept.round === own.result.round &&
    kept.then.kind === "draft" &&
    kept.builder === of &&
    kept.result !== null &&
    sameResult(kept.result, own.result);
  return ownRound ? pullUrl(kept.answered) : null;
};

const handedIn = async (
  tend: Tend,
  input: { readonly of: string },
): Promise<Answer> => {
  const own = await builderAt(tend, input.of as TendyId);
  return doneAll({
    result: (own?.result ?? null) as unknown as Json,
    pull: await pullOf(tend, input.of as TendyId, own),
  });
};

export default defineToolkit({
  id: "build",
  name: "Build",
  jobs: [],
  needs:
    "Carried by the Tendy that assigns Builders, beside pr, which opens a Builder's hand-in as a draft pull request; a Builder starts in a role that works in a worktree of the garden's repository.",
  settings: [],
  secrets: [],
  tools: {
    assign: {
      says: `Gives a Builder its work under a key. A brief starts one Builder in the role named, under you, telling nobody; the same key and brief again answer the same Builder. Findings wake the key's live Builder with them, under the round and head of the review they come from, and open its next round. then is { kind: "draft" } to open a draft pull request from the Builder's branch, or { kind: "tool", tool } to name the tool that receives each result as { key, round, result }. A result reaches that tool at least once: when build could not keep that then answered, the Builder's next hand-in calls it again with the same key, round and result, so then must answer a repeat as it answered the first and act on it only once.`,
      input: {
        key: "string",
        role: "string",
        work: {
          type: "schema",
          schema: { type: "object" },
          description:
            '{ kind: "brief", brief } or { kind: "findings", findings: [{ path, line, body }], round, head }',
        },
        then: {
          type: "schema",
          schema: thenCodec.schema,
          description:
            '{ kind: "draft" } to open a draft pull request, or { kind: "tool", tool } for the tool that receives the result at least once per key and round',
        },
      },
      onlyReads: false,
      calledBy: "anyone",
      call: assign,
    },
    handIn: {
      says: `Hands in the commit you checked. Push the branch first for a pull request. A local hand-in uses this clone. The branch is the branch your worktree holds, head its full commit id, why what was wrong or missing before and for whom, summary what the change does, its first line a title. A pull request opened from it describes the why first, then the summary. This is your result: nothing else leaves it. Its answer says what received it, such as the pull request opened from your branch. ${FIX_THE_KIND}`,
      input: {
        branch: "string",
        head: "string",
        why: "string",
        summary: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: handIn,
    },
    stop: {
      says: "Ends your work without a change to hand in, saying why. This is your result: nothing else leaves it.",
      input: { why: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: stop,
    },
    handedIn: {
      says: "A Builder's last result, by its id: { kind: handedIn, round, branch, head, why, summary }, { kind: stopped, round, why }, or null before its first. It is kept after the Builder ends. pull is the address of the pull request its last hand-in opened by default, or null.",
      input: { of: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: handedIn,
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: ["handIn", "stop"],
  ended: async () => {},
});
