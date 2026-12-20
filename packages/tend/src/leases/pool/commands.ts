import {
  whole,
  words,
  type Answer,
  type Hand,
  type Json,
} from "../../../../protocol/src/index";
import { done, doneAll, refused } from "../../answers";
import { tendyAbove } from "../../ports";
import { asItsTendy, type ItsTendyWords, type Tend } from "../../tend";
import { asked, heldOf, released, withLease, type Held } from "../lease";
import { sparedFor } from "../room";

import { readSetting, settingOf } from "../store";
import { type PoolContext, CLOSED } from "./context";

const AUTOMATIONS = "automations";

export function leaseCommands<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(context: PoolContext<Spec, Connect, Built>) {
  const {
    id,
    driver,
    label,
    toolkitId,
    MOST,
    IDLE,
    ctxOf,
    forOwner,
    change,
    entryOf,
    nameIn,
    callerTendy,
    heldInTree,
    sameReady,
  } = context;
  const heldAnswer = async (
    tend: Tend,
    tendy: string | null,
    intent: "read" | "lease",
  ): Promise<Answer> => {
    const limit = settingOf(tend, MOST, whole);
    const { records: leases, waits } = await forOwner(tend, tendy, limit);
    const state: Held<Spec, Connect> = heldOf(
      tendy === null ? null : (leases[tendy] ?? null),
      leases,
      limit,
      tend.world.clock.now(),
    );
    const held =
      state.kind === "building" && waits !== undefined
        ? { ...state, waits }
        : state;
    if (held.kind !== "ready" || tendy === null)
      return done("lease", held as unknown as Json);
    const seen = leases[tendy]!;
    const live = await driver.verify(ctxOf(tend), seen, held.connect);
    if (live.kind === "unknown") return refused("unreachable", live.why);
    if (live.kind === "missing" && intent === "read") {
      return done("lease", {
        kind: "failed",
        spec: held.spec,
        why: `${live.why}. Ask again with ${id}.lease.`,
      } as unknown as Json);
    }
    if (live.kind === "missing") {
      const now = tend.world.clock.now();
      const queued = await change(tend, (all) => {
        const own = all[tendy] ?? null;
        if (!sameReady(own, seen) || own.usedAt !== seen.usedAt)
          return [all, null];
        return [
          withLease(all, tendy, {
            ...own,
            state: {
              kind: "asked",
              building: false,
              since: now,
              lookedAt: now,
              toldStuck: false,
            },
          }),
          null,
        ];
      });
      return queued.kind === "written"
        ? heldAnswer(tend, tendy, "read")
        : refused("gone", CLOSED);
    }
    return done("lease", held as unknown as Json);
  };

  const leaseCall = async (tend: Tend, spec: Spec): Promise<Answer> => {
    const tendy = callerTendy(tend);
    if (tendy === null)
      return refused(
        "denied",
        `a ${label.singular} is leased for a Tendy: the person and a toolkit's own hand hold none`,
      );
    const automations = readSetting(tend, AUTOMATIONS, words(["off", "on"]));
    if (automations.kind === "refused") return automations.answer;
    if (automations.value === "off") {
      return refused(
        "invalid",
        `automations are off in this garden, so nothing would start a ${label.singular}: the Tendy heading it proposes Automations on with settings.change`,
      );
    }
    return request(tend, tendy, spec);
  };

  const request = async (
    tend: Tend,
    tendy: string,
    spec: Spec,
  ): Promise<Answer> => {
    if (tend.folder.kind === "refused")
      return refused("denied", tend.folder.why);
    const entry = entryOf(tend, tendy);
    const inspected = await driver.inspect(ctxOf(tend), entry, spec);
    if (inspected.kind === "refused") return refused("invalid", inspected.why);
    const ask = {
      tendy,
      spec,
      wanted: inspected.wanted,
      workdir: `${tend.folder.path}/${tendy}`,
      at: tend.world.clock.now(),
    };
    const changed = await change(
      tend,
      (leases) => {
        const next = asked(leases[tendy] ?? null, ask);
        return [withLease(leases, tendy, next), next];
      },
      {
        name: "lease",
        owner: tendy,
        fields: { tendy, spec },
        wanted: ask.wanted,
        workdir: ask.workdir,
      },
    );
    if (changed.kind === "closed") return refused("gone", CLOSED);
    return heldAnswer(tend, tendy, "lease");
  };

  const releaseCall = async (tend: Tend): Promise<Answer> => {
    const tendy = callerTendy(tend);
    if (tendy === null)
      return refused("denied", `a ${label.singular} belongs to a Tendy`);
    const changed = await change(
      tend,
      (leases) => {
        const own = leases[tendy] ?? null;
        return own === null
          ? [leases, false]
          : [withLease(leases, tendy, released(own)), true];
      },
      { name: "release", owner: tendy },
    );
    if (changed.kind === "closed") return refused("gone", CLOSED);
    return done("released", changed.value);
  };

  const keepingWords = (kept: boolean): ItsTendyWords => ({
    byToolkit: `A toolkit's own code cannot ${kept ? "keep" : "stop keeping"} a ${label.singular}; use ${kept ? "Keep" : "Stop keeping"} on its row in ${label.group}.`,
    undrawn: `A press ${kept ? "keeps" : "stops keeping"} a ${label.singular} only on its row in ${label.group}.`,
  });

  const keptBy = async (
    tend: Tend,
    by: Hand,
    tendy: string,
    kept: boolean,
  ): Promise<Answer> => {
    if (by.kind === "tendy" && by.tendy !== tendy)
      return refused(
        "denied",
        `${nameIn(tend, by.tendy)} may only keep or stop keeping its own ${label.singular}`,
      );
    const seen = heldInTree(tend);
    const changed = await change(
      tend,
      (leases) => {
        const own = leases[tendy] ?? null;
        return own === null || !seen(tendy)
          ? [leases, false]
          : [withLease(leases, tendy, { ...own, kept }), true];
      },
      { name: "keep", owner: tendy, kept },
    );
    if (changed.kind !== "written") return refused("gone", CLOSED);
    if (changed.value) return doneAll({ tendy, kept });
    return refused(
      "invalid",
      `${nameIn(tend, tendy)} holds no ${label.singular} you can see`,
    );
  };

  const keepCall = (
    tend: Tend,
    tendy: string,
    kept: boolean,
  ): Promise<Answer> =>
    asItsTendy(tend, keepingWords(kept), toolkitId, (by) =>
      keptBy(tend, by, tendy, kept),
    );

  const mayUseFor = (tend: Tend, by: Hand, tendy: string): boolean => {
    if (by.kind === "person") return true;
    if (by.kind !== "tendy") return false;
    const entry = entryOf(tend, tendy);
    return (
      by.tendy === tendy || (entry !== null && tendyAbove(entry) === by.tendy)
    );
  };

  const mayReleaseFor = (tend: Tend, by: Hand, tendy: string): boolean => {
    if (by.kind === "person") return true;
    if (by.kind !== "tendy") return false;
    const entry = entryOf(tend, tendy);
    return entry !== null && tendyAbove(entry) === by.tendy;
  };

  const usingWords: ItsTendyWords = {
    byToolkit: `A toolkit's own code cannot answer for a ${label.singular}.`,
    undrawn: `Only a Tendy, its Gardener, or the person may say a ${label.singular} is still in use.`,
  };

  const usingCall = (tend: Tend, tendy: string): Promise<Answer> =>
    asItsTendy(tend, usingWords, toolkitId, async (by) => {
      if (!mayUseFor(tend, by, tendy))
        return refused(
          "denied",
          `only ${nameIn(tend, tendy)} or its Gardener may say its ${label.singular} is still in use`,
        );
      const now = tend.world.clock.now();
      const idle = settingOf(tend, IDLE, whole);
      const changed = await change(
        tend,
        (leases) => {
          const own = leases[tendy] ?? null;
          if (own === null || own.state.kind !== "ready")
            return [leases, false];
          const spared = sparedFor(own.askedTimes, idle);
          return [
            withLease(leases, tendy, {
              ...own,
              asking: null,
              sparedUntil: now + spared,
            }),
            true,
          ];
        },
        { name: "using", owner: tendy, idle },
      );
      if (changed.kind !== "written") return refused("gone", CLOSED);
      return changed.value
        ? done("using", tendy)
        : refused(
            "invalid",
            `${nameIn(tend, tendy)} holds no ready ${label.singular}`,
          );
    });

  const releaseForWords: ItsTendyWords = {
    byToolkit: `A toolkit's own code cannot release another Tendy's ${label.singular}.`,
    undrawn: `Only the person or a Tendy's Gardener may release its ${label.singular}.`,
  };

  const releaseForCall = (tend: Tend, tendy: string): Promise<Answer> =>
    asItsTendy(tend, releaseForWords, toolkitId, async (by) => {
      if (!mayReleaseFor(tend, by, tendy))
        return refused(
          "denied",
          `only the person or ${nameIn(tend, tendy)}'s Gardener may release its ${label.singular}`,
        );
      const changed = await change(
        tend,
        (leases) => {
          const own = leases[tendy] ?? null;
          return own === null
            ? [leases, false]
            : [withLease(leases, tendy, released(own)), true];
        },
        { name: "release", owner: tendy },
      );
      if (changed.kind !== "written") return refused("gone", CLOSED);
      return changed.value
        ? done("released", tendy)
        : refused(
            "invalid",
            `${nameIn(tend, tendy)} holds no ${label.singular}`,
          );
    });

  return {
    leaseCall,
    heldAnswer,
    keepCall,
    usingCall,
    releaseForCall,
    releaseCall,
    request,
  };
}
