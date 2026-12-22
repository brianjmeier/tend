import {
  CheckId,
  list,
  SettingId,
  struct,
  flag,
  TendyId,
  text,
  words,
  type Answer,
  type At,
  type Hand,
} from "../../protocol/src/index";
import { shellWord } from "../../world/src/index";
import { done, queued, refused } from "./answers";
import type { ToolkitId } from "./ids";
import { ENDED_UNJUDGED, gatedRun } from "./own-acts";
import {
  actsFor,
  personCaller,
  tendyCaller,
  toolkitCaller,
  type Checked,
  type Gated,
  type GatedCall,
  type KeptIn,
  type MadeBy,
  type RosterEntry,
} from "./ports";
import type { Tend } from "./tend";

// A command a setting names, in the exact words Tend is about to run. `line` holds only what the setting says, since the verdict is on that; `adds` says what the toolkit puts after it on a run. `by` says whose work it is where a toolkit's own hand runs it, as on another machine.
export type KeptCommand = {
  readonly setting: string;
  readonly line: string;
  readonly adds?: string;
  readonly cwd: string;
  readonly by?: Hand;
};

export type KeptAsked = Omit<KeptCommand, "setting"> & {
  readonly setting: SettingId;
};

export type KeptCall = GatedCall & {
  readonly gated: Extract<Gated, { readonly kind: "command" }>;
  readonly madeBy: Extract<MadeBy, { readonly kind: "kept" }>;
};

export type KeptRefusal = {
  readonly by: "safety" | "person";
  readonly reason: string;
  readonly asked: boolean;
};

export type KeptJudged =
  | { readonly kind: "allowed" }
  | (KeptRefusal & { readonly kind: "refused" })
  | (KeptRefusal & { readonly kind: "unjudged" })
  | { readonly kind: "unreviewed" }
  | { readonly kind: "pending" }
  | { readonly kind: "cancelled" };

export type ChosenIn =
  | { readonly kind: "chosen"; readonly in: Omit<KeptIn, "adds"> }
  | { readonly kind: "default" }
  | { readonly kind: "undeclared" };

export type KeptActs = {
  readonly stopped: AbortSignal;
  readonly mint: () => string;
  readonly at: () => At;
  entry(tendy: TendyId): RosterEntry | null;
  chosen(garden: TendyId, setting: SettingId): ChosenIn;
  judged(call: KeptCall, signal: AbortSignal): Promise<KeptJudged>;
};

const PLAIN_WORD =
  /^(?:-[A-Za-z0-9_./:@%+,=-]*|[A-Za-z0-9_./:@%+,][A-Za-z0-9_./:@%+,-]*)$/;

// The words of a command as one line of shell, quoted only where a word needs it, so a rule reads it as a person would write it.
export const shellLine = (words: readonly string[]): string =>
  words
    .map((word) => (PLAIN_WORD.test(word) ? word : shellWord(word)))
    .join(" ");

export const keptId = (
  kept: Pick<KeptIn, "setting" | "garden">,
  line: string,
): string =>
  new Bun.CryptoHasher("sha256")
    .update(JSON.stringify([kept.setting, kept.garden, line]))
    .digest("hex");

const RUNS: Answer = done("runs", true);

const namedIn = (kept: KeptIn): string =>
  `${kept.label} (${kept.setting}, set in ${kept.gardenName})`;

const PERSON_ASKED =
  "The person has been asked whether to allow it, and it runs the next time it is needed once they do. Go on with your other work meanwhile.";

const STANDS = "This stands until the setting's value changes.";

export const undeclaredWords = (setting: string): string =>
  `no toolkit declares the setting ${setting}, so no command is kept in it`;

export const keptRefusedWords = (
  kept: KeptIn,
  { by, reason, asked }: KeptRefusal,
): string =>
  `${by === "safety" ? "Safety" : "The person"} refused the command kept in ${namedIn(kept)}, so Tend did not run it: ${reason}\n\n${asked ? PERSON_ASKED : STANDS}`;

