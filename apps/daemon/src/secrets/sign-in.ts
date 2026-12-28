import {
  closest,
  type Answer,
  type CallId,
  type McpProxySignInStart,
  type SignInOpens,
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
import type { Asks, SignInShows } from "../asks/index";
import type { SignInNext, SignIns, Signing } from "../models/sign-in";
import type { DaemonScope } from "../scope/daemon-runtime";
import type { Report } from "../scope/task";

export const SIGN_IN_ANSWER_WITHIN_MS = 5 * 60_000;

export const PROGRAMS_SIGNED_IN: readonly SignInCure[] = [CLOUD_SIGN_IN];

export const CODE_QUESTION = "The code the sign-in page gives you";

export const SAYS_YES = "Yes, continue";

export const SAYS_NO = "No, decline the sign-in";

export const asksFirstWords = (named: string): string =>
  `${named} asks before it signs you in`;

export const declinedWords = (named: string): string =>
  `The person declined to go on with the sign-in to ${named}, so it was stopped.`;

export const signedInWords = (named: string): string =>
  `${named} is signed in on this machine.`;

export const refusedWords = (named: string, why: string): string =>
  `${named} refused the sign-in: ${why}`;

export const expiredWords = (named: string): string =>
  `The sign-in to ${named} expired: it did not finish within ${SIGN_IN_ANSWER_WITHIN_MS / 60_000} minutes, so it was stopped. Ask again when the person can sign in.`;

const heldBackWords = (shown: string): string =>
  `the person to sign in to ${shown}, opening its page from the card's link: Tend opened it at once for you less than ${SIGN_IN_ANSWER_WITHIN_MS / 60_000} minutes ago, so it did not open it again`;

const SIGN_IN_ENDED = "That sign-in has ended.";

const SIGN_IN_FINISHING = "That sign-in is already being finished.";

const NO_PAGE = "it offered no sign-in page the person can open";

const ASKED_ON_ITS_CARD =
  "The program asks the person something first: answer that on its card.";

const STOPPED = "The sign-in stopped before it finished.";

const BY_A_TENDY = {
  byToolkit:
    "secrets.signIn is a Tendy's, to ask the person to sign in to a program or an MCP server on its machine",
  undrawn:
    "a press asks the person to sign in only as the Tendy that drew it, and no Tendy drew this one",
};

/** What the person does next in a sign-in: open its page and bring back what it gives, or say yes or no to its program. */
export type Step =
  | { readonly kind: "page"; readonly url: string; readonly question: string }
  | {
      readonly kind: "asks";
      readonly question: string;
      sayYes(): Promise<Stepped>;
    };

export type Stepped =
  | { readonly kind: "stepped"; readonly key: string; readonly step: Step }
  | { readonly kind: "refused"; readonly why: string };

export type Begun =
  | {
      readonly kind: "begun";
      readonly key: string;
      readonly settled: Promise<SignInStatus>;
      readonly shown: string;
      readonly step: Step;
    }
  | { readonly kind: "refused"; readonly why: string };

export type Handed =
  | { readonly kind: "handed" }
  | { readonly kind: "refused"; readonly why: string };

/** One way of signing in: what it can sign in, and the exchange with it. */
export type Signer = {
  readonly called: string;
  refusal(named: string, why: string): string;
  names(): readonly string[];
  begin(slot: string, name: string): Promise<Begun>;
  complete(key: string, code: string): Promise<Handed>;
  cancel(key: string): Promise<void>;
};

export type Exchanged =
  | { readonly kind: "refused"; readonly why: string }
  | {
      readonly kind: "ended";
      readonly named: string;
      readonly words: string;
      readonly signedIn: boolean;
    };

/** The person said yes to its program, and its card shows what comes next. */
export type GoesOn = { readonly kind: "goesOn"; readonly shows: SignInShows };

export type SignInOpened =
  | {
      readonly kind: "answered";
      readonly value: { readonly key: string; readonly url: string };
    }
  | { readonly kind: "refused"; readonly why: string };

export type AskedSignIns = {
  ask(tendy: TendyId, asked: SignInAsked): Promise<Answer>;
  /** Begins the sign-in the person pressed for in Settings, or joins the one already open for it unless they asked afresh. */
  open(
    kind: SignInKind,
    name: string,
    start: McpProxySignInStart,
  ): Promise<SignInOpened>;
  /** Hands what the person typed or picked on this card to the sign-in under this key. */
  given(key: string, words: string, from: CallId): Promise<Exchanged | GoesOn>;
  /** Hands what the person pasted in Settings to the sign-in under this key. */
  typed(key: string, code: string): Promise<Exchanged>;
  /** Stops the sign-in under this key once a card of it ended, unless another card, Settings or a paste still uses it. */
  ended(key: string, otherCards: boolean): Promise<void>;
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
  readonly subject: string;
  readonly signer: Signer;
  readonly shown: string;
  readonly dueAt: number;
  readonly settled: Promise<SignInStatus>;
  readonly due: Promise<"due">;
  readonly timer: unknown;
  step: Step;
  stage: "waiting" | "decided" | "typed" | "ended";
  heldBySettings: boolean;
};

type Opening =
  | {
      readonly kind: "open";
      readonly key: string;
      readonly one: Waiting;
      readonly fresh: boolean;
    }
  | { readonly kind: "refused"; readonly why: string };

const showsOf = (step: Step, opens: SignInOpens): SignInShows =>
  step.kind === "asks"
    ? {
        kind: "asks",
        question: step.question,
        picks: [SAYS_YES, SAYS_NO],
      }
    : {
        kind: "page",
        link: { url: step.url, opens },
        question: step.question,
      };

const oneLine = (words: string): string => words.replace(/\s+/g, " ").trim();

const wordsOf = (
  signer: Signer,
  named: string,
  status: SignInStatus,
): string => {
  if (status.kind === "signedIn") return signedInWords(named);
  return signer.refusal(named, status.kind === "failed" ? status.why : STOPPED);
};

export const programSigner = (options: {
  readonly signing: Pick<
    SignIns,
    "beginAsking" | "sayYes" | "complete" | "cancel" | "settled"
  >;
  readonly programs: readonly SignInCure[];
  readonly env: () => Vars;
}): Signer => {
  const { signing, programs } = options;
  const stepped = async (
    named: string,
    next: Signing<SignInNext>,
  ): Promise<Stepped> => {
    if (next.kind === "refused") return next;
    const { key } = next.value;
    if ("asks" in next.value)
      return {
        kind: "stepped",
        key,
        step: {
          kind: "asks",
          question: `${asksFirstWords(named)}\n${next.value.asks}`,
          sayYes: async () => stepped(named, await signing.sayYes(key)),
        },
      };
    const { page } = next.value;
    if (page.kind !== "anywhere") {
      await signing.cancel(key);
      return { kind: "refused", why: NO_PAGE };
    }
    return {
      kind: "stepped",
      key,
      step: { kind: "page", url: page.url, question: CODE_QUESTION },
    };
  };
  return {
    called: "program",
    refusal: refusedWords,
    names: () => programs.map((one) => one.executable),
    begin: async (slot, name) => {
      const cure = programs.find((one) => one.executable === name)!;
      const begun = await signing.beginAsking({
        program: cure.executable,
        shown: cure.shown,
        account: { kind: "own" },
        executable: cure.executable,
        signIn: cure.signIn,
        env: options.env(),
        slot: `${slot} ${cure.executable}`,
        pages: { kind: "on", hosts: cure.pages },
        signedIn: async () => {},
      });
      const first = await stepped(cure.executable, begun);
      if (first.kind === "refused") return first;
      const { key, step } = first;
      const settled = signing.settled(key);
      return settled === null
        ? { kind: "refused", why: NO_PAGE }
        : { kind: "begun", key, settled, shown: cure.shown, step };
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
  const bySubject = new Map<string, string>();
  const starting = new Map<string, Promise<Opening>>();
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
    return options.asks().endSignIn(key, words, null);
  };

  const ended = async (key: string, otherCards: boolean): Promise<void> => {
    const one = waiting.get(key);
    if (one === undefined || one.stage === "typed") return;
    if (one.stage !== "ended" && (otherCards || one.heldBySettings)) return;
    one.stage = "ended";
    await one.signer.cancel(key);
  };

  const held = (
    begun: Extract<Begun, { readonly kind: "begun" }>,
    signer: Signer,
    named: string,
    subject: string,
  ): Waiting => {
    const { key, settled } = begun;
    const due = Promise.withResolvers<"due">();
    const one: Waiting = {
      named,
      subject,
      signer,
      shown: begun.shown,
      step: begun.step,
      dueAt: clock.now() + SIGN_IN_ANSWER_WITHIN_MS,
      settled,
      due: due.promise,
      timer: clock.setTimeout(() => {
        due.resolve("due");
        if (one.stage !== "waiting") return;
        void told(key, expiredWords(named))
          .then(() => signer.cancel(key))
          .catch((error: unknown) =>
            report(`the ${named} sign-in did not expire cleanly`, error),
          );
      }, SIGN_IN_ANSWER_WITHIN_MS),
      stage: "waiting",
      heldBySettings: false,
    };
    waiting.set(key, one);
    bySubject.set(subject, key);
    void settled
      .then((status) => {
        clock.clearTimeout(one.timer);
        return told(key, wordsOf(signer, named, status));
      })
      .finally(() => {
        waiting.delete(key);
        if (bySubject.get(subject) === key) bySubject.delete(subject);
      })
      .catch((error: unknown) =>
        report(`the end of the ${named} sign-in was not told`, error),
      );
    return one;
  };

  const subjectOf = (kind: SignInKind, named: string): string =>
    `${kind} ${named}`;

  const opened = (
    kind: SignInKind,
    named: string,
    slot: string,
    start: McpProxySignInStart,
  ): Promise<Opening> => {
    const signer = options.signers[kind];
    const subject = subjectOf(kind, named);
    const key = bySubject.get(subject);
    const one = key === undefined ? undefined : waiting.get(key);
    const joins =
      one !== undefined &&
      one.stage !== "ended" &&
      (one.stage !== "waiting" || start === "join");
    if (key !== undefined && one !== undefined && joins)
      return Promise.resolve({ kind: "open", key, one, fresh: false });
    const pending = starting.get(subject);
    if (pending !== undefined)
      return pending.then((opening) =>
        opening.kind === "open" ? { ...opening, fresh: false } : opening,
      );
    const next = signer
      .begin(slot, named)
      .then((begun): Opening =>
        begun.kind === "refused"
          ? begun
          : {
              kind: "open",
              key: begun.key,
              one: held(begun, signer, named, subject),
              fresh: true,
            },
      )
      .finally(() => starting.delete(subject));
    starting.set(subject, next);
    return next;
  };

  const unknown = (kind: SignInKind, named: string): string | null => {
    const signer = options.signers[kind];
    const names = signer.names();
    return names.includes(named)
      ? null
      : `Tend signs in no ${signer.called} called ${JSON.stringify(named)} on this machine: it signs in ${names.length === 0 ? `no ${signer.called}` : names.join(", ")}`;
  };

  const openedAtOnce = new Map<string, number>();

  const opensFor = (
    tendy: TendyId,
    subject: string,
    opens: SignInOpens,
  ): SignInOpens => {
    if (opens === "fromTheCard") return opens;
    const at = `${tendy} ${subject}`;
    const last = openedAtOnce.get(at);
    if (last !== undefined && clock.now() - last < SIGN_IN_ANSWER_WITHIN_MS)
      return "fromTheCard";
    openedAtOnce.set(at, clock.now());
    return "atOnce";
  };

  const ask = async (tendy: TendyId, asked: SignInAsked): Promise<Answer> => {
    const named = asked.name.trim();
    const missing = unknown(asked.kind, named);
    if (missing !== null)
      return refused(
        {
          kind: "unknown",
          closest: closest(named, options.signers[asked.kind].names()),
        },
        missing,
      );
    const why = oneLine(asked.why);
    if (why === "")
      return refused(
        "invalid",
        `say why you need ${named} signed in, so the person can judge it, and nothing was asked`,
      );
    const opening = await opened(asked.kind, named, tendy, "join");
    if (opening.kind === "refused")
      return refused(
        "unreachable",
        options.signers[asked.kind].refusal(named, opening.why),
      );
    const { key, one } = opening;
    const asksFirst = one.step.kind === "asks";
    const opens = asksFirst
      ? "fromTheCard"
      : opensFor(tendy, subjectOf(asked.kind, named), asked.opens);
    const raised = await options.asks().raiseSignIn(tendy, {
      context: `Sign in to ${one.shown}: ${why}`,
      shows: showsOf(one.step, opens),
      key,
      answerBy: stampOf(one.dueAt),
      waitsFor:
        asksFirst || opens === asked.opens
          ? `the person to sign in to ${one.shown}`
          : heldBackWords(one.shown),
    });
    if (raised.kind === "refused" && opening.fresh)
      await one.signer.cancel(key);
    return raised;
  };

  const open = async (
    kind: SignInKind,
    name: string,
    start: McpProxySignInStart,
  ): Promise<SignInOpened> => {
    const missing = unknown(kind, name);
    if (missing !== null) return { kind: "refused", why: missing };
    const opening = await opened(kind, name, "settings", start);
    if (opening.kind === "refused") return opening;
    const { key, one } = opening;
    if (one.step.kind === "asks")
      return { kind: "refused", why: ASKED_ON_ITS_CARD };
    one.heldBySettings = true;
    return { kind: "answered", value: { key, url: one.step.url } };
  };

  const closing = (key: string, one: Waiting, from: CallId | null) => {
    const ending = async (
      words: string,
      signedIn: boolean,
    ): Promise<Exchanged> => {
      await options.asks().endSignIn(key, words, from);
      return { kind: "ended", named: one.named, words, signedIn };
    };
    const stopped = async (words: string): Promise<Exchanged> => {
      await one.signer.cancel(key);
      return ending(words, false);
    };
    return { ending, stopped };
  };

  const finished = async (
    key: string,
    one: Waiting,
    code: string,
    from: CallId | null,
  ): Promise<Exchanged> => {
    const { ending, stopped } = closing(key, one, from);
    one.stage = "typed";
    const late = graceAfter(one.due);
    const handed = await Promise.race([one.signer.complete(key, code), late]);
    if (handed === "due") return stopped(expiredWords(one.named));
    if (handed.kind === "refused") {
      one.stage = "waiting";
      return handed;
    }
    const status = await Promise.race([one.settled, late]);
    if (status === "due") return stopped(expiredWords(one.named));
    return ending(
      wordsOf(one.signer, one.named, status),
      status.kind === "signedIn",
    );
  };

  const decided = async (
    key: string,
    one: Waiting,
    step: Extract<Step, { readonly kind: "asks" }>,
    pick: string,
    from: CallId,
  ): Promise<Exchanged | GoesOn> => {
    const { ending, stopped } = closing(key, one, from);
    one.stage = "decided";
    if (pick !== SAYS_YES) return stopped(declinedWords(one.named));
    const next = await Promise.race([step.sayYes(), one.due]);
    if (next === "due") return stopped(expiredWords(one.named));
    if (next.kind === "refused")
      return ending(one.signer.refusal(one.named, next.why), false);
    one.step = next.step;
    one.stage = "waiting";
    return { kind: "goesOn", shows: showsOf(next.step, "fromTheCard") };
  };

  const waitingUnder = (
    key: string,
  ): Waiting | Extract<Exchanged, { readonly kind: "refused" }> => {
    const one = waiting.get(key);
    if (one === undefined || one.stage === "ended")
      return { kind: "refused", why: SIGN_IN_ENDED };
    return one.stage === "waiting"
      ? one
      : { kind: "refused", why: SIGN_IN_FINISHING };
  };

  const given = async (
    key: string,
    words: string,
    from: CallId,
  ): Promise<Exchanged | GoesOn> => {
    const one = waitingUnder(key);
    if ("kind" in one) return one;
    return one.step.kind === "asks"
      ? decided(key, one, one.step, words, from)
      : finished(key, one, words, from);
  };

  const typed = async (key: string, code: string): Promise<Exchanged> => {
    const one = waitingUnder(key);
    if ("kind" in one) return one;
    return one.step.kind === "asks"
      ? { kind: "refused", why: ASKED_ON_ITS_CARD }
      : finished(key, one, code, null);
  };

  return { ask, open, given, typed, ended };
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
