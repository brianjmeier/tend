import {
  tendyAbove,
  whole,
  type Offered,
  type Outcome,
  type RosterEntry,
  type Tend,
  type TendyId,
} from "tend";

import { aheadOf, isWaiting, roomOf, type Lease } from "../lease";
import {
  ASK_AFTER_MS,
  askedOfThePerson,
  decided,
  gardenerLetter,
  holderLetter,
  keptWords,
  personQuestion,
  releasedWords,
  sparedFor,
} from "../room";

import {
  MOST,
  IDLE,
  SETTLED,
  leasesIn,
  change,
  settingOf,
  entryOf,
  nameIn,
  ownIn,
} from "./context";

export const toFree = async (tend: Tend): Promise<Lease | null> => {
  const leases = await leasesIn(tend);
  const own = ownIn(tend, leases);
  const now = tend.world.clock.now();
  if (own === null || !isWaiting(own) || now - own.state.since < ASK_AFTER_MS)
    return null;
  return aheadOf(leases, own, now) === 0 &&
    roomOf(leases, own, settingOf(tend, MOST, whole), now).standing.kind ===
      "waits"
    ? own
    : null;
};

const releasesFor = (tend: Tend, entry: RosterEntry): boolean =>
  tend
    .startable()
    .some(
      (one) =>
        one.role === entry.role &&
        one.holds.some((call) => call === "databases.releaseFor"),
    );

const gardenerIn = (tend: Tend, tendy: string): string | null => {
  const entry = entryOf(tend, tendy);
  const parent = entry === null ? null : tendyAbove(entry);
  const gardener = parent === null ? null : entryOf(tend, parent);
  return gardener !== null && releasesFor(tend, gardener) ? gardener.id : null;
};

const mailed = async (
  tend: Tend,
  to: string,
  letter: string,
): Promise<Outcome> => {
  const told = await tend.mail(to as TendyId, letter);
  return told.kind === "refused"
    ? { kind: "failed", refusal: told.refusal }
    : SETTLED;
};

export const askForRoom = async (tend: Tend, seen: Lease): Promise<Outcome> => {
  const now = tend.world.clock.now();
  const idle = settingOf(tend, IDLE, whole);
  const changed = await change(
    tend,
    decided(seen.tendy, now, idle, (tendy) => gardenerIn(tend, tendy)),
  );
  if (changed.kind !== "written" || changed.value === null) return SETTLED;
  const { step, waiter } = changed.value;
  const named = (tendy: string): string => nameIn(tend, tendy);
  if (step.kind === "ask-gardener")
    return mailed(
      tend,
      step.gardener,
      gardenerLetter(named, waiter, step.holder, now),
    );
  if (step.kind !== "ask-holder") return SETTLED;
  return mailed(
    tend,
    step.holder.tendy,
    holderLetter(
      named,
      waiter,
      step.holder,
      step.gardener,
      now,
      sparedFor(step.holder.askedTimes, idle),
    ),
  );
};

const offeredFor = async (tend: Tend): Promise<readonly Offered[]> => {
  const leases = await leasesIn(tend);
  const own = ownIn(tend, leases);
  if (own === null) return [];
  const idle = settingOf(tend, IDLE, whole);
  const named = (tendy: string): string => nameIn(tend, tendy);
  return askedOfThePerson(leases, own).map((holder) => ({
    question: personQuestion(named, own, holder),
    yes: {
      label: "Release",
      consequence: releasedWords(named, own, holder),
      call: { tool: "databases.releaseFor", input: { tendy: holder.tendy } },
    },
    no: {
      label: "Keep",
      consequence: keptWords(named, holder, sparedFor(holder.askedTimes, idle)),
      call: { tool: "databases.using", input: { tendy: holder.tendy } },
    },
  }));
};

const sameOffers = (
  one: readonly Offered[],
  other: readonly Offered[],
): boolean => JSON.stringify(one) === JSON.stringify(other);

export const toOffer = async (
  tend: Tend,
): Promise<readonly Offered[] | null> => {
  const choices = await offeredFor(tend);
  return sameOffers(choices, tend.offered()) ? null : choices;
};

export const offerRoom = async (
  tend: Tend,
  choices: readonly Offered[],
): Promise<Outcome> => {
  const offered = await tend.offer(choices);
  return offered.kind === "refused"
    ? { kind: "failed", refusal: offered.refusal }
    : SETTLED;
};
