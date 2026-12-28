import type {
  SignInAccount,
  SignInCode,
  SignInPage,
  SignInStanding,
  SignInStarted,
  SignInStatus,
  SignInUnderWay,
} from "../../../../packages/protocol/src/index";
import type { Vars } from "../../../../packages/programs/src/environment";
import type { SignIn } from "../../../../packages/programs/src/index";
import type {
  Clock,
  Exit,
  Piped,
  Processes,
  SpawnFault,
} from "../../../../packages/world/src/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import type { Report } from "../scope/task";

export const SIGN_IN_DEADLINE_MS = 10 * 60_000;
export const START_OVER_MS = 20_000;
export const OFFER_WITHIN_MS = 30_000;
export const QUESTION_SETTLES_MS = 1_000;
export const LOOPBACK_SETTLES_MS = 3_000;
export const FORGET_AFTER_MS = 10 * 60_000;

export const SIGN_IN_ENDED =
  "That sign-in has ended: press Start over for a new one.";
export const STILL_CHECKING =
  "This sign-in is still checking its first code: press Start over for a new page.";
export const REPLACED = "A newer sign-in replaced this one.";
export const CANCELLED = "The sign-in was cancelled.";

const OUTPUT_LIMIT = 64 * 1024;
const LAST_LINES = 5;
const CODE_AT_MOST = 4096;
const QUESTION_AT_MOST = 1000;
const PART_AT_LEAST = 8;
const MERGED = 'exec "$0" "$@" 2>&1';
const ADDRESS = /https?:\/\/[^\s"'<>]+/g;
const USER_CODE = /\b[A-Z0-9]{4,}-[A-Z0-9]{4,}\b/;
const TERMINAL_CONTROL =
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g;
const SPACES = /[\t\v\f\u0085\u2028\u2029]/g;
const UNSEEN = /[\p{Cc}\p{Cf}]/gu;
const REJECTION =
  /\b(?:invalid|expired|error|failed|denied|rejected|not accepted|unauthori[sz]ed)\b/i;
const YES_OR_NO = /[([]\s*(y|yes)\s*\/\s*(?:n|no)\s*[)\]]\s*[?:]?$/i;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const WORD = /[A-Za-z0-9_-]+/g;
const TOKEN = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{24,}(?![A-Za-z0-9_-])/g;
const AFTER_NAME = /\b(code|token|key)=\S+/gi;
const BEARER = /\bBearer\s+\S+/gi;
const REDACTION = "•••";

export type Signing<A> =
  | { readonly kind: "answered"; readonly value: A }
  | { readonly kind: "refused"; readonly why: string };

export type SignInPages =
  | { readonly kind: "any" }
  | { readonly kind: "on"; readonly hosts: readonly string[] };

export type SignInPlan = {
  readonly program: string;
  readonly shown: string;
  readonly account: SignInAccount;
  readonly executable: string;
  readonly signIn: SignIn;
  readonly env: Vars;
  readonly slot: string;
  readonly pages: SignInPages;
  readonly signedIn: () => Promise<void>;
};

/** Which sign-ins under way to read: those of a program in every slot, or those of one slot alone. */
export type UnderWayOf =
  | { readonly kind: "program"; readonly program: string }
  | { readonly kind: "slot"; readonly slot: string };

/** A yes or no the program waits for before it offers its page, in its own words. */
export type SignInQuestion = { readonly key: string; readonly asks: string };

export type SignInNext = SignInStarted | SignInQuestion;

export type SignIns = {
  begin(plan: SignInPlan): Promise<Signing<SignInStarted>>;
  /** Begins a sign-in whose program may ask the person yes or no first. */
  beginAsking(plan: SignInPlan): Promise<Signing<SignInNext>>;
  /** Tells the program yes to the question last given, and gives what comes next. */
  sayYes(key: string): Promise<Signing<SignInNext>>;
  complete(key: string, code: string): Promise<Signing<SignInStanding>>;
  status(key: string): Signing<SignInStanding>;
  cancel(key: string): Promise<Signing<SignInStanding>>;
  underWay(of: UnderWayOf): readonly SignInUnderWay[];
  settled(key: string): Promise<SignInStatus> | null;
};

export type SignInsOptions = {
  readonly processes: Pick<Processes, "pipe">;
  readonly clock: Pick<Clock, "setTimeout" | "clearTimeout">;
  readonly scope: DaemonScope;
  readonly report: Report;
  readonly key: () => string;
  readonly home: string | null;
};

export type Hiding = { readonly code: string; readonly home: string | null };

type Offer = { readonly page: SignInPage; readonly code: SignInCode };

type Run = {
  readonly program: string;
  readonly slot: string;
  readonly shown: string;
  readonly account: SignInAccount;
  readonly device: boolean;
  standing: SignInStanding;
  started: SignInStarted | null;
  readonly offered: Promise<Offer | null>;
  readonly settled: Promise<SignInStatus>;
  asked(): Promise<SignInQuestion>;
  sayYes(): Promise<void>;
  said(): readonly string[];
  answer(code: string): Promise<void>;
  stop(why: string): Promise<SignInStatus>;
};

const answered = <A>(value: A): Signing<A> => ({ kind: "answered", value });

const refusedWith = <A>(why: string): Signing<A> => ({ kind: "refused", why });

const ended = (status: SignInStatus): boolean =>
  status.kind === "signedIn" || status.kind === "failed";

/** A line as a terminal leaves it: what a carriage return went back over is gone, and nothing unseen is left. */
const lineOf = (raw: string): string =>
  raw
    .replace(TERMINAL_CONTROL, "")
    .replace(/\r+$/, "")
    .replace(/^.*\r/s, "")
    .replace(SPACES, " ")
    .replace(UNSEEN, "")
    .trim();

const partsHidden = (text: string, code: string): string =>
  code === ""
    ? text
    : text.replace(WORD, (word) =>
        word.length >= PART_AT_LEAST && code.includes(word) ? REDACTION : word,
      );

export const hidden = (text: string, known: Hiding): string => {
  const homeShown =
    known.home === null || known.home === ""
      ? text
      : text.split(known.home).join("~");
  const codeHidden =
    known.code === "" ? homeShown : homeShown.split(known.code).join(REDACTION);
  return partsHidden(codeHidden, known.code)
    .replace(AFTER_NAME, `$1=${REDACTION}`)
    .replace(BEARER, `Bearer ${REDACTION}`)
    .replace(TOKEN, REDACTION);
};

const withLines = (sentence: string, lines: readonly string[]): string =>
  lines.length === 0
    ? sentence
    : `${sentence} It printed: ${lines.join(" · ")}`;

const pointsHome = (address: string): boolean => {
  const parsed = URL.parse(address);
  return parsed !== null && LOOPBACK.has(parsed.hostname);
};

const leadsToLoopback = (address: string): boolean => {
  const parsed = URL.parse(address);
  return (
    parsed !== null &&
    (pointsHome(address) || [...parsed.searchParams.values()].some(pointsHome))
  );
};

const shownCode = (lines: readonly string[]): string | null => {
  const found =
    lines
      .map((line) => USER_CODE.exec(line.replace(ADDRESS, "")))
      .find((match) => match !== null) ?? null;
  return found === null ? null : found[0];
};

const allowedOn =
  (hosts: readonly string[]) =>
  (address: string): boolean => {
    const parsed = URL.parse(address);
    return (
      parsed !== null &&
      parsed.protocol === "https:" &&
      hosts.includes(parsed.hostname)
    );
  };

const offerIn = (
  lines: readonly string[],
  device: boolean,
  pages: SignInPages,
  loopbackSettled: boolean,
  said: () => readonly string[],
): Offer | null => {
  const printed = lines.flatMap((line) => line.match(ADDRESS) ?? []);
  const addresses =
    pages.kind === "any" ? printed : printed.filter(allowedOn(pages.hosts));
  const shown = device ? shownCode(lines) : null;
  if (device && shown === null) return null;
  const code: SignInCode =
    shown === null ? { kind: "asked" } : { kind: "shown", code: shown };
  const open = addresses.find((address) => !leadsToLoopback(address));
  if (open !== undefined)
    return { page: { kind: "anywhere", url: open }, code };
  const local = addresses[0];
  if (local === undefined || !loopbackSettled) return null;
  return { page: { kind: "onItsMachine", url: local, said: said() }, code };
};

const faultWords = (fault: SpawnFault): string => {
  if (fault.kind === "not-found")
    return "it is not where this machine's list of programs says";
  if (fault.kind === "denied") return "this machine does not let it run";
  return "it could not be started";
};

export const signIns = (options: SignInsOptions): SignIns => {
  const { processes, clock, report } = options;
  const runs = new Map<string, Run>();
  const pending = new Map<string, string>();
  const forgetting = new Set<unknown>();
  options.scope.own(async () =>
    forgetting.forEach((timer) => clock.clearTimeout(timer)),
  );

  const forgetLater = (key: string, run: Run): void => {
    const timer = clock.setTimeout(() => {
      forgetting.delete(timer);
      if (runs.get(key) === run) runs.delete(key);
    }, FORGET_AFTER_MS);
    forgetting.add(timer);
  };

  const started = (plan: SignInPlan, piped: Piped, key: string): Run => {
    const work = options.scope.child(null);
    const lines: string[] = [];
    let partial = "";
    let size = 0;
    let since = 0;
    let afterCode: number | null = null;
    let code = "";
    let rejected = false;
    let stopped: string | null = null;
    let loopbackSettled = false;
    let loopbackTimer: unknown = null;
    let offeredYet = false;
    let quietTimer: unknown = null;
    let askedFrom = 0;
    let passedOn: string | null = null;
    let question = Promise.withResolvers<SignInQuestion>();
    const offer = Promise.withResolvers<Offer | null>();
    const startOver = Promise.withResolvers<void>();
    const shown = (from: number): readonly string[] =>
      [...lines.slice(from), lineOf(partial)]
        .filter((line) => line !== "")
        .map((line) => hidden(line, { code, home: options.home }))
        .slice(-LAST_LINES);
    const kill = (): Promise<Exit> => piped.group.kill();
    const killed = (why: string): void => {
      void kill().catch((error: unknown) =>
        report(
          `the ${plan.program} sign-in could not be stopped after ${why}`,
          error,
        ),
      );
    };
    const flushed = (): void => {
      if (lineOf(partial) !== "") lines.push(lineOf(partial));
      partial = "";
    };
    const waitForLoopback = (): void => {
      if (
        loopbackTimer !== null ||
        !lines.some((line) => (line.match(ADDRESS) ?? []).some(leadsToLoopback))
      )
        return;
      loopbackTimer = clock.setTimeout(() => {
        loopbackSettled = true;
        offerHeard();
      }, LOOPBACK_SETTLES_MS);
    };
    const offerHeard = (): void => {
      if (offeredYet) return;
      const found = offerIn(
        lines,
        plan.signIn.device,
        plan.pages,
        loopbackSettled,
        () => shown(0),
      );
      if (found === null) return waitForLoopback();
      offeredYet = true;
      since = lines.length;
      offer.resolve(found);
    };
    const questionNow = (): { asks: string; yes: string } | null => {
      const yes = YES_OR_NO.exec(lineOf(partial))?.[1];
      if (yes === undefined || offeredYet) return null;
      const asks = hidden(
        [...lines.slice(askedFrom), lineOf(partial)].join("\n"),
        { code, home: options.home },
      );
      return {
        asks:
          asks.length <= QUESTION_AT_MOST
            ? asks
            : `…${asks.slice(-QUESTION_AT_MOST)}`,
        yes: yes.toLowerCase(),
      };
    };
    const askOnceQuiet = (): void => {
      if (quietTimer !== null) clock.clearTimeout(quietTimer);
      quietTimer = clock.setTimeout(() => {
        const now = questionNow();
        if (now === null || passedOn !== null) return;
        passedOn = now.asks;
        question.resolve({ key, asks: now.asks });
      }, QUESTION_SETTLES_MS);
    };
    const typed = (words: string): Promise<void> =>
      piped.input.write(new TextEncoder().encode(`${words}\n`));
    const heard = (text: string): void => {
      const parts = (partial + text).split("\n");
      partial = parts.pop() ?? "";
      lines.push(...parts.map(lineOf).filter((line) => line !== ""));
      offerHeard();
      if (questionNow() !== null) askOnceQuiet();
      if (afterCode === null || rejected) return;
      rejected = lines.slice(afterCode).some((line) => REJECTION.test(line));
      if (rejected) killed("its code was refused");
    };
    const read = async (): Promise<void> => {
      const decoder = new TextDecoder();
      const reader = piped.output.getReader();
      for (
        let chunk = await reader.read();
        !chunk.done;
        chunk = await reader.read()
      ) {
        size += chunk.value.length;
        if (size <= OUTPUT_LIMIT)
          heard(decoder.decode(chunk.value, { stream: true }));
      }
    };
    const drained = read().catch((error: unknown) =>
      report(`the ${plan.program} sign-in's output could not be read`, error),
    );
    const deadline = clock.setTimeout(() => {
      stopped ??=
        "The sign-in ran out of time. Press Start over for a new page.";
      killed("its deadline");
    }, SIGN_IN_DEADLINE_MS);
    work.own(async () => {
      stopped ??= "Tend stopped before the sign-in finished.";
      await kill();
    });
    const verdictOf = (exit: Exit): SignInStatus => {
      flushed();
      if (exit.kind === "code" && exit.code === 0) return { kind: "signedIn" };
      if (rejected && afterCode !== null)
        return {
          kind: "failed",
          why: "That code was not accepted.",
          said: shown(afterCode),
        };
      if (stopped !== null) return { kind: "failed", why: stopped, said: [] };
      return {
        kind: "failed",
        why: "The sign-in stopped before it finished.",
        said: shown(since),
      };
    };
    const settled = Promise.all([piped.group.wait(), drained]).then(
      async ([exit]) => {
        const verdict = verdictOf(exit);
        if (verdict.kind === "signedIn") await plan.signedIn();
        return verdict;
      },
    );
    const run: Run = {
      program: plan.program,
      slot: plan.slot,
      shown: plan.shown,
      account: plan.account,
      device: plan.signIn.device,
      standing: { step: 0, status: { kind: "waiting" } },
      started: null,
      offered: Promise.race([offer.promise, settled.then(() => null)]),
      settled,
      asked: () => question.promise,
      sayYes: async () => {
        const now = questionNow();
        const seen = passedOn;
        passedOn = null;
        question = Promise.withResolvers();
        if (now === null) return;
        if (now.asks !== seen) return askOnceQuiet();
        flushed();
        askedFrom = lines.length;
        await typed(now.yes).catch((error: unknown) =>
          report(
            `the yes could not be handed to the ${plan.program} sign-in`,
            error,
          ),
        );
      },
      said: () => shown(0),
      answer: async (given) => {
        code = given;
        flushed();
        afterCode = lines.length;
        since = lines.length;
        moved({ kind: "checking", startOver: false });
        clock.setTimeout(() => {
          if (run.standing.status.kind !== "checking") return;
          moved({ kind: "checking", startOver: true });
          startOver.resolve();
        }, START_OVER_MS);
        await typed(given)
          .then(() => piped.input.close())
          .catch((error: unknown) =>
            report(
              `the code could not be handed to the ${plan.program} sign-in`,
              error,
            ),
          );
        await Promise.race([settled, startOver.promise]);
      },
      stop: async (why) => {
        stopped ??= why;
        await kill();
        return settled;
      },
    };
    const moved = (status: SignInStatus): void => {
      run.standing = { step: run.standing.step + 1, status };
    };
    void settled
      .then((status) => {
        moved(status);
        clock.clearTimeout(deadline);
        if (loopbackTimer !== null) clock.clearTimeout(loopbackTimer);
        if (quietTimer !== null) clock.clearTimeout(quietTimer);
        if (pending.get(plan.slot) === key) pending.delete(plan.slot);
        forgetLater(key, run);
        return work.close();
      })
      .catch((error: unknown) =>
        report(`the ${plan.program} sign-in did not close cleanly`, error),
      );
    return run;
  };

  const told = (key: string, run: Run): Signing<SignInStanding> => {
    if (ended(run.standing.status)) runs.delete(key);
    return answered(run.standing);
  };

  const withinTime = <A>(heard: Promise<A>): Promise<A | "late"> => {
    const late = Promise.withResolvers<"late">();
    const timer = clock.setTimeout(() => late.resolve("late"), OFFER_WITHIN_MS);
    return Promise.race([heard, late.promise]).finally(() =>
      clock.clearTimeout(timer),
    );
  };

  const launched = async (
    plan: SignInPlan,
  ): Promise<Signing<{ readonly key: string; readonly run: Run }>> => {
    if (!options.scope.accepting)
      return refusedWith("Tend is stopping, so no sign-in can start.");
    const before = runs.get(pending.get(plan.slot) ?? "");
    if (before !== undefined) await before.stop(REPLACED);
    const opened = await processes.pipe({
      program: "/bin/sh",
      args: ["-c", MERGED, plan.executable, ...plan.signIn.login],
      cwd: "/",
      env: [...new Map([...plan.env, ...plan.signIn.logsOff])],
      stdin: new Uint8Array(),
    });
    if (opened.kind !== "started")
      return refusedWith(
        `The sign-in could not be started on this machine: ${faultWords(opened)}.`,
      );
    const key = options.key();
    const run = started(plan, opened.piped, key);
    runs.set(key, run);
    pending.set(plan.slot, key);
    return answered({ key, run });
  };

  const paged = async (
    key: string,
    run: Run,
    offer: Offer | null | "late",
  ): Promise<Signing<SignInStarted>> => {
    if (offer === "late") {
      const late = `No sign-in page was offered within ${OFFER_WITHIN_MS / 1000} seconds.`;
      const said = run.said();
      await run.stop(late);
      runs.delete(key);
      return refusedWith(withLines(late, said));
    }
    if (offer === null) {
      const status = await run.settled;
      runs.delete(key);
      return refusedWith(
        status.kind === "failed"
          ? withLines(status.why, status.said)
          : "The sign-in ended without offering a sign-in page.",
      );
    }
    run.started = { key, page: offer.page, code: offer.code };
    return answered(run.started);
  };

  const next = async (key: string, run: Run): Promise<Signing<SignInNext>> => {
    const heard = await withinTime(Promise.race([run.offered, run.asked()]));
    return heard !== null && heard !== "late" && "asks" in heard
      ? answered(heard)
      : paged(key, run, heard);
  };

  const begin = async (plan: SignInPlan): Promise<Signing<SignInStarted>> => {
    const opened = await launched(plan);
    if (opened.kind === "refused") return opened;
    const { key, run } = opened.value;
    return paged(key, run, await withinTime(run.offered));
  };

  const beginAsking = async (
    plan: SignInPlan,
  ): Promise<Signing<SignInNext>> => {
    const opened = await launched(plan);
    return opened.kind === "refused"
      ? opened
      : next(opened.value.key, opened.value.run);
  };

  const sayYes = async (key: string): Promise<Signing<SignInNext>> => {
    const run = runs.get(key);
    if (run === undefined || ended(run.standing.status))
      return refusedWith(SIGN_IN_ENDED);
    await run.sayYes();
    return next(key, run);
  };

  const complete = async (
    key: string,
    code: string,
  ): Promise<Signing<SignInStanding>> => {
    const run = runs.get(key);
    if (run === undefined || ended(run.standing.status))
      return refusedWith(SIGN_IN_ENDED);
    if (run.device)
      return refusedWith(
        `${run.shown} finishes this sign-in on its own once the code is entered on its page.`,
      );
    if (run.standing.status.kind === "checking")
      return refusedWith(STILL_CHECKING);
    const trimmed = code.trim();
    if (trimmed === "" || trimmed.length > CODE_AT_MOST)
      return refusedWith("Paste the code the sign-in page shows.");
    await run.answer(trimmed);
    return told(key, run);
  };

  const status = (key: string): Signing<SignInStanding> => {
    const run = runs.get(key);
    return run === undefined ? refusedWith(SIGN_IN_ENDED) : told(key, run);
  };

  const cancel = async (key: string): Promise<Signing<SignInStanding>> => {
    const run = runs.get(key);
    if (run === undefined) return refusedWith(SIGN_IN_ENDED);
    if (!ended(run.standing.status)) await run.stop(CANCELLED);
    return told(key, run);
  };

  const isOf = (run: Run, of: UnderWayOf): boolean =>
    of.kind === "program" ? run.program === of.program : run.slot === of.slot;

  const underWay = (of: UnderWayOf): readonly SignInUnderWay[] =>
    [...runs.values()].flatMap((run) =>
      !isOf(run, of) || run.started === null || ended(run.standing.status)
        ? []
        : [
            {
              account: run.account,
              started: run.started,
              standing: run.standing,
            },
          ],
    );

  return {
    begin,
    beginAsking,
    sayYes,
    complete,
    status,
    cancel,
    underWay,
    settled: (key) => runs.get(key)?.settled ?? null,
  };
};
