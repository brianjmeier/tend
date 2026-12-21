import { whole, type Json } from "../../../../protocol/src/index";
import { type Outcome } from "../../answers";
import type { Offered } from "../../offer";
import { type Tend } from "../../tend";
import { aheadOf, hasRoom, isWaiting, type Lease } from "../lease";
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

import { settingOf } from "../store";
import { type PoolContext, SETTLED } from "./context";

export function roomForLeases<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(context: PoolContext<Spec, Connect, Built>) {
  const {
    id,
    MOST,
    IDLE,
    roomWords,
    leasesIn,
    change,
    nameIn,
    ownIn,
    gardenerIn,
    mailTendy,
  } = context;
  const toFree = async (
    tend: Tend,
  ): Promise<Lease<Spec, Connect, Built> | null> => {
    const leases = await leasesIn(tend);
    const own = ownIn(tend, leases);
    const now = tend.world.clock.now();
    const most = settingOf(tend, MOST, whole);
    if (own === null || !isWaiting(own) || now - own.state.since < ASK_AFTER_MS)
      return null;
    return aheadOf(leases, own, now) === 0 && !hasRoom(leases, own, most, now)
      ? own
      : null;
  };

  const askForRoom = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    const now = tend.world.clock.now();
    const idle = settingOf(tend, IDLE, whole);
    const changed = await change(
      tend,
      decided(seen.tendy, now, idle, gardenerIn(tend)),
    );
    if (changed.kind !== "written" || changed.value === null) return SETTLED;
    const { step, waiter } = changed.value;
    const named = (t: string) => nameIn(tend, t);
    if (step.kind === "ask-holder") {
      const spared = sparedFor(step.holder.askedTimes, idle);
      return mailTendy(
        tend,
        step.holder.tendy,
        holderLetter(
          roomWords,
          named,
          waiter,
          step.holder,
          step.gardener,
          now,
          spared,
        ),
      );
    }
    if (step.kind === "ask-gardener") {
      return mailTendy(
        tend,
        step.gardener,
        gardenerLetter(roomWords, named, waiter, step.holder, now),
      );
    }
    return SETTLED;
  };

  const offeredFor = async (tend: Tend): Promise<readonly Offered[]> => {
    const leases = await leasesIn(tend);
    const own = ownIn(tend, leases);
    if (own === null) return [];
    const idle = settingOf(tend, IDLE, whole);
    const named = (t: string) => nameIn(tend, t);
    return askedOfThePerson(leases, own).map((holder) => ({
      question: personQuestion(roomWords, named, own, holder),
      yes: {
        label: "Release",
        consequence: releasedWords(roomWords, named, own, holder),
        call: { tool: `${id}.releaseFor`, input: { tendy: holder.tendy } },
      },
      no: {
        label: "Keep",
        consequence: keptWords(
          named,
          holder,
          sparedFor(holder.askedTimes, idle),
        ),
        call: { tool: `${id}.using`, input: { tendy: holder.tendy } },
      },
    }));
  };

  const toOffer = async (tend: Tend): Promise<readonly Offered[] | null> => {
    const choices = await offeredFor(tend);
    return JSON.stringify(choices) === JSON.stringify(tend.offered())
      ? null
      : choices;
  };

  const offerRoom = async (
    tend: Tend,
    choices: readonly Offered[],
  ): Promise<Outcome> => {
    const offered = await tend.offer(choices);
    return offered.kind === "refused"
      ? { kind: "failed", refusal: offered.refusal }
      : SETTLED;
  };

  return { toFree, askForRoom, toOffer, offerRoom };
}
