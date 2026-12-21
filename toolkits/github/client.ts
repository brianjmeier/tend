import {
  decodedOr,
  decodeWith,
  json,
  list,
  nullable,
  stampOf as stamp,
  struct,
  text,
  thrownWords,
  whole,
  type Decoder,
  type Json,
  type Tend,
  type World,
} from "tend";

import { absentOr, shape } from "./facts";
import { machineSignIn, type SignIn } from "./sign-in";

export type Method = Parameters<World["http"]["send"]>[0]["method"];

type HttpAnswer = Awaited<ReturnType<World["http"]["send"]>>;

type Response = Extract<HttpAnswer, { readonly kind: "response" }>;

const GRAPHQL = "https://api.github.com/graphql";
const REST = "https://api.github.com";
const BUDGET = "budget";

const FIRST_REST_MS = 5 * 60_000;
const LONGEST_BLIND_REST_MS = 30 * 60_000;
const LONGEST_REST_MS = 60 * 60_000;

export const WRITE_STALL_MS = 12_000;
export const WRITE_TRIES = 3;
export const FIRST_PAUSE_MS = 2_000;

export type Fault =
  | { readonly kind: "no-sign-in" }
  | { readonly kind: "sign-in-refused"; readonly status: number }
  | { readonly kind: "resting"; readonly until: string }
  | { readonly kind: "unreachable"; readonly why: string }
  | { readonly kind: "timeout" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "tried"; readonly tries: number; readonly last: Fault }
  | {
      readonly kind: "status";
      readonly status: number;
      readonly message: string | null;
    }
  | { readonly kind: "decode"; readonly why: string }
  | {
      readonly kind: "graphql";
      readonly type: string | null;
      readonly path: readonly string[];
      readonly why: string;
    };

export const delayedRead = (tend: Tend, fault: Fault): boolean => {
  if (fault.kind === "tried") return delayedRead(tend, fault.last);
  return tend.madeBy.kind === "listener" && fault.kind === "timeout";
};

export type Read<T> =
  | { readonly kind: "read"; readonly value: T }
  | { readonly kind: "fault"; readonly fault: Fault };

export type Again =
  | { readonly kind: "safe" }
  | {
      readonly kind: "unless";
      readonly landed: () => Promise<Read<Json | null>>;
    };

export type Reach = Pick<Tend, "world" | "store" | "signal">;

export type Client = {
  graphql(query: string, variables: Json): Promise<Read<Json>>;
  rest(method: Method, path: string, body: Json | null): Promise<Read<Json>>;
  restText(path: string): Promise<Read<string>>;
  graphqlWrite(
    mutation: string,
    variables: Json,
    again: Again,
  ): Promise<Read<Json>>;
  restWrite(
    method: Method,
    path: string,
    body: Json | null,
    again: Again,
  ): Promise<Read<Json>>;
  cancelledBy(signal: AbortSignal): Client;
  within<T>(
    ms: number,
    work: (bounded: Client) => Promise<Read<T>>,
  ): Promise<Read<T>>;
  spent(): number;
  signInRefused(): boolean;
};

export const faultWords = (fault: Fault): string => {
  switch (fault.kind) {
    case "no-sign-in":
      return "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it";
    case "sign-in-refused":
      return `GitHub refused the sign-in of the machine this runs on (HTTP ${fault.status}): run gh auth login on it again`;
    case "resting":
      return `GitHub rate limit hit, resting until ${fault.until}`;
    case "unreachable":
      return `GitHub could not be reached: ${fault.why}`;
    case "timeout":
      return "GitHub did not answer in time";
    case "cancelled":
      return "the call was cancelled before GitHub answered";
    case "tried":
      return `${faultWords(fault.last)}, ${fault.tries} times`;
    case "status":
      return `GitHub answered HTTP ${fault.status}`;
    case "decode":
      return `GitHub's answer could not be read: ${fault.why}`;
    case "graphql":
      return `GitHub refused the query: ${fault.why}`;
  }
};

export const isSignInFault = (fault: Fault): boolean =>
  fault.kind === "no-sign-in" || fault.kind === "sign-in-refused";

export const restingOf = (fault: Fault): string | null => {
  if (fault.kind === "resting") return fault.until;
  if (fault.kind === "tried") return restingOf(fault.last);
  return null;
};

export const PASSING_ERROR_TYPES: readonly string[] = [
  "RATE_LIMITED",
  "TIMEOUT",
  "SERVICE_UNAVAILABLE",
  "INTERNAL",
];

const TRY_AGAIN = /\btry (?:the \w+ )?again\b/i;

export const saysTryAgain = (fault: Fault): boolean => {
  if (fault.kind === "tried") return saysTryAgain(fault.last);
  if (fault.kind === "status")
    return fault.status === 409 || TRY_AGAIN.test(fault.message ?? "");
  return fault.kind === "graphql" && TRY_AGAIN.test(fault.why);
};