export const keptUnjudgedWords = (
  kept: KeptIn,
  { reason, asked }: KeptRefusal,
): string =>
  `Safety gave no verdict on the command kept in ${namedIn(kept)}, so Tend did not run it: ${reason}${asked ? `\n\n${PERSON_ASKED}` : ""}`;

export const keptUnreviewedWords = (kept: KeptIn): string =>
  `Safety has not reviewed the command kept in ${namedIn(kept)}, so Tend did not run it: Safety reviews it the first time a Tendy's own call needs it`;

const answerOf = (kept: KeptIn, judged: KeptJudged): Answer => {
  if (judged.kind === "allowed") return RUNS;
  if (judged.kind === "refused")
    return refused("denied", keptRefusedWords(kept, judged));
  if (judged.kind === "unjudged")
    return refused("denied", keptUnjudgedWords(kept, judged));
  if (judged.kind === "unreviewed")
    return refused("denied", keptUnreviewedWords(kept));
  if (judged.kind === "cancelled") return refused("gone", ENDED_UNJUDGED);
  return queued(
    `Safety to review the command kept in ${namedIn(kept)}, which Tend runs once Safety allows it: ask again then`,
    "gate",
  );
};

const NOBODY: Hand = { kind: "tend" };

// Who a refusal would be told to and a reviewer would be seated under. A listener repeats, so its Tendy is not behind the call.
const handOf = ({ caller, madeBy }: Tend, by: Hand | undefined): Hand => {
  if (caller.kind === "toolkit") return by ?? NOBODY;
  if (caller.kind !== "tendy") return caller.who;
  return madeBy.kind === "listener" || madeBy.kind === "written"
    ? NOBODY
    : caller.who;
};

export const keptCommand = async (
  acts: KeptActs,
  tend: Tend,
  toolkit: ToolkitId,
  asked: KeptAsked,
): Promise<Answer> => {
  if (asked.line.trim() === "") return RUNS;
  const { garden } = tend.caller;
  const chosen = acts.chosen(garden, asked.setting);
  if (chosen.kind === "default") return RUNS;
  if (chosen.kind === "undeclared")
    return refused("invalid", undeclaredWords(asked.setting));
  const kept: KeptIn = { ...chosen.in, adds: asked.adds ?? null };
  const hand = handOf(tend, asked.by);
  const entry = hand.kind === "tendy" ? acts.entry(hand.tendy) : null;
  const caller = ((): GatedCall["caller"] => {
    if (entry !== null) return tendyCaller(entry);
    return hand.kind === "person"
      ? personCaller(garden)
      : toolkitCaller(actsFor(tend.caller));
  })();
  const signal = AbortSignal.any([acts.stopped, tend.signal]);
  const judged = await acts.judged(
    {
      check: CheckId.spelled(`check-${acts.mint()}`),
      caller,
      gated: gatedRun(asked.line, asked.cwd) as KeptCall["gated"],
      at: acts.at(),
      madeBy: { kind: "kept", toolkit, ...kept },
    },
    signal,
  );
  return answerOf(kept, judged);
};

type Verdict = "allowed" | "refused" | "unjudged";

export type KeptVerdict = {
  readonly setting: SettingId;
  readonly garden: TendyId;
  readonly line: string;
  readonly verdict: Verdict;
  readonly by: KeptRefusal["by"];
  readonly reason: string;
  readonly allowable: boolean;
  readonly at: At;
};

export const keptVerdictsCodec = list<KeptVerdict>(
  struct<KeptVerdict>({
    setting: SettingId,
    garden: TendyId,
    line: text,
    verdict: words<Verdict>(["allowed", "refused", "unjudged"]),
    by: words<KeptRefusal["by"]>(["safety", "person"]),
    reason: text,
    allowable: flag,
    at: text,
  }),
);

export const VERDICTS_KEPT = 300;

export const PERSON_ALLOWED = "The person allowed it.";
export const PERSON_REFUSED = "The person said no when asked.";

