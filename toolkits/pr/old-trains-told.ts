import {
  callerOf,
  getTendy,
  titled,
  type Json,
  type ListenerDeclaration,
  type Outcome,
  type Tend,
} from "tend";

import type { PrFacts } from "../github/facts";
import {
  agreementKey,
  changeOf,
  decodeAgreement,
  everyChangeCovers,
} from "./agreement";
import { manualNow } from "./manual";
import {
  CARRIED,
  carryTrains,
  distinct,
  endOnTrain,
  NOTES,
  notesIn,
  PLACED,
  TRAIN,
  type Note,
} from "./old-trains";
import { forLook, SETTLED, TELLING, type PrRef } from "./reads";
import { named } from "./send";
import { linkOf } from "./tender";

// Tells the person once of what old-trains.ts carried over, and goes with it.
export const OLD_TRAINS_MS = 5 * 60_000;

const isHome = (tend: Tend): boolean => {
  const me = callerOf(tend);
  return me !== null && getTendy(tend.roster(), me)?.parent === null;
};

const untold = async (tend: Tend): Promise<readonly Note[]> =>
  notesIn(await tend.store.get(NOTES)).filter((one) => !one.told);

const ASKED =
  "Tend lands none of these before your yes. It asks for it on a card of the change's own, once its proof, its review and what it waits for are in:";

const MANUAL_ONES = "Only you mark these ready and merge them:";

const UNSEEN =
  "GitHub did not show these just now. None of them lands before you say so:";

const DROPPED =
  "Arrows that only showed a stack, and steps kept with an arrow, are gone. Nothing ever ran those steps.";

const UNREAD =
  "Tend could not read one of the trains. Every pull request it could find on it still waits for you, so look for any you miss here.";

type Waiting = "asked" | "manual" | "answered";

const waitingAs = async (
  tend: Tend,
  pull: PrRef,
  facts: PrFacts,
): Promise<Waiting> => {
  const key = agreementKey(changeOf(pull, facts));
  const read = decodeAgreement(key, await tend.store.get(key));
  if (read.kind === "refused") return "asked";
  const { agreement } = read;
  if ((await manualNow(tend, pull, agreement)) !== null) return "manual";
  const covers = everyChangeCovers(pull.number);
  return agreement.yes.some((yes) => yes.covers === covers)
    ? "answered"
    : "asked";
};

const tellPerson = async (
  tend: Tend,
  told: readonly Note[],
): Promise<Outcome> => {
  const asked: string[] = [];
  const manual: string[] = [];
  const unseen: string[] = [];
  for (const pull of distinct(told.flatMap((one) => one.pulls))) {
    const found = await forLook(tend, pull, TELLING);
    if (found.kind === "delayed") return SETTLED;
    if (found.kind === "refused") {
      unseen.push(`- ${named(pull)} (${linkOf(pull)})`);
      continue;
    }
    if (found.facts.state === "merged") await endOnTrain(tend, pull);
    if (found.facts.state !== "open") continue;
    const waiting = await waitingAs(tend, pull, found.facts);
    const line = `- ${titled(found.facts.title, linkOf(pull))}`;
    if (waiting === "asked") asked.push(line);
    if (waiting === "manual") manual.push(line);
  }
  const listed = (words: string, lines: readonly string[]) =>
    lines.length === 0 ? [] : [words, ...lines];
  const context = [
    ...listed(ASKED, asked),
    ...listed(MANUAL_ONES, manual),
    ...listed(UNSEEN, unseen),
    ...(told.some((one) => one.dropped) ? [DROPPED] : []),
    ...(told.some((one) => one.unread) ? [UNREAD] : []),
  ].join("\n");
  if (context !== "") {
    const shown = await tend.show({
      key: NOTES,
      what: "Tend no longer has merge trains",
      context,
      at: { kind: "none" },
    });
    if (shown.kind === "refused")
      return { kind: "failed", refusal: shown.refusal };
  }
  await tend.store.update(NOTES, (now) => {
    const left = notesIn(now).flatMap((one) => {
      if (!told.some((two) => JSON.stringify(two) === JSON.stringify(one)))
        return [one];
      return one.unread ? [{ ...one, told: true }] : [];
    });
    return left.length === 0 ? null : (left as unknown as Json);
  });
  return SETTLED;
};

const isLeft = async (tend: Tend): Promise<true | null> => {
  const known = notesIn(await tend.store.get(NOTES));
  const isCarried = (key: string): boolean =>
    known.some((one) => one.train === key && one.unread);
  return (isHome(tend) && known.some((one) => !one.told)) ||
    (await tend.store.keys()).some(
      (key) =>
        key.startsWith(PLACED) ||
        (key.startsWith(TRAIN) && key !== CARRIED && !isCarried(key)),
    )
    ? true
    : null;
};

export const oldTrains: ListenerDeclaration<true> = {
  id: "old-trains",
  every: OLD_TRAINS_MS,
  when: isLeft,
  then: async (tend) => {
    await carryTrains(tend);
    const left = isHome(tend) ? await untold(tend) : [];
    return left.length === 0 ? SETTLED : tellPerson(tend, left);
  },
};
