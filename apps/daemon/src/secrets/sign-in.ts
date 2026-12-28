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
import { quoted } from "../../../../packages/tend/src/told";
import { asItsTendy, type Tend } from "../../../../packages/tend/src/tend";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { stampOf, type Clock } from "../../../../packages/world/src/index";
import type { Asks, SignInAt, SignInShows } from "../asks/index";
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

export const SIGN_IN_MOVED_ON =
  "The sign-in went on while you answered, so this answer was not used. Answer what the card shows now.";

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

export type Ended = {
  readonly kind: "ended";
  readonly named: string;
  readonly words: string;
  readonly signedIn: boolean;
};

export type Exchanged =
  { readonly kind: "refused"; readonly why: string } | Ended;

/** The person said yes to its program, and every card of it shows what comes next. */
export type GoesOn = { readonly kind: "goesOn" };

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
  /** Hands what the person typed or picked on this card to the step of the sign-in it showed, and to no other. */
  given(at: SignInAt, words: string, from: CallId): Promise<Exchanged | GoesOn>;
  /** Hands what the person pasted in Settings to the sign-in under this key. */
  typed(key: string, code: string): Promise<Exchanged>;
  /** Stops the sign-in under this key once a card of it ended, unless another card, Settings or a paste still uses it. */
  ended(key: string, otherCards: boolean): Promise<void>;
};

export type AskedSignInsOptions = {
  readonly signers: Readonly<Record<SignInKind, Signer>>;
  readonly asks: () => Pick<Asks, "raiseSignIn" | "signInGoesOn" | "endSignIn">;
  readonly clock: Pick<Clock, "now" | "setTimeout" | "clearTimeout">;
  /** How long past the card's time a code the person typed may still finish its exchange. */
  readonly exchangeGraceMs: number;
  readonly scope: DaemonScope;
  readonly report: Report;
};

type Current = { readonly id: string; readonly step: Step };

type Waiting = {
  readonly key: string;
  readonly named: string;
  readonly subject: string;
  readonly signer: Signer;
  readonly shown: string;
  readonly dueAt: number;
  readonly settled: Promise<SignInStatus>;
  readonly due: Promise<"due">;
  readonly timer: unknown;
  current: Current;
  /** The answer under way, by the card it came from, or none for one from Settings. */
  answering: { readonly card: CallId | null } | null;
  over: Promise<Ended> | null;
  heldBySettings: boolean;
};

type Opening =
  | {
      readonly kind: "open";
      readonly one: Waiting;
      readonly fresh: boolean;
    }
  | { readonly kind: "refused"; readonly why: string };