export const isAnsweredNo = (fault: Fault): boolean => {
  if (fault.kind === "tried") return isAnsweredNo(fault.last);
  if (saysTryAgain(fault)) return false;
  if (fault.kind === "graphql")
    return fault.type !== null && !PASSING_ERROR_TYPES.includes(fault.type);
  return (
    fault.kind === "status" &&
    fault.status >= 400 &&
    fault.status < 500 &&
    fault.status !== 429
  );
};

export const isGone = (fault: Fault): boolean => {
  if (fault.kind === "tried") return isGone(fault.last);
  return (
    (fault.kind === "status" && fault.status === 404) ||
    (fault.kind === "graphql" && fault.type === "NOT_FOUND")
  );
};

const writeSentAgainAfter = (fault: Fault): boolean =>
  fault.kind === "timeout" ||
  fault.kind === "unreachable" ||
  (fault.kind === "status" && fault.status >= 502 && fault.status <= 504);

const faulted = <T>(fault: Fault): Read<T> => ({ kind: "fault", fault });

type Budget = {
  readonly until: number | null;
  readonly refusals: number;
  readonly remaining: number | null;
  readonly resetAt: number | null;
};

const FRESH: Budget = {
  until: null,
  refusals: 0,
  remaining: null,
  resetAt: null,
};

const budget = struct<Budget>({
  until: nullable(whole),
  refusals: whole,
  remaining: nullable(whole),
  resetAt: nullable(whole),
});

const budgetOf = (kept: Json | null): Budget => decodedOr(budget, kept, FRESH);

const restingUntil = (kept: Budget, now: number): number | null =>
  kept.until !== null && kept.until > now ? kept.until : null;

const refusedFor = (
  kept: Budget,
  reset: number | null,
  now: number,
): Budget => {
  const refusals = kept.refusals + 1;
  const blind =
    now + Math.min(FIRST_REST_MS * 2 ** (refusals - 1), LONGEST_BLIND_REST_MS);
  const asked = Math.min(reset ?? blind, now + LONGEST_REST_MS);
  const until = reset === null ? Math.max(kept.until ?? asked, asked) : asked;
  return { ...kept, until, refusals };
};

const header = (answer: Response, name: string): string | null =>
  answer.headers.find(([each]) => each.toLowerCase() === name)?.[1].trim() ??
  null;

const seconds = (value: string | null): number | null =>
  value !== null && /^\d+$/.test(value) ? Number(value) : null;

type Limited =
  | { readonly kind: "free" }
  | { readonly kind: "limited"; readonly reset: number | null };

const rateLimited = (answer: Response, now: number): Limited => {
  const retryAfter = seconds(header(answer, "retry-after"));
  const exhausted = header(answer, "x-ratelimit-remaining") === "0";
  const refused =
    answer.status === 429 ||
    (answer.status === 403 && (retryAfter !== null || exhausted));
  if (!refused) return { kind: "free" };
  if (retryAfter !== null)
    return { kind: "limited", reset: now + retryAfter * 1_000 };
  const resetAt = seconds(header(answer, "x-ratelimit-reset"));
  return {
    kind: "limited",
    reset: exhausted && resetAt !== null ? resetAt * 1_000 : null,
  };
};

const graphqlAnswer = shape<{
  readonly data: Json;
  readonly errors: readonly {
    readonly type: string | null;
    readonly path: readonly Json[];
    readonly message: string | null;
  }[];
}>({
  data: absentOr(json, null),
  errors: absentOr(
    list(
      shape({
        type: absentOr(text, null),
        path: absentOr(list(json), []),
        message: absentOr(text, null),
      }),
    ),
    [],
  ),
});

const spentShape: Decoder<{
  readonly rateLimit: {
    readonly cost: number;
    readonly remaining: number | null;
    readonly resetAt: string | null;
  } | null;
}> = shape({
  rateLimit: absentOr(
    shape({
      cost: absentOr(whole, 1),
      remaining: absentOr(whole, null),
      resetAt: absentOr(text, null),
    }),
    null,
  ),
});

const pause = (reach: Reach, ms: number): Promise<"slept" | "cancelled"> =>
  new Promise((resolve) => {
    if (reach.signal.aborted) {
      resolve("cancelled");
      return;
    }
    const clock = reach.world.clock;
    const onAbort = (): void => {
      clock.clearTimeout(handle);
      resolve("cancelled");
    };
    const handle = clock.setTimeout(() => {
      reach.signal.removeEventListener("abort", onAbort);
      resolve("slept");
    }, ms);
    reach.signal.addEventListener("abort", onAbort, { once: true });
  });

