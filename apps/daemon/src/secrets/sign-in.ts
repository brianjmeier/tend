import {
  closest,
  type Answer,
  type ProgramSignIn,
  type SignInStatus,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { SignInCure } from "../../../../packages/pipe/src/index";
import { CLOUD_SIGN_IN } from "../../../../packages/pipe/src/ssh";
import type { Vars } from "../../../../packages/programs/src/environment";
import { refused } from "../../../../packages/tend/src/answers";
import { derivedToolkit } from "../../../../packages/tend/src/derived";
import { asItsTendy, type Tend } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { stampOf, type Clock } from "../../../../packages/world/src/index";
import type { Asks, SignInTold } from "../asks/index";
import type { SignIns } from "../models/sign-in";
import type { DaemonScope } from "../scope/daemon-runtime";
import type { Report } from "../scope/task";

export const SIGN_IN_ANSWER_WITHIN_MS = 5 * 60_000;

export const PROGRAMS_SIGNED_IN: readonly SignInCure[] = [CLOUD_SIGN_IN];

export const CODE_QUESTION = "The code the sign-in page gives you";

export const signedInWords = (program: string): string =>
  `${program} is signed in on this machine.`;

export const refusedWords = (program: string, why: string): string =>
  `${program} refused the sign-in: ${why}`;

export const expiredWords = (program: string): string =>
  `The sign-in to ${program} expired: it did not finish within ${SIGN_IN_ANSWER_WITHIN_MS / 60_000} minutes, so it was stopped. Ask again when the person can sign in.`;

const SIGN_IN_ENDED = "That sign-in has ended.";

const BY_A_TENDY = {
  byToolkit:
    "secrets.signIn is a Tendy's, to ask the person to sign in to a program on its machine",
  undrawn:
    "a press asks the person to sign in only as the Tendy that drew it, and no Tendy drew this one",
};

export type ProgramSignIns = {
  ask(tendy: TendyId, asked: ProgramSignIn): Promise<Answer>;
  typed(key: string, code: string): Promise<SignInTold>;
  ended(key: string): Promise<void>;
};

export type ProgramSignInsOptions = {
  readonly signing: Pick<SignIns, "begin" | "complete" | "cancel" | "settled">;
  readonly asks: () => Pick<Asks, "raiseSignIn" | "endSignIn">;
  readonly programs: readonly SignInCure[];
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  /** How long past the card's time a code the person typed may still finish its exchange. */
  readonly exchangeGraceMs: number;
  readonly scope: DaemonScope;
  readonly env: () => Vars;
  readonly report: Report;
};

type Waiting = {
  readonly program: string;
  readonly settled: Promise<SignInStatus>;
  readonly due: Promise<"due">;
  readonly timer: unknown;
  stage: "waiting" | "typed" | "ended";
};

const oneLine = (words: string): string => words.replace(/\s+/g, " ").trim();

const wordsOf = (program: string, status: SignInStatus): string => {
  if (status.kind === "signedIn") return signedInWords(program);
  return refusedWords(
    program,
    status.kind === "failed"
      ? status.why
      : "The sign-in stopped before it finished.",
  );
};

export const programSignIns = (
  options: ProgramSignInsOptions,
): ProgramSignIns => {
  const { signing, clock, report } = options;
  const waiting = new Map<string, Waiting>();
  const graces = new Set<unknown>();
  options.scope.own(async () => {
    waiting.forEach((one) => clock.clearTimeout(one.timer));
    graces.forEach((timer) => clock.clearTimeout(timer));
  });

  const graceAfter = (due: Promise<"due">): Promise<"due"> =>
    due.then(
      () =>
        new Promise<"due">((resolve) => {
          const timer = clock.setTimeout(() => {
            graces.delete(timer);
            resolve("due");
          }, options.exchangeGraceMs);
          graces.add(timer);
        }),
    );

  const told = (key: string, words: string): Promise<void> => {
    const one = waiting.get(key);
    if (one === undefined || one.stage !== "waiting") return Promise.resolve();
    one.stage = "ended";
    return options.asks().endSignIn(key, words);
  };

  const ended = async (key: string): Promise<void> => {
    const one = waiting.get(key);
    if (one !== undefined && one.stage === "waiting") one.stage = "ended";
    await signing.cancel(key);
  };

  const ask = async (tendy: TendyId, asked: ProgramSignIn): Promise<Answer> => {
    const named = asked.program.trim();
    const cure = options.programs.find((one) => one.executable === named);
    const names = options.programs.map((one) => one.executable);
    if (cure === undefined)
      return refused(
        { kind: "unknown", closest: closest(named, names) },
        `Tend signs in no program called ${JSON.stringify(named)}: it signs in ${names.join(", ")}`,
      );
    const why = oneLine(asked.why);
    if (why === "")
      return refused(
        "invalid",
        `say why you need ${cure.executable} signed in, so the person can judge it, and nothing was asked`,
      );
    const begun = await signing.begin({
      program: cure.executable,
      shown: cure.shown,
      account: { kind: "own" },
      executable: cure.executable,
      signIn: cure.signIn,
      env: options.env(),
      slot: `${tendy} ${cure.executable}`,
      pages: { kind: "on", hosts: cure.pages },
      signedIn: async () => {},
    });
    if (begun.kind === "refused")
      return refused("unreachable", refusedWords(cure.executable, begun.why));
    const { key, page } = begun.value;
    const settled = signing.settled(key);
    if (settled === null || page.kind !== "anywhere") {
      await signing.cancel(key);
      return refused(
        "unreachable",
        refusedWords(
          cure.executable,
          "it offered no sign-in page the person can open",
        ),
      );
    }
    const raised = await options.asks().raiseSignIn(tendy, {
      context: `Sign in to ${cure.shown}: ${why}`,
      url: page.url,
      question: CODE_QUESTION,
      key,
      answerBy: stampOf(clock.now() + SIGN_IN_ANSWER_WITHIN_MS),
      waitsFor: `the person to sign in to ${cure.shown}`,
    });
    if (raised.kind === "refused") {
      await signing.cancel(key);
      return raised;
    }
    const due = Promise.withResolvers<"due">();
    waiting.set(key, {
      program: cure.executable,
      settled,
      due: due.promise,
      timer: clock.setTimeout(() => {
        due.resolve("due");
        void told(key, expiredWords(cure.executable)).catch((error: unknown) =>
          report(
            `the ${cure.executable} sign-in did not expire cleanly`,
            error,
          ),
        );
      }, SIGN_IN_ANSWER_WITHIN_MS),
      stage: "waiting",
    });
    void settled
      .then((status) => {
        const one = waiting.get(key);
        if (one !== undefined) clock.clearTimeout(one.timer);
        return told(key, wordsOf(cure.executable, status));
      })
      .finally(() => waiting.delete(key))
      .catch((error: unknown) =>
        report(`the end of the ${cure.executable} sign-in was not told`, error),
      );
    return raised;
  };

  const typed = async (key: string, code: string): Promise<SignInTold> => {
    const one = waiting.get(key);
    if (one === undefined || one.stage !== "waiting")
      return { kind: "refused", why: SIGN_IN_ENDED };
    one.stage = "typed";
    const late = graceAfter(one.due);
    const handed = await Promise.race([signing.complete(key, code), late]);
    if (handed === "due")
      return { kind: "told", words: expiredWords(one.program) };
    if (handed.kind === "refused") {
      one.stage = "waiting";
      return { kind: "refused", why: handed.why };
    }
    const status = await Promise.race([one.settled, late]);
    return {
      kind: "told",
      words:
        status === "due"
          ? expiredWords(one.program)
          : wordsOf(one.program, status),
    };
  };

  return { ask, typed, ended };
};

export const signInToolkit = (signing: () => ProgramSignIns): Toolkit =>
  derivedToolkit(
    "secrets.signIn",
    "Secrets",
    "gardenHead",
    (tend: Tend, asked: ProgramSignIn) =>
      asItsTendy(tend, BY_A_TENDY, null, async (by) =>
        by.kind === "tendy"
          ? signing().ask(by.tendy, asked)
          : refused("denied", BY_A_TENDY.byToolkit),
      ),
  );