const showsOf = ({ id, step }: Current, opens: SignInOpens): SignInShows =>
  step.kind === "asks"
    ? {
        kind: "asks",
        step: id,
        question: step.question,
        picks: [SAYS_YES, SAYS_NO],
      }
    : {
        kind: "page",
        step: id,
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
          question: `${asksFirstWords(named)}\n${quoted(next.value.asks)}`,
          sayYes: async () => stepped(named, await signing.sayYes(key)),
        },
      };
    const { page } = next.value;
    if (page.kind !== "anywhere") return { kind: "refused", why: NO_PAGE };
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
      if (first.kind === "refused") {
        if (begun.kind === "answered") await signing.cancel(begun.value.key);
        return first;
      }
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

  let steps = 0;
  const currentOf = (step: Step): Current => ({ id: `step-${++steps}`, step });

  /** The one place a sign-in ends: it closes every card but the one being answered, whose own answer says so. */
  const end = (
    one: Waiting,
    words: string,
    signedIn: boolean,
  ): Promise<Ended> =>
    (one.over ??= options
      .asks()
      .endSignIn(one.key, words, one.answering?.card ?? null)
      .then(() => ({ kind: "ended", named: one.named, words, signedIn })));

  const stop = async (one: Waiting, words: string): Promise<Ended> => {
    const ended = end(one, words, false);
    await one.signer.cancel(one.key);
    return ended;
  };

  const ended = async (key: string, otherCards: boolean): Promise<void> => {
    const one = waiting.get(key);
    if (one === undefined) return;
    if (one.answering !== null && one.current.step.kind === "page") return;
    if (one.over === null && (otherCards || one.heldBySettings)) return;
    await stop(one, one.signer.refusal(one.named, STOPPED));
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
      key,
      named,
      subject,
      signer,
      shown: begun.shown,
      current: currentOf(begun.step),
      dueAt: clock.now() + SIGN_IN_ANSWER_WITHIN_MS,
      settled,
      due: due.promise,
      timer: clock.setTimeout(() => {
        due.resolve("due");
        if (one.answering !== null) return;
        void stop(one, expiredWords(named)).catch((error: unknown) =>
          report(`the ${named} sign-in did not expire cleanly`, error),
        );
      }, SIGN_IN_ANSWER_WITHIN_MS),
      answering: null,
      over: null,
      heldBySettings: false,
    };
    waiting.set(key, one);
    bySubject.set(subject, key);
    void settled
      .then((status) => {
        clock.clearTimeout(one.timer);
        return end(
          one,
          wordsOf(signer, named, status),
          status.kind === "signedIn",
        );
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
    if (
      one !== undefined &&
      one.over === null &&
      (one.answering !== null || start === "join")
    )
      return Promise.resolve({ kind: "open", one, fresh: false });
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
    const { one } = opening;
    const asksFirst = one.current.step.kind === "asks";
    const opens = asksFirst
      ? "fromTheCard"
      : opensFor(tendy, subjectOf(asked.kind, named), asked.opens);
    const raised = await options.asks().raiseSignIn(tendy, {
      context: `Sign in to ${one.shown}: ${why}`,
      shows: () => (one.over === null ? showsOf(one.current, opens) : null),
      key: one.key,
      answerBy: stampOf(one.dueAt),
      waitsFor:
        asksFirst || opens === asked.opens
          ? `the person to sign in to ${one.shown}`
          : heldBackWords(one.shown),
    });
    if (one.over !== null && raised.kind === "refused")
      return refused("unreachable", (await one.over).words);
    if (raised.kind === "refused" && opening.fresh)
      await one.signer.cancel(one.key);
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
    const { one } = opening;
    const { step } = one.current;
    if (step.kind === "asks")
      return { kind: "refused", why: ASKED_ON_ITS_CARD };
    one.heldBySettings = true;
    return { kind: "answered", value: { key: one.key, url: step.url } };
  };

  const finished = async (
    one: Waiting,
    code: string,
    card: CallId | null,
  ): Promise<Exchanged> => {
    one.answering = { card };
    const late = graceAfter(one.due);
    const handed = await Promise.race([
      one.signer.complete(one.key, code),
      late,
    ]);
    if (handed === "due") return stop(one, expiredWords(one.named));
    if (handed.kind === "refused" && one.over === null) {
      if (clock.now() >= one.dueAt) return stop(one, expiredWords(one.named));
      one.answering = null;
      return handed;
    }
    const status = await Promise.race([one.settled, late]);
    if (status === "due") return stop(one, expiredWords(one.named));
    return end(
      one,
      wordsOf(one.signer, one.named, status),
      status.kind === "signedIn",
    );
  };

  const decided = async (
    one: Waiting,
    step: Extract<Step, { readonly kind: "asks" }>,
    pick: string,
    card: CallId,
  ): Promise<Exchanged | GoesOn> => {
    one.answering = { card };
    if (pick !== SAYS_YES) return stop(one, declinedWords(one.named));
    const next = await Promise.race([step.sayYes(), one.due]);
    if (next === "due") return stop(one, expiredWords(one.named));
    if (one.over !== null) return one.over;
    if (next.kind === "refused")
      return stop(one, one.signer.refusal(one.named, next.why));
    one.current = currentOf(next.step);
    one.answering = null;
    await options
      .asks()
      .signInGoesOn(one.key, showsOf(one.current, "fromTheCard"));
    return { kind: "goesOn" };
  };

  const waitingUnder = (
    key: string,
  ): Waiting | Extract<Exchanged, { readonly kind: "refused" }> => {
    const one = waiting.get(key);
    if (one === undefined || one.over !== null)
      return { kind: "refused", why: SIGN_IN_ENDED };
    return one.answering === null
      ? one
      : { kind: "refused", why: SIGN_IN_FINISHING };
  };

  const given = async (
    at: SignInAt,
    words: string,
    from: CallId,
  ): Promise<Exchanged | GoesOn> => {
    const one = waitingUnder(at.key);
    if ("kind" in one) return one;
    const { id, step } = one.current;
    if (id !== at.step) return { kind: "refused", why: SIGN_IN_MOVED_ON };
    return step.kind === "asks"
      ? decided(one, step, words, from)
      : finished(one, words, from);
  };

  const typed = async (key: string, code: string): Promise<Exchanged> => {
    const one = waitingUnder(key);
    if ("kind" in one) return one;
    return one.current.step.kind === "asks"
      ? { kind: "refused", why: ASKED_ON_ITS_CARD }
      : finished(one, code, null);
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