type Shared = {
  spent: number;
  signInRefused: boolean;
  signIn: Promise<SignIn> | null;
  readonly ask: (refused: string | null) => Promise<SignIn>;
};

type Asking = "asks again" | "asked again";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const messageShape = shape<{ readonly message: string | null }>({
  message: absentOr(text, null),
});

const messageOf = (body: Uint8Array): string | null => {
  try {
    return decodedOr(messageShape, JSON.parse(decoder.decode(body)) as Json, {
      message: null,
    }).message;
  } catch {
    return null;
  }
};

const clientOver = (reach: Reach, shared: Shared): Client => {
  const now = (): number => reach.world.clock.now();

  const change = async (move: (kept: Budget) => Budget): Promise<Budget> => {
    const changed = { budget: FRESH };
    const written = await reach.store.update(BUDGET, (kept) => {
      changed.budget = move(budgetOf(kept));
      return { ...changed.budget };
    });
    if (written.kind === "closed")
      changed.budget = move(budgetOf(await reach.store.get(BUDGET)));
    return changed.budget;
  };

  const refuse = async (reset: number | null): Promise<Fault> => {
    const at = now();
    const kept = await change((held) => refusedFor(held, reset, at));
    return { kind: "resting", until: stamp(kept.until ?? at) };
  };

  const answered = async (
    until: number | null,
    limit: {
      readonly remaining: number | null;
      readonly resetAt: number | null;
    } | null,
  ): Promise<void> => {
    const at = now();
    await change((held) => {
      if (restingUntil(held, at) !== null) return held;
      return {
        until,
        refusals: 0,
        remaining: limit === null ? held.remaining : limit.remaining,
        resetAt: limit === null ? held.resetAt : limit.resetAt,
      };
    });
  };

  const signedIn = (): Promise<SignIn> => {
    const asked = shared.signIn ?? shared.ask(null);
    shared.signIn = asked;
    return asked;
  };

  const sendRaw = async (
    method: Method,
    url: string,
    body: Json | null,
    asking: Asking,
  ): Promise<Read<Uint8Array>> => {
    if (reach.signal.aborted) return faulted({ kind: "cancelled" });
    const at = now();
    const resting = restingUntil(budgetOf(await reach.store.get(BUDGET)), at);
    if (resting !== null)
      return faulted({ kind: "resting", until: stamp(resting) });
    if (shared.signInRefused)
      return faulted({ kind: "sign-in-refused", status: 401 });
    const asked = signedIn();
    const signIn = await asked;
    if (reach.signal.aborted) return faulted({ kind: "cancelled" });
    if (signIn.kind === "unavailable") {
      if (shared.signIn === asked) shared.signIn = null;
      return faulted({ kind: "unreachable", why: signIn.why });
    }
    if (signIn.kind === "none") return faulted({ kind: "no-sign-in" });
    const request = {
      method,
      url,
      redirects: "follow" as const,
      socket: null,
      headers: [
        ["authorization", `bearer ${signIn.token}`],
        ["user-agent", "tend"],
        ["accept", "application/vnd.github+json"],
      ] as const,
      body:
        body === null ? new Uint8Array() : encoder.encode(JSON.stringify(body)),
    };
    const answer = await reach.world.http
      .send(request, reach.signal)
      .catch((error: unknown): HttpAnswer => ({
        kind: "unreachable",
        why: String(error),
      }));
    if (reach.signal.aborted) return faulted({ kind: "cancelled" });
    if (answer.kind !== "response")
      return faulted({ kind: "unreachable", why: answer.why });
    const limited = rateLimited(answer, at);
    if (limited.kind === "limited") return faulted(await refuse(limited.reset));
    if (answer.status === 401 && asking === "asked again") {
      shared.signInRefused = true;
      return faulted({ kind: "sign-in-refused", status: answer.status });
    }
    if (answer.status === 401) {
      if (shared.signIn === asked) shared.signIn = shared.ask(signIn.token);
      return sendRaw(method, url, body, "asked again");
    }
    if (answer.status < 200 || answer.status >= 300)
      return faulted({
        kind: "status",
        status: answer.status,
        message: messageOf(answer.body),
      });
    return { kind: "read", value: answer.body };
  };

  const send = async (
    method: Method,
    url: string,
    body: Json | null,
  ): Promise<Read<Json>> => {
    const sent = await sendRaw(method, url, body, "asks again");
    if (sent.kind === "fault") return sent;
    if (sent.value.length === 0) return { kind: "read", value: null };
    try {
      return {
        kind: "read",
        value: JSON.parse(decoder.decode(sent.value)) as Json,
      };
    } catch (error) {
      return faulted({ kind: "decode", why: thrownWords(error) });
    }
  };

  const graphql = async (
    query: string,
    variables: Json,
  ): Promise<Read<Json>> => {
    const sent = await send("POST", GRAPHQL, { query, variables });
    if (sent.kind === "fault") return sent;
    const read = decodeWith(graphqlAnswer, sent.value);
    if (read.kind === "refused")
      return faulted({ kind: "decode", why: read.why });
    const { data, errors } = read.value;
    if (errors.some((error) => error.type === "RATE_LIMITED"))
      return faulted(await refuse(null));
    const limit = decodedOr(spentShape, data, { rateLimit: null }).rateLimit;
    shared.spent += limit?.cost ?? 1;
    const resetAt = Date.parse(limit?.resetAt ?? "");
    const reset = Number.isFinite(resetAt) ? resetAt : null;
    const exhausted = limit?.remaining === 0 && reset !== null && reset > now();
    await answered(exhausted ? reset : null, {
      remaining: limit?.remaining ?? null,
      resetAt: reset,
    });
    const first = errors[0];
    if (first !== undefined)
      return faulted({
        kind: "graphql",
        type: first.type,
        path: first.path.map(String),
        why: first.message ?? "an error without a message",
      });
    if (data === null) return faulted({ kind: "decode", why: "no data" });
    return { kind: "read", value: data };
  };

  const rest = async (
    method: Method,
    path: string,
    body: Json | null,
  ): Promise<Read<Json>> => {
    const sent = await send(method, `${REST}${path}`, body);
    if (sent.kind === "fault") return sent;
    shared.spent += 1;
    await answered(null, null);
    return sent;
  };

  const restText = async (path: string): Promise<Read<string>> => {
    const sent = await sendRaw("GET", `${REST}${path}`, null, "asks again");
    if (sent.kind === "fault") return sent;
    shared.spent += 1;
    await answered(null, null);
    return { kind: "read", value: decoder.decode(sent.value) };
  };

  const cancelledBy = (signal: AbortSignal): Client =>
    clientOver(
      {
        world: reach.world,
        store: reach.store,
        signal: AbortSignal.any([reach.signal, signal]),
      },
      shared,
    );

  const bounded = async <T>(
    kind: "read" | "write",
    ms: number,
    work: (bounded: Client) => Promise<Read<T>>,
  ): Promise<Read<T>> => {
    const stall = new AbortController();
    const expired = Promise.withResolvers<Read<T>>();
    const timer = reach.world.clock.setTimeout(() => {
      stall.abort();
      expired.resolve(faulted({ kind: "timeout" }));
    }, ms);
    try {
      // A write might already have landed. Only a read can abandon its reply.
      const request = work(cancelledBy(stall.signal));
      const result = await (kind === "read"
        ? Promise.race([request, expired.promise])
        : request);
      if (
        kind === "write" &&
        (result.kind === "read" || result.fault.kind !== "cancelled")
      )
        return result;
      if (reach.signal.aborted) return faulted({ kind: "cancelled" });
      return stall.signal.aborted ? faulted({ kind: "timeout" }) : result;
    } finally {
      reach.world.clock.clearTimeout(timer);
    }
  };

  const within = <T>(
    ms: number,
    read: (client: Client) => Promise<Read<T>>,
  ): Promise<Read<T>> => bounded("read", ms, read);

  const once = (
    write: (client: Client) => Promise<Read<Json>>,
  ): Promise<Read<Json>> => bounded("write", WRITE_STALL_MS, write);

  const tried = async (
    write: (within: Client) => Promise<Read<Json>>,
    again: Again,
    tries: number,
  ): Promise<Read<Json>> => {
    const sent = await once(write);
    if (sent.kind === "read" || !writeSentAgainAfter(sent.fault)) return sent;
    const spent = tries >= WRITE_TRIES;
    const gaveUp = faulted<Json>({ kind: "tried", tries, last: sent.fault });
    if (again.kind === "safe" && spent) return gaveUp;
    if ((await pause(reach, FIRST_PAUSE_MS * 2 ** (tries - 1))) === "cancelled")
      return faulted({ kind: "cancelled" });
    if (again.kind === "safe") return tried(write, again, tries + 1);
    const landed = await again.landed();
    if (landed.kind === "fault") return sent;
    if (landed.value !== null) return { kind: "read", value: landed.value };
    return spent ? gaveUp : tried(write, again, tries + 1);
  };

  return {
    graphql,
    rest,
    restText,
    graphqlWrite: (mutation, variables, again) =>
      tried((within) => within.graphql(mutation, variables), again, 1),
    restWrite: (method, path, body, again) =>
      tried((within) => within.rest(method, path, body), again, 1),
    cancelledBy,
    within,
    spent: () => shared.spent,
    signInRefused: () => shared.signInRefused,
  };
};

export const client = (reach: Reach): Client =>
  clientOver(reach, {
    spent: 0,
    signInRefused: false,
    signIn: null,
    ask: (refused) => machineSignIn(reach.world, reach.signal, refused),
  });
