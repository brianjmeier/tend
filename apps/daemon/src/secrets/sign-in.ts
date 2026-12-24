import {
  closest,
  type Answer,
  type SignInAsked,
  type SignInStatus,
  type SignInKind,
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

export const signedInWords = (named: string): string =>
  `${named} is signed in on this machine.`;

export const refusedWords = (named: string, why: string): string =>
  `${named} refused the sign-in: ${why}`;

export const expiredWords = (named: string): string =>
  `The sign-in to ${named} expired: it did not finish within ${SIGN_IN_ANSWER_WITHIN_MS / 60_000} minutes, so it was stopped. Ask again when the person can sign in.`;

const SIGN_IN_ENDED = "That sign-in has ended.";

const STOPPED = "The sign-in stopped before it finished.";

const BY_A_TENDY = {
  byToolkit:
    "secrets.signIn is a Tendy's, to ask the person to sign in to a program or an MCP server on its machine",
  undrawn:
    "a press asks the person to sign in only as the Tendy that drew it, and no Tendy drew this one",
};

export type Begun =
  | {
      readonly kind: "begun";
      readonly key: string;
      readonly url: string;
      readonly settled: Promise<SignInStatus>;
      readonly shown: string;
      readonly question: string;
    }
  | { readonly kind: "refused"; readonly why: string };

export type Handed =
  | { readonly kind: "handed" }
  | { readonly kind: "refused"; readonly why: string };

/** One way of signing in: what it can sign in, and the exchange with it. */
export type Signer = {
  readonly called: string;
  names(): readonly string[];
  begin(tendy: TendyId, name: string): Promise<Begun>;
  complete(key: string, code: string): Promise<Handed>;
  cancel(key: string): Promise<void>;
};

export type AskedSignIns = {
  ask(tendy: TendyId, asked: SignInAsked): Promise<Answer>;
  typed(key: string, code: string): Promise<SignInTold>;
  ended(key: string): Promise<void>;
};

export type AskedSignInsOptions = {
  readonly signers: Readonly<Record<SignInKind, Signer>>;
  readonly asks: () => Pick<Asks, "raiseSignIn" | "endSignIn">;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  /** How long past the card's time a code the person typed may still finish its exchange. */
  readonly exchangeGraceMs: number;
  readonly scope: DaemonScope;
  readonly report: Report;
};

type Waiting = {
  readonly named: string;
  readonly signer: Signer;
  readonly settled: Promise<SignInStatus>;
  readonly due: Promise<"due">;
  readonly timer: unknown;
  stage: "waiting" | "typed" | "ended";
};

const oneLine = (words: string): string => words.replace(/\s+/g, " ").trim();

const wordsOf = (named: string, status: SignInStatus): string => {
  if (status.kind === "signedIn") return signedInWords(named);
  return refusedWords(named, status.kind === "failed" ? status.why : STOPPED);
};

export const programSigner = (options: {
  readonly signing: Pick<SignIns, "begin" | "complete" | "cancel" | "settled">;
  readonly programs: readonly SignInCure[];
  readonly env: () => Vars;
}): Signer => {
  const { signing, programs } = options;
  return {
    called: "program",
    names: () => programs.map((one) => one.executable),
    begin: async (tendy, name) => {
      const cure = programs.find((one) => one.executable === name)!;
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
      if (begun.kind === "refused") return begun;
      const { key, page } = begun.value;
      const settled = signing.settled(key);
      if (settled === null || page.kind !== "anywhere") {
        await signing.cancel(key);
        return {
          kind: "refused",
          why: "it offered no sign-in page the person can open",
        };
      }
      return {
        kind: "begun",
        key,
        url: page.url,
        settled,
        shown: cure.shown,
        question: CODE_QUESTION,
      };
    },
    complete: async (key, code) => {
      const handed = await signing.complete(key, code);
      return handed.kind === "refused" ? handed : { kind: "handed" };
    },
    cancel: async (key) => {
      await signing.cancel(key);
    },
  };
};

export const askedSignIns = (options: AskedSignInsOptions): AskedSignIns => {
  const { clock, report } = options;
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
    if (one === undefined) return;
    if (one.stage === "waiting") one.stage = "ended";
    await one.signer.cancel(key);
  };

  const ask = async (tendy: TendyId, asked: SignInAsked): Promise<Answer> => {
    const signer = options.signers[asked.kind];
    const named = asked.name.trim();
    const names = signer.names();
    if (!names.includes(named))
      return refused(
        { kind: "unknown", closest: closest(named, names) },
        `Tend signs in no ${signer.called} called ${JSON.stringify(named)} on this machine: it signs in ${names.length === 0 ? `no ${signer.called}` : names.join(", ")}`,
      );
    const why = oneLine(asked.why);
    if (why === "")
      return refused(
        "invalid",
        `say why you need ${named} signed in, so the person can judge it, and nothing was asked`,
      );
    const begun = await signer.begin(tendy, named);
    if (begun.kind === "refused")
      return refused("unreachable", refusedWords(named, begun.why));
    const { key, settled } = begun;
    const raised = await options.asks().raiseSignIn(tendy, {
      context: `Sign in to ${begun.shown}: ${why}`,
      link: { url: begun.url, opens: asked.opens },
      question: begun.question,
      key,
      answerBy: stampOf(clock.now() + SIGN_IN_ANSWER_WITHIN_MS),
      waitsFor: `the person to sign in to ${begun.shown}`,
    });
    if (raised.kind === "refused") {
      await signer.cancel(key);
      return raised;
    }
    const due = Promise.withResolvers<"due">();
    waiting.set(key, {
      named,
      signer,
      settled,
      due: due.promise,
      timer: clock.setTimeout(() => {
        due.resolve("due");
        void told(key, expiredWords(named)).catch((error: unknown) =>
          report(`the ${named} sign-in did not expire cleanly`, error),
        );
      }, SIGN_IN_ANSWER_WITHIN_MS),
      stage: "waiting",
    });
    void settled
      .then((status) => {
        const one = waiting.get(key);
        if (one !== undefined) clock.clearTimeout(one.timer);
        return told(key, wordsOf(named, status));
      })
      .finally(() => waiting.delete(key))
      .catch((error: unknown) =>
        report(`the end of the ${named} sign-in was not told`, error),
      );
    return raised;
  };

  const typed = async (key: string, code: string): Promise<SignInTold> => {
    const one = waiting.get(key);
    if (one === undefined || one.stage !== "waiting")
      return { kind: "refused", why: SIGN_IN_ENDED };
    one.stage = "typed";
    const late = graceAfter(one.due);
    const handed = await Promise.race([one.signer.complete(key, code), late]);
    if (handed === "due")
      return { kind: "told", words: expiredWords(one.named) };
    if (handed.kind === "refused") {
      one.stage = "waiting";
      return { kind: "refused", why: handed.why };
    }
    const status = await Promise.race([one.settled, late]);
    return {
      kind: "told",
      words:
        status === "due" ? expiredWords(one.named) : wordsOf(one.named, status),
    };
  };

  return { ask, typed, ended };
};

export const signInToolkit = (signing: () => AskedSignIns): Toolkit =>
  derivedToolkit(
    "secrets.signIn",
    "Secrets",
    "gardenHead",
    (tend: Tend, asked: SignInAsked) =>
      asItsTendy(tend, BY_A_TENDY, null, async (by) =>
        by.kind === "tendy"
          ? signing().ask(by.tendy, asked)
          : refused("denied", BY_A_TENDY.byToolkit),
      ),
  );
