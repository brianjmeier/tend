import {
  decodedOr,
  decodeWith,
  isRecord,
  json,
  list,
  text,
  thrownWords,
  whole,
  type Answer,
  type Decoder,
  type Json,
  type Tend,
  type World,
} from "tend";

import {
  GRAPHQL_ALLOWANCE,
  loginOf,
  REST_ALLOWANCE,
  restingNow,
  type Allowance,
  type Allowances,
  type Asking,
  type Login,
  type Rest,
  type Window,
} from "./allowance";
import { absentOr, shape } from "./facts";
import {
  forgetSignIn,
  signInNow,
  type SignIn,
  type SignInAsk,
} from "./sign-in";

export type Method = Parameters<World["http"]["send"]>[0]["method"];

type HttpAnswer = Awaited<ReturnType<World["http"]["send"]>>;

type Response = Extract<HttpAnswer, { readonly kind: "response" }>;

const GRAPHQL = "https://api.github.com/graphql";
const REST = "https://api.github.com";

export const WRITE_STALL_MS = 12_000;
export const WRITE_TRIES = 3;
export const FIRST_PAUSE_MS = 2_000;

export type Fault =
  | { readonly kind: "no-sign-in" }
  | { readonly kind: "sign-in-refused"; readonly status: number }
  | ({ readonly kind: "resting" } & Rest)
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

/** Whether Tend acts by its own clock: a listener that ships with it, or one a Tendy wrote. */
export const byClock = ({ madeBy }: Pick<Tend, "madeBy">): boolean =>
  madeBy.kind === "listener" || madeBy.kind === "written";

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

export type Reach = Pick<Tend, "world" | "signal">;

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
  login(): Promise<Read<Login>>;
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
      return `${fault.why}, resting until ${fault.until}`;
    case "unreachable":
      return `GitHub could not be reached: ${fault.why}`;
    case "timeout":
      return "GitHub did not answer in time";
    case "cancelled":
      return "the call was cancelled before GitHub answered";
    case "tried":
      return `${faultWords(fault.last)}, ${fault.tries} times`;
    case "status":
      if ([301, 302, 303, 307, 308].includes(fault.status))
        return `GitHub returned a redirect (HTTP ${fault.status}). Check the target before trying again.`;
      return `GitHub answered HTTP ${fault.status}`;
    case "decode":
      return `GitHub's answer could not be read: ${fault.why}`;
    case "graphql":
      return `GitHub refused the query: ${fault.why}`;
  }
};

export const isSignInFault = (fault: Fault): boolean =>
  fault.kind === "no-sign-in" || fault.kind === "sign-in-refused";

const restingOf = (fault: Fault): string | null => {
  if (fault.kind === "resting") return fault.until;
  if (fault.kind === "tried") return restingOf(fault.last);
  return null;
};

/** What a fault is to whoever asked: a rest says until when, a missing sign-in is for a person, and anything else may pass. */
export type FaultRefusing = "invalid" | "unreachable" | Resting;

export type Resting = { readonly kind: "resting"; readonly until: string };

export const refusingOf = (fault: Fault): FaultRefusing => {
  const until = restingOf(fault);
  if (until !== null) return { kind: "resting", until };
  return isSignInFault(fault) ? "invalid" : "unreachable";
};

/** A refusal that may be gone at the next try with nobody doing anything: GitHub was not reached, or rests. */
export const mayPass = (answer: Answer): boolean =>
  answer.kind === "refused" &&
  (answer.refusal.kind.kind === "unreachable" ||
    answer.refusal.kind.kind === "resting");

/** What a look that met several troubles is refused as: a rest while GitHub rests, since that is what holds it. */
export const lookRefusing = (
  tend: Pick<Tend, "world">,
  asking: Asking,
): "unreachable" | Resting => {
  const rest = restingNow(tend.world, asking);
  return rest === null ? "unreachable" : { kind: "resting", until: rest.until };
};

// GitHub's documents say the first, and its answers the second.
const SPENT_TYPES: readonly string[] = ["RATE_LIMITED", "RATE_LIMIT"];