export type KeptVerdictsOptions = {
  readonly before: readonly KeptVerdict[];
  readonly keep: (verdicts: readonly KeptVerdict[]) => void;
  readonly at: () => At;
  readonly review: (
    call: KeptCall,
    tendy: TendyId,
  ) => Promise<Checked | { readonly kind: "failed"; readonly reason: string }>;
  // Asks the person about a value that does not run, as the Tendy whose call needed it. False when nobody is asked.
  readonly ask: (
    call: KeptCall,
    tendy: TendyId,
    id: string,
    reason: string,
  ) => boolean;
  readonly allowed: (ids: readonly string[]) => void;
};

export type KeptVerdicts = {
  judge(call: KeptCall): Promise<KeptJudged>;
  answer(id: string, allows: boolean): boolean;
};

// One verdict per value: a value is judged when a Tendy's own call first needs it, and what was decided holds until the value changes or the person answers the ask.
export const keptVerdicts = ({
  before,
  keep,
  at,
  review,
  ask,
  allowed,
}: KeptVerdictsOptions): KeptVerdicts => {
  let verdicts = before;
  const reviewing = new Map<string, Promise<KeptJudged>>();

  const idOf = (one: KeptVerdict): string => keptId(one, one.line);

  const found = (id: string): KeptVerdict | undefined =>
    verdicts.find((one) => idOf(one) === id);

  const put = (id: string, verdict: KeptVerdict): void => {
    verdicts = [verdict, ...verdicts.filter((one) => idOf(one) !== id)].slice(
      0,
      VERDICTS_KEPT,
    );
    keep(verdicts);
  };

  const settled = (
    { verdict, by, reason, allowable }: KeptVerdict,
    call: KeptCall,
    id: string,
  ): KeptJudged => {
    if (verdict === "allowed") return { kind: "allowed" };
    const { who } = call.caller;
    const asked =
      by === "safety" &&
      allowable &&
      who.kind === "tendy" &&
      ask(call, who.tendy, id, reason);
    return { kind: verdict, by, reason, asked };
  };

  const reviewed = async (
    call: KeptCall,
    tendy: TendyId,
    id: string,
  ): Promise<KeptJudged> => {
    const made = await review(call, tendy);
    // The person can answer an earlier ask while a review is under way, and their word stands.
    const answered = found(id);
    if (answered?.by === "person") return settled(answered, call, id);
    const { setting, garden } = call.madeBy;
    const base = { setting, garden, line: call.gated.line, at: at() };
    if (made.kind === "allowed") {
      put(id, {
        ...base,
        verdict: "allowed",
        by: "safety",
        reason: made.allowed[0]?.reason ?? "",
        allowable: true,
      });
      allowed(
        verdicts
          .filter((one) => one.setting === setting && one.garden === garden)
          .map(idOf),
      );
      return { kind: "allowed" };
    }
    const judged =
      made.kind === "refused" &&
      made.unjudged !== true &&
      made.stands === "until the person speaks";
    const verdict: KeptVerdict = {
      ...base,
      verdict: judged ? "refused" : "unjudged",
      by: "safety",
      reason: made.reason,
      // A rule no decision of the person changes is not asked about.
      allowable: made.kind === "failed" || made.remember !== false,
    };
    put(id, verdict);
    return settled(verdict, call, id);
  };

  return {
    judge: async (call) => {
      const id = keptId(call.madeBy, call.gated.line);
      const who = call.caller.who;
      const kept = found(id);
      if (kept !== undefined && kept.verdict !== "unjudged")
        return settled(kept, call, id);
      if (who.kind !== "tendy") return { kind: "unreviewed" };
      const shared = reviewing.get(id);
      if (shared !== undefined) return shared;
      const review = reviewed(call, who.tendy, id).finally(() =>
        reviewing.delete(id),
      );
      reviewing.set(id, review);
      return review;
    },
    answer: (id, allows) => {
      const kept = found(id);
      if (kept === undefined) return false;
      put(id, {
        ...kept,
        verdict: allows ? "allowed" : "refused",
        by: "person",
        reason: allows ? PERSON_ALLOWED : PERSON_REFUSED,
        at: at(),
      });
      return true;
    },
  };
};