export const PASSING_ERROR_TYPES: readonly string[] = [
  ...SPENT_TYPES,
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

const header = (answer: Response, name: string): string | null =>
  answer.headers.find(([each]) => each.toLowerCase() === name)?.[1].trim() ??
  null;

const seconds = (value: string | null): number | null =>
  value !== null && /^\d+$/.test(value) ? Number(value) : null;

type Seen = {
  readonly of: Allowance;
  readonly window: Window | null;
  readonly retryAfter: number | null;
};

const seenIn = (answer: Response, of: Allowance): Seen => {
  const remaining = seconds(header(answer, "x-ratelimit-remaining"));
  const resetAt = seconds(header(answer, "x-ratelimit-reset"));
  return {
    of: header(answer, "x-ratelimit-resource") ?? of,
    window:
      remaining === null || resetAt === null
        ? null
        : { remaining, resetAt: resetAt * 1_000 },
    retryAfter: seconds(header(answer, "retry-after")),
  };
};

// What GitHub asks to wait holds every call, whatever else it says.
const spentRest = (
  allowances: Allowances,
  { of, window, retryAfter }: Seen,
  now: number,
): Rest =>
  retryAfter === null
    ? allowances.spent(of, window, now)
    : allowances.slowed(now + retryAfter * 1_000, now);

const refusedBy = (
  { allowances }: Login,
  answer: Response,
  seen: Seen,
  now: number,
): Rest | null => {
  const { retryAfter } = seen;
  const exhausted = seen.window?.remaining === 0;
  const refused =
    answer.status === 429 ||
    (answer.status === 403 && retryAfter !== null) ||
    (exhausted &&
      answer.status >= 400 &&
      answer.status < 500 &&
      answer.status !== 401);
  if (!refused) return null;
  return exhausted || retryAfter !== null
    ? spentRest(allowances, seen, now)
    : allowances.slowed(null, now);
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

const stringsIn = (body: Json | null): readonly string[] =>
  isRecord(body) && isRecord(body.variables)
    ? Object.values(body.variables).filter((one) => typeof one === "string")
    : [];

const isWrite = (method: Method, url: string, body: Json | null): boolean => {
  if (method === "GET") return false;
  // Only recognized GraphQL queries can refresh or follow a redirect.
  // A mutation can have leading comments or fragment definitions.
  if (url !== GRAPHQL || !isRecord(body) || typeof body.query !== "string")
    return true;
  return (
    !/^(?:query\b|\{)/.test(body.query.trimStart()) ||
    /\bmutation\b/.test(body.query)
  );
};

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
  // A preflight may refresh before it learns anything about the viewer.
  // The first successful page binds later pages, the write and readback.
  identity: "read" | "preflight" | "pinned";
  /** Whom this client reads and writes as, from its first call to its last. */
  signIn: Promise<SignIn> | null;
  readonly asks: SignInAsk;
};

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

type Answered = {
  readonly login: Login;
  readonly seen: Seen;
  readonly body: Uint8Array;
};

type AnsweredJson = Omit<Answered, "body"> & { readonly value: Json };

const rested = <T>(rest: Rest): Read<T> =>
  faulted({ kind: "resting", ...rest });

const clientOver = (reach: Reach, shared: Shared, asking: Asking): Client => {
  const now = (): number => reach.world.clock.now();

  const signedInAs = async (
    refusedToken: string | null,
  ): Promise<Read<{ readonly login: Login; readonly token: string }>> => {
    if (reach.signal.aborted) return faulted({ kind: "cancelled" });
    if (shared.signInRefused)
      return faulted({ kind: "sign-in-refused", status: 401 });
    const asked =
      refusedToken === null && shared.signIn !== null
        ? shared.signIn
        : signInNow(reach.world, refusedToken, shared.asks);
    shared.signIn = asked;
    const signIn = await asked;
    if (signIn.kind !== "token" && shared.signIn === asked)
      shared.signIn = null;
    if (reach.signal.aborted) return faulted({ kind: "cancelled" });
    if (signIn.kind === "unavailable")
      return faulted({ kind: "unreachable", why: signIn.why });
    if (signIn.kind === "none") return faulted({ kind: "no-sign-in" });
    const { token } = signIn;
    return {
      kind: "read",
      value: { login: loginOf(reach.world, token), token },
    };
  };

  const sendRaw = async (
    method: Method,
    url: string,
    body: Json | null,
    refusedToken: string | null,
  ): Promise<Read<Answered>> => {
    const write = isWrite(method, url, body);
    if (write) shared.identity = "pinned";
    const asked = await signedInAs(refusedToken);
    if (asked.kind === "fault") return asked;
    if (shared.signInRefused)
      return faulted({ kind: "sign-in-refused", status: 401 });
    const { login, token } = asked.value;
    const of = url === GRAPHQL ? GRAPHQL_ALLOWANCE : REST_ALLOWANCE;
    const at = now();
    const rest = login.allowances.rest(of, asking, at);
    if (rest !== null) return rested(rest);
    const request: Parameters<World["http"]["send"]>[0] = {
      method,
      url,
      redirects: shared.identity === "read" ? "follow" : "answer",
      socket: null,
      headers: [
        ["authorization", `bearer ${token}`],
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
    if (write)
      for (const told of login.onWrite) told([url, ...stringsIn(body)]);
    if (reach.signal.aborted) return faulted({ kind: "cancelled" });
    if (answer.kind !== "response")
      return faulted({ kind: "unreachable", why: answer.why });
    const seen = seenIn(answer, of);
    const refused = refusedBy(login, answer, seen, at);
    if (refused !== null) return rested(refused);
    // Retrying as another login could apply the write to someone else's
    // account. A readback between write attempts must keep its login too.
    if (
      answer.status === 401 &&
      (shared.identity === "pinned" || refusedToken !== null)
    ) {
      shared.signInRefused = true;
      forgetSignIn(reach.world);
      return faulted({ kind: "sign-in-refused", status: answer.status });
    }
    if (answer.status === 401) return sendRaw(method, url, body, token);
    if (answer.status < 200 || answer.status >= 300)
      return faulted({
        kind: "status",
        status: answer.status,
        message: messageOf(answer.body),
      });
    if (shared.identity === "preflight") shared.identity = "pinned";
    return { kind: "read", value: { login, seen, body: answer.body } };
  };

  const send = async (
    method: Method,
    url: string,
    body: Json | null,
  ): Promise<Read<AnsweredJson>> => {
    const sent = await sendRaw(method, url, body, null);
    if (sent.kind === "fault") return sent;
    const { login, seen, body: said } = sent.value;
    if (said.length === 0)
      return { kind: "read", value: { login, seen, value: null } };
    try {
      return {
        kind: "read",
        value: {
          login,
          seen,
          value: JSON.parse(decoder.decode(said)) as Json,
        },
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
    const { login, seen, value } = sent.value;
    const read = decodeWith(graphqlAnswer, value);
    if (read.kind === "refused")
      return faulted({ kind: "decode", why: read.why });
    const { data, errors } = read.value;
    // With none left and nothing answered it is the allowance, whatever GitHub calls it.
    const spent =
      errors.some(({ type }) => SPENT_TYPES.includes(type ?? "")) ||
      (data === null && errors.length > 0 && seen.window?.remaining === 0);
    if (spent) return rested(spentRest(login.allowances, seen, now()));
    const limit = decodedOr(spentShape, data, { rateLimit: null }).rateLimit;
    shared.spent += limit?.cost ?? 1;
    const resetAt = Date.parse(limit?.resetAt ?? "");
    const remaining = limit?.remaining ?? null;
    login.allowances.answered(
      seen.of,
      remaining !== null && Number.isFinite(resetAt)
        ? { remaining, resetAt }
        : seen.window,
      now(),
    );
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

  const charged = ({ login, seen }: Pick<Answered, "login" | "seen">): void => {
    shared.spent += 1;
    login.allowances.answered(seen.of, seen.window, now());
  };

  const rest = async (
    method: Method,
    path: string,
    body: Json | null,
  ): Promise<Read<Json>> => {
    const sent = await send(method, `${REST}${path}`, body);
    if (sent.kind === "fault") return sent;
    charged(sent.value);
    return { kind: "read", value: sent.value.value };
  };

  const restText = async (path: string): Promise<Read<string>> => {
    const sent = await sendRaw("GET", `${REST}${path}`, null, null);
    if (sent.kind === "fault") return sent;
    charged(sent.value);
    return { kind: "read", value: decoder.decode(sent.value.body) };
  };

  const cancelledBy = (signal: AbortSignal): Client =>
    clientOver(
      {
        world: reach.world,
        signal: AbortSignal.any([reach.signal, signal]),
      },
      shared,
      asking,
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
    login: async () => {
      const asked = await signedInAs(null);
      return asked.kind === "fault"
        ? asked
        : { kind: "read", value: asked.value.login };
    },
    spent: () => shared.spent,
    signInRefused: () => shared.signInRefused,
  };
};

const clientFor = (
  reach: Reach,
  asking: Asking,
  asks: SignInAsk,
  identity: "read" | "preflight" = "read",
): Client =>
  clientOver(
    reach,
    { spent: 0, signInRefused: false, identity, signIn: null, asks },
    asking,
  );

/** GitHub for what a person or a Tendy asked for, and for every write, as whoever the machine is signed in as now. */
export const client = (reach: Reach): Client =>
  clientFor(reach, "asked", "now");

/** Use one credential for all successful checks and the write they authorize. */
export const preflightClient = (reach: Reach): Client =>
  clientFor(reach, "asked", "now", "preflight");

/** GitHub for what Tend reads by its own clock, with the sign-in kept for it. A look waits before the allowance runs out, so what is asked for still goes through; one that keeps a hold is as good as asked for. */
export const looker = (reach: Reach, asking: Asking): Client =>
  clientFor(reach, asking, "kept");
