import { isGuest, guestPool, type GuestPool } from "./standalone";
import { idleAction } from "leasehold/policy";
import {
  atRest,
  placeWordsOf,
  whole,
  words,
  type Answer,
  type Decoder,
  type Hand,
  type Json,
  type RowTone,
  type TendyId,
} from "../../../protocol/src/index";
import { thrownWords as wordsOf } from "../../../world/src/index";
import { done, doneAll, refusal, refused, type Outcome } from "../answers";
import { refusesNothing, type SettingDeclaration } from "../declare";
import { ToolkitId } from "../ids";
import type { Offered } from "../offer";
import { getTendy, tendyAbove, treeBelow, type RosterEntry } from "../ports";
import { asItsTendy, type ItsTendyWords, type Tend } from "../tend";
import type { InferToolInput, ToolInputSchema } from "../tool-schema";
import { defineToolkit, type Ending, type Toolkit } from "../toolkit";
import type { DriverContext, ResourceDriver } from "./driver";
import {
  aheadOf,
  asJson,
  asked,
  claimedToLeave,
  dueToLeave,
  durationWords,
  freeBlock,
  hasRoom,
  heldOf,
  heldWords,
  isWaiting,
  leaseDecoderOf,
  leasesOf,
  MINUTE,
  released,
  unremoved,
  withLease,
  withoutLease,
  type Held,
  type Lease,
  type Leases,
} from "./lease";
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
  type RoomWords,
} from "./room";
import {
  isDue,
  recorded,
  sighted,
  sweepsJson,
  sweepsOf,
  SWEEP_LOOK_MS,
  watchOf,
  withWatch,
  type Swept,
  type Watch,
} from "./sweep";

const LEASES = "leases";
const SWEEPS = "sweeps";
const SWEPT = "Swept";
const AUTOMATIONS = "automations";
const PORT_TRIES = 3;

export const BUILD_LOOK_MS = 5_000;
export const IDLE_LOOK_MS = MINUTE;

const SETTLED: Outcome = { kind: "settled" };
const CLOSED = "the call ended before the lease was kept";

const failedOutcome = (why: string): Outcome => ({
  kind: "failed",
  refusal: refusal("unreachable", why),
});

export type LeasePoolOptions<
  I extends ToolInputSchema,
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = {
  readonly id: string;
  readonly name: string;
  readonly needs: string;
  readonly settings: readonly SettingDeclaration[];
  readonly leaseInput: I;
  readonly leaseSays: string;
  readonly specOf: (input: InferToolInput<I>) => Spec;
  readonly driver: ResourceDriver<Spec, Connect, Built>;
};

export const defineLeasePool = <
  I extends ToolInputSchema,
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  options: LeasePoolOptions<I, Spec, Connect, Built>,
): Toolkit => hostedLeasePool(options).toolkit;

export const hostedLeasePool = <
  I extends ToolInputSchema,
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
>(
  options: LeasePoolOptions<I, Spec, Connect, Built>,
  variants: readonly string[] = [],
  fromVariant?: (needs: string) => Spec,
  variantOf?: (spec: Spec) => string,
): { readonly toolkit: Toolkit; readonly guests: GuestPool } => {
  const { id, name, needs, leaseInput, leaseSays, specOf, driver } = options;
  const { label } = driver;
  const toolkitId = ToolkitId.spelled(id);
  const MOST = `${id}.maxRunning`;
  const IDLE = `${id}.idleLimit`;
  const leaseCodec = leaseDecoderOf(
    driver.specDecoder,
    driver.connectDecoder,
    driver.builtDecoder,
  );
  const roomWords: RoomWords = {
    singular: label.singular,
    releaseTool: `${id}.release`,
    usingTool: `${id}.using`,
    releaseForTool: `${id}.releaseFor`,
  };

  const ctxOf = (tend: Tend): DriverContext => ({
    tend,
    world: tend.world,
    signal: tend.signal,
  });

  const leasesIn = async (tend: Tend): Promise<Leases<Spec, Connect, Built>> =>
    leasesOf(await tend.store.get(LEASES), leaseCodec);

  const change = async <T>(
    tend: Tend,
    step: (
      leases: Leases<Spec, Connect, Built>,
    ) => readonly [Leases<Spec, Connect, Built>, T],
  ): Promise<
    | { readonly kind: "written"; readonly value: T }
    | { readonly kind: "closed" }
  > => {
    const seen: T[] = [];
    const written = await tend.store.update(LEASES, (kept) => {
      const [next, value] = step(leasesOf(kept, leaseCodec));
      seen.splice(0, seen.length, value);
      return asJson(next);
    });
    return written.kind === "written"
      ? { kind: "written", value: seen[0] as T }
      : { kind: "closed" };
  };

  const readSetting = <T>(
    tend: Tend,
    settingId: string,
    as: Decoder<T>,
  ):
    | { readonly kind: "read"; readonly value: T }
    | { readonly kind: "refused"; readonly answer: Answer } => {
    const setting = tend.setting(settingId, as);
    return setting.kind === "value"
      ? { kind: "read", value: setting.value }
      : {
          kind: "refused",
          answer: { kind: "refused", refusal: setting.refusal },
        };
  };

  const settingOf = <T>(tend: Tend, settingId: string, as: Decoder<T>): T => {
    const read = readSetting(tend, settingId, as);
    if (read.kind === "refused")
      throw new Error(
        read.answer.kind === "refused"
          ? read.answer.refusal.why
          : `${settingId} could not be read`,
      );
    return read.value;
  };

  const entryOf = (tend: Tend, tendy: string): RosterEntry | null =>
    getTendy(tend.roster(), tendy as TendyId);
  const nameIn = (tend: Tend, tendy: string): string =>
    entryOf(tend, tendy)?.name ?? tendy;
  const callerTendy = (tend: Tend): TendyId | null =>
    tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
  const ownIn = (
    tend: Tend,
    leases: Leases<Spec, Connect, Built>,
  ): Lease<Spec, Connect, Built> | null => {
    const tendy = callerTendy(tend);
    return tendy === null ? null : (leases[tendy] ?? null);
  };
  const isHome = (tend: Tend): boolean =>
    getTendy(tend.roster(), tend.caller.garden)?.parent === null;

  const releasesFor = (tend: Tend, entry: RosterEntry): boolean =>
    tend
      .startable()
      .some(
        (one) =>
          one.role === entry.role &&
          one.holds.some((call) => call === `${id}.releaseFor`),
      );

  const gardenerIn =
    (tend: Tend) =>
    (tendy: string): string | null => {
      const entry = entryOf(tend, tendy);
      const parent = entry === null ? null : tendyAbove(entry);
      const gardener = parent === null ? null : entryOf(tend, parent);
      return gardener !== null && releasesFor(tend, gardener)
        ? gardener.id
        : null;
    };

  const heldInTree = (tend: Tend): ((tendy: string) => boolean) => {
    const roster = tend.roster();
    const garden = tend.caller.garden;
    if (isHome(tend)) return () => true;
    const tree = new Set<string>([
      garden,
      ...treeBelow(roster, garden).map((entry) => entry.id),
    ]);
    return (tendy) => tree.has(tendy);
  };

  const withLeaseLock = async <T>(
    tend: Tend,
    key: string,
    busy: T,
    act: () => Promise<T>,
  ): Promise<T> => {
    if (tend.folder.kind === "refused") return act();
    const digest = new Bun.CryptoHasher("sha256").update(key).digest("hex");
    const held = await tend.world.files.lock(
      `${tend.folder.path}/.locks/${digest}`,
      key,
    );
    if (held.kind === "held") return busy;
    try {
      return await act();
    } finally {
      await held.lock.release();
    }
  };

  const sameReady = (
    held: Lease<Spec, Connect, Built> | null,
    seen: Lease<Spec, Connect, Built>,
  ): held is Lease<Spec, Connect, Built> =>
    held !== null &&
    held.state.kind === "ready" &&
    seen.state.kind === "ready" &&
    held.wanted === seen.wanted &&
    held.block === seen.block;

  const removeNow = async (
    tend: Tend,
    tendy: string,
  ): Promise<"removed" | "left-alone" | "unremoved"> => {
    const current = (await leasesIn(tend))[tendy] ?? null;
    if (current === null || current.state.kind !== "leaving")
      return "left-alone";
    return withLeaseLock(
      tend,
      driver.ownerKeyOf(current),
      "left-alone",
      async () => {
        const now = tend.world.clock.now();
        const claim = await change<Lease<Spec, Connect, Built> | null>(
          tend,
          (leases) => {
            const one = leases[tendy] ?? null;
            const claimed = one === null ? null : claimedToLeave(one, now);
            return claimed === null
              ? [leases, null]
              : [withLease(leases, tendy, claimed), claimed];
          },
        );
        if (claim.kind !== "written" || claim.value === null)
          return "left-alone";
        const target = claim.value;
        try {
          await driver.remove(ctxOf(tend), target);
          await change(tend, (leases) => [withoutLease(leases, tendy), null]);
          return "removed";
        } catch (error) {
          const failed = unremoved(
            target,
            tend.world.clock.now(),
            wordsOf(error),
          );
          if (failed !== null)
            await change(tend, (leases) => [
              withLease(leases, tendy, failed.lease),
              null,
            ]);
          return "unremoved";
        }
      },
    );
  };

  const heldAnswer = async (
    tend: Tend,
    tendy: string | null,
    intent: "read" | "lease",
  ): Promise<Answer> => {
    const leases = await leasesIn(tend);
    const held: Held<Spec, Connect> = heldOf(
      tendy === null ? null : (leases[tendy] ?? null),
      leases,
      settingOf(tend, MOST, whole),
      tend.world.clock.now(),
    );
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
    const changed = await change(tend, (leases) => {
      const next = asked(leases[tendy] ?? null, ask);
      return [withLease(leases, tendy, next), next];
    });
    if (changed.kind === "closed") return refused("gone", CLOSED);
    return heldAnswer(tend, tendy, "lease");
  };

  const releaseCall = async (tend: Tend): Promise<Answer> => {
    const tendy = callerTendy(tend);
    if (tendy === null)
      return refused("denied", `a ${label.singular} belongs to a Tendy`);
    const changed = await change(tend, (leases) => {
      const own = leases[tendy] ?? null;
      return own === null
        ? [leases, false]
        : [withLease(leases, tendy, released(own)), true];
    });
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
    const changed = await change(tend, (leases) => {
      const own = leases[tendy] ?? null;
      return own === null || !seen(tendy)
        ? [leases, false]
        : [withLease(leases, tendy, { ...own, kept }), true];
    });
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
      const changed = await change(tend, (leases) => {
        const own = leases[tendy] ?? null;
        if (own === null || own.state.kind !== "ready") return [leases, false];
        const spared = sparedFor(own.askedTimes, idle);
        return [
          withLease(leases, tendy, {
            ...own,
            asking: null,
            sparedUntil: now + spared,
          }),
          true,
        ];
      });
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
      const changed = await change(tend, (leases) => {
        const own = leases[tendy] ?? null;
        return own === null
          ? [leases, false]
          : [withLease(leases, tendy, released(own)), true];
      });
      if (changed.kind !== "written") return refused("gone", CLOSED);
      return changed.value
        ? done("released", tendy)
        : refused(
            "invalid",
            `${nameIn(tend, tendy)} holds no ${label.singular}`,
          );
    });

  const mailTendy = async (
    tend: Tend,
    to: string,
    body: string,
  ): Promise<Outcome> => {
    if (entryOf(tend, to) === null) return SETTLED;
    const sent = await tend.mail(to as TendyId, body);
    return sent.kind === "refused"
      ? { kind: "failed", refusal: sent.refusal }
      : SETTLED;
  };

  const toBuild = async (
    tend: Tend,
  ): Promise<Lease<Spec, Connect, Built> | null> => {
    const leases = await leasesIn(tend);
    const own = ownIn(tend, leases);
    const now = tend.world.clock.now();
    if (own !== null && (own.state.kind === "asked" || dueToLeave(own, now)))
      return own;
    const living = new Set<string>(
      tend.roster().entries.map((entry) => entry.id),
    );
    return (
      Object.values(leases).find(
        (one) => dueToLeave(one, now) && !living.has(one.tendy),
      ) ?? null
    );
  };

  const build = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    const now = tend.world.clock.now();
    const most = settingOf(tend, MOST, whole);
    const ctx = ctxOf(tend);

    const claimed = await change<Lease<Spec, Connect, Built> | null>(
      tend,
      (leases) => {
        const one = leases[seen.tendy] ?? null;
        if (one === null || !isWaiting(one)) return [leases, null];
        if (!hasRoom(leases, one, most, now)) {
          // Refresh lookedAt heartbeat so this waiter keeps its FIFO queue position.
          return [
            withLease(leases, one.tendy, {
              ...one,
              state: { ...one.state, lookedAt: now },
            }),
            null,
          ];
        }
        const building: Lease<Spec, Connect, Built> = {
          ...one,
          state: {
            kind: "asked",
            building: true,
            since: one.state.since,
            lookedAt: now,
            toldStuck: false,
          },
        };
        return [withLease(leases, one.tendy, building), building];
      },
    );
    if (claimed.kind !== "written" || claimed.value === null) return SETTLED;

    const target = claimed.value;
    return withLeaseLock(tend, driver.ownerKeyOf(target), SETTLED, async () => {
      // Tear down any prior built instance before rebuilding on spec/wanted change.
      if (target.built !== null) {
        await driver.remove(ctx, target).catch(() => undefined);
      }

      const tried: number[] = [];
      let outcome:
        | {
            readonly kind: "ready";
            readonly connect: Connect;
            readonly built: Built;
            readonly block: number;
            readonly envFile: string | null;
          }
        | {
            readonly kind: "failed";
            readonly why: string;
            readonly resume: boolean;
          } = {
        kind: "failed",
        why: `no free port block for ${label.singular}`,
        resume: false,
      };

      for (let attempt = 0; attempt < PORT_TRIES; attempt += 1) {
        // Reserve before launching. Independent MCP clients and Tendy listeners
        // can build concurrently and must never attach to the same CDP port.
        const reserved = await change<number | null>(tend, (leases) => {
          const one = leases[target.tendy];
          if (!one || one.state.kind !== "asked" || !one.state.building)
            return [leases, null];
          const block =
            one.block !== null && !tried.includes(one.block)
              ? one.block
              : freeBlock(leases, target.tendy, driver.blocks, tried);
          return block === null
            ? [leases, null]
            : [withLease(leases, target.tendy, { ...one, block }), block];
        });
        if (reserved.kind === "closed") return SETTLED;
        const block = reserved.value;
        if (block === null) {
          outcome = {
            kind: "failed",
            why: `every ${label.singular} port block on this machine is in use`,
            resume: false,
          };
          break;
        }
        tried.push(block);
        try {
          const up = await driver.bringUp(ctx, target, block);
          if (up.kind === "ready") {
            outcome = {
              kind: "ready",
              connect: up.connect,
              built: up.built,
              block,
              envFile: up.envFile,
            };
            break;
          }
          if (up.kind === "port-busy") continue;
          outcome = { kind: "failed", why: up.why, resume: up.resume };
          break;
        } catch (error) {
          outcome = { kind: "failed", why: wordsOf(error), resume: false };
          break;
        }
      }

      const doneAt = tend.world.clock.now();
      const finalOutcome = outcome;
      let discardedBuilt: Built | null = null;
      const updated = await change<Lease<Spec, Connect, Built> | null>(
        tend,
        (leases) => {
          const current = leases[target.tendy] ?? null;
          if (current === null || current.state.kind === "leaving") {
            if (finalOutcome.kind === "ready")
              discardedBuilt = finalOutcome.built;
            return [leases, null];
          }
          const next: Lease<Spec, Connect, Built> =
            finalOutcome.kind === "ready"
              ? {
                  ...current,
                  built: finalOutcome.built,
                  block: finalOutcome.block,
                  envFile: finalOutcome.envFile,
                  usedAt: doneAt,
                  touchedAt: doneAt,
                  state: {
                    kind: "ready",
                    connect: finalOutcome.connect,
                    counted: null,
                  },
                }
              : {
                  ...current,
                  block: finalOutcome.resume ? current.block : null,
                  state: {
                    kind: "failed",
                    why: finalOutcome.why,
                    resume: finalOutcome.resume,
                  },
                };
          return [withLease(leases, target.tendy, next), next];
        },
      );

      if (discardedBuilt !== null) {
        await driver
          .remove(ctx, { ...target, built: discardedBuilt })
          .catch(() => undefined);
        return SETTLED;
      }

      if (updated.kind === "written" && updated.value !== null) {
        const lease = updated.value;
        if (finalOutcome.kind === "ready") {
          const body = driver.readyWords
            ? driver.readyWords(lease, finalOutcome.connect)
            : `Your ${label.singular} (${driver.describeSpec(lease.spec)}) is ready: ${JSON.stringify(finalOutcome.connect)}. Give it back with ${id}.release when you are done.`;
          return mailTendy(tend, target.tendy, body);
        }
        return mailTendy(
          tend,
          target.tendy,
          `Your ${label.singular} could not be started: ${finalOutcome.why}`,
        );
      }
      return SETTLED;
    });
  };

  const work = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    const current = (await leasesIn(tend))[seen.tendy] ?? null;
    if (current === null) return SETTLED;
    if (current.state.kind === "leaving") {
      await removeNow(tend, current.tendy);
      return SETTLED;
    }
    if (current.state.kind === "asked" && current.tendy === callerTendy(tend)) {
      return build(tend, current);
    }
    return SETTLED;
  };

  const toWatch = async (
    tend: Tend,
  ): Promise<Lease<Spec, Connect, Built> | null> => {
    const own = ownIn(tend, await leasesIn(tend));
    return own !== null && own.state.kind === "ready" ? own : null;
  };

  const restsNow = (tend: Tend, tendy: string): boolean => {
    const entry = entryOf(tend, tendy);
    return entry === null || atRest(entry.state);
  };

  const watch = async (
    tend: Tend,
    seen: Lease<Spec, Connect, Built>,
  ): Promise<Outcome> => {
    if (seen.state.kind !== "ready") return SETTLED;
    return withLeaseLock(tend, driver.ownerKeyOf(seen), SETTLED, async () => {
      const latest = (await leasesIn(tend))[seen.tendy] ?? null;
      if (!sameReady(latest, seen) || latest.state.kind !== "ready")
        return SETTLED;
      const ctx = ctxOf(tend);
      const idleLimit = settingOf(tend, IDLE, whole);
      const maxMemory = driver.maxMemoryBytes?.(ctx) ?? null;

      // 1. Live serving check
      const live = await driver
        .verify(ctx, latest, latest.state.connect)
        .catch(() => ({ kind: "unknown" as const, why: "probe failed" }));
      if (live.kind === "missing") {
        await driver.remove(ctx, latest).catch(() => undefined);
        await change(tend, (all) => {
          const cur = all[latest.tendy] ?? null;
          if (!sameReady(cur, latest) || cur.usedAt !== latest.usedAt)
            return [all, null];
          return [
            withLease(all, latest.tendy, {
              ...cur,
              state: { kind: "failed", why: live.why, resume: false },
            }),
            null,
          ];
        });
        return SETTLED;
      }
      if (live.kind === "unknown") return SETTLED;

      // 2. Activity & memory probe
      const now = tend.world.clock.now();
      const probed = await driver
        .probe(ctx, latest, latest.state.connect)
        .catch(() => ({ activeCount: null, rssBytes: null }));

      if (
        maxMemory !== null &&
        probed.rssBytes !== null &&
        probed.rssBytes > maxMemory
      ) {
        await driver.remove(ctx, latest).catch(() => undefined);
        const mb = Math.round(probed.rssBytes / (1024 * 1024));
        const capMb = Math.round(maxMemory / (1024 * 1024));
        const why = `exceeded the ${capMb} MB memory limit (${mb} MB) and was stopped to protect this machine; ask again with ${id}.lease for a fresh one`;
        await change(tend, (all) => {
          const cur = all[latest.tendy] ?? null;
          if (!sameReady(cur, latest)) return [all, null];
          return [
            withLease(all, latest.tendy, {
              ...cur,
              state: { kind: "failed", why, resume: false },
            }),
            null,
          ];
        });
        return mailTendy(tend, latest.tendy, `Your ${label.singular} ${why}.`);
      }

      // 3. Idle reclamation
      const resting = restsNow(tend, latest.tendy);
      const countChanged =
        probed.activeCount !== null &&
        latest.state.counted !== null &&
        probed.activeCount !== latest.state.counted;
      const usedAt = !resting || countChanged ? now : latest.usedAt;
      const touchedAt = countChanged ? now : latest.touchedAt;
      const unusedFor = now - usedAt;

      const action = idleAction(
        driver.idlePolicy,
        latest.kept,
        unusedFor,
        idleLimit,
      );
      if (resting && action !== null) {
        if (action === "stop" && driver.takeDown) {
          await driver.takeDown(ctx, latest).catch(() => undefined);
          await change(tend, (all) => {
            const cur = all[latest.tendy] ?? null;
            if (!sameReady(cur, latest) || cur.kept) return [all, null];
            return [
              withLease(all, latest.tendy, {
                ...cur,
                state: { kind: "stopped", unusedFor },
              }),
              null,
            ];
          });
        } else {
          await change(tend, (all) => {
            const cur = all[latest.tendy] ?? null;
            if (!sameReady(cur, latest) || cur.kept) return [all, null];
            return [withLease(all, latest.tendy, released(cur)), null];
          });
        }
        return SETTLED;
      }

      if (
        usedAt !== latest.usedAt ||
        touchedAt !== latest.touchedAt ||
        probed.activeCount !== latest.state.counted
      ) {
        await change(tend, (all) => {
          const cur = all[latest.tendy] ?? null;
          if (!sameReady(cur, latest) || cur.state.kind !== "ready")
            return [all, null];
          return [
            withLease(all, latest.tendy, {
              ...cur,
              usedAt: Math.max(cur.usedAt, usedAt),
              touchedAt: Math.max(cur.touchedAt, touchedAt),
              state: { ...cur.state, counted: probed.activeCount },
            }),
            null,
          ];
        });
      }
      return SETTLED;
    });
  };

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

  const toSweep = async (tend: Tend): Promise<true | null> =>
    isDue(
      watchOf(sweepsOf(await tend.store.get(SWEEPS)), tend.machine),
      tend.world.clock.now(),
    )
      ? true
      : null;

  const sweep = async (tend: Tend): Promise<Outcome> => {
    const now = tend.world.clock.now();
    const machine = tend.machine;
    const won: { unnamed: Watch["unnamed"] | null } = { unnamed: null };
    const claimed = await tend.store.update(SWEEPS, (kept) => {
      const sweeps = sweepsOf(kept);
      const w = watchOf(sweeps, machine);
      won.unnamed = isDue(w, now) ? w.unnamed : null;
      return sweepsJson(
        won.unnamed === null
          ? sweeps
          : withWatch(sweeps, machine, { ...w, lookedAt: now }),
      );
    });
    if (claimed.kind !== "written" || won.unnamed === null) return SETTLED;

    const ctx = ctxOf(tend);
    const listed = await driver
      .listLive(ctx)
      .catch((error: unknown) => wordsOf(error));
    if (typeof listed === "string")
      return failedOutcome(
        `the ${label.plural} on ${placeWordsOf(machine)} could not be listed to sweep orphans: ${listed}`,
      );

    const named = new Set(
      Object.values(await leasesIn(tend)).map((one) => driver.ownerKeyOf(one)),
    );
    const seen = sighted(listed, named, won.unnamed, now, driver.sweepGraceMs);
    const swept: Swept[] = [];
    const failures: string[] = [];
    for (const orphanId of seen.due) {
      try {
        await withLeaseLock(tend, orphanId, undefined, async () => {
          if (
            Object.values(await leasesIn(tend)).some(
              (lease) => driver.ownerKeyOf(lease) === orphanId,
            )
          )
            return;
          await driver.sweepOrphan(ctx, orphanId);
          swept.push({
            id: orphanId,
            machine,
            at: now,
            unnamedFor: now - (seen.unnamed[orphanId] ?? now),
          });
        });
      } catch (error) {
        failures.push(`${orphanId} could not be swept: ${wordsOf(error)}`);
      }
    }
    await tend.store.update(SWEEPS, (kept) =>
      sweepsJson(recorded(sweepsOf(kept), machine, seen.unnamed, swept)),
    );
    return failures.length === 0 ? SETTLED : failedOutcome(failures.join("; "));
  };

  const toneOf = (held: Held<Spec, Connect>): RowTone => {
    if (held.kind === "ready") return "ok";
    if (held.kind === "building" && held.waits !== null) return "waits";
    return held.kind === "failed" ? "warn" : "plain";
  };

  const keepPress = (tendy: string, kept: boolean): Json =>
    kept
      ? {
          label: "Stop keeping",
          tool: `${id}.keep`,
          input: { tendy, kept: false },
          open: [],
          glyph: "off",
        }
      : {
          label: "Keep",
          tool: `${id}.keep`,
          input: { tendy, kept: true },
          open: [],
          glyph: "on",
        };

  const published = async (tend: Tend): Promise<Json> => {
    const leases = await leasesIn(tend);
    const most = settingOf(tend, MOST, whole);
    const inTree = heldInTree(tend);
    const items = Object.values(leases)
      .filter((one) => inTree(one.tendy))
      .sort((left, right) => left.tendy.localeCompare(right.tendy))
      .map((one) => {
        const held = heldOf(one, leases, most, tend.world.clock.now());
        const title = isGuest(one.tendy)
          ? "MCP client " + one.tendy.slice(-6)
          : nameIn(tend, one.tendy);
        const specText = driver.describeSpec(one.spec);
        return {
          id: one.tendy,
          title,
          end: one.kept
            ? `${specText}; kept, so it is not stopped when unused`
            : specText,
          word: heldWords(held),
          tone: toneOf(held),
          address:
            held.kind === "ready" ? driver.addressOf(held.connect) : null,
          opens: isGuest(one.tendy) ? null : one.tendy,
          asks: {
            question: `Release ${title}'s ${label.singular}?`,
            says: `It is stopped and removed. ${title} is not told; it asks for a new one when it needs one.`,
          },
          press: {
            label: "Release",
            tool: `${id}.releaseFor`,
            input: { tendy: one.tendy },
            open: [],
            glyph: "trash",
          },
          also:
            held.kind === "ready" || held.kind === "stopped"
              ? keepPress(one.tendy, one.kept)
              : null,
          group: label.group,
          tags: [],
          progress: null,
        };
      });
    const swept = isHome(tend)
      ? sweepsOf(await tend.store.get(SWEEPS)).swept.map((one) => ({
          id: `swept:${one.machine}:${one.id}:${one.at}`,
          title: one.id,
          end: placeWordsOf(one.machine),
          word: `taken down: no lease named it for ${durationWords(one.unnamedFor)}`,
          tone: "plain" as const,
          address: null,
          opens: null,
          asks: null,
          press: null,
          also: null,
          group: SWEPT,
          tags: [],
          progress: null,
        }))
      : [];
    if (items.length === 0 && !isHome(tend))
      return { from: label.group, kind: "not here" };
    return {
      from: label.group,
      groups: [
        { name: label.group, waits: false },
        ...(swept.length === 0 ? [] : [{ name: SWEPT, waits: false }]),
      ],
      items: [...items, ...swept],
    };
  };

  const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
    const marked = await change(tend, (leases) => {
      const own = leases[tendy] ?? null;
      return own === null
        ? [leases, false]
        : [withLease(leases, tendy, released(own)), true];
    });
    if (marked.kind === "written" && marked.value) {
      await removeNow(tend, tendy);
    }
  };

  const toolkit = defineToolkit({
    id,
    name,
    needs,
    settings: [
      {
        shownOn: "page",
        id: MOST,
        label: `The most ${label.plural} running or starting at once on this machine`,
        default: driver.defaultMaxRunning,
        control: { kind: "count", least: 1, most: driver.blocks },
        refuses: refusesNothing,
        critical: null,
      },
      {
        shownOn: "page",
        id: IDLE,
        label: `Reclaim a ${label.singular} once it and its Tendy sit unused this long`,
        default: driver.defaultIdleLimitMs,
        control: { kind: "duration", least: MINUTE },
        refuses: refusesNothing,
        critical: null,
      },
      ...options.settings,
    ],
    secrets: [],
    tools: {
      lease: {
        says: leaseSays,
        input: leaseInput,
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) => leaseCall(tend, specOf(input)),
      },
      held: {
        says: `Your ${label.singular} as it stands: none, starting (and whether it waits for room), ready with its connection details, stopped, or failed with why.`,
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: (tend) => heldAnswer(tend, callerTendy(tend), "read"),
      },
      release: {
        says: `Gives your ${label.singular} back: it is stopped and removed.`,
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: releaseCall,
      },
      keep: {
        says: `Keeps your ${label.singular} from idle reclamation while kept is true; kept false lets idle reclamation take it again. tendy is your own id: a Tendy keeps only its own ${label.singular}, and the person's Keep press names any.`,
        input: { tendy: "string", kept: "boolean" },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) => keepCall(tend, input.tendy, input.kept),
      },
      using: {
        says: `Says a ${label.singular} is still in use when asked whether it can be given back, naming the Tendy that holds it.`,
        input: { tendy: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) => usingCall(tend, input.tendy),
      },
      releaseFor: {
        says: `Gives back the ${label.singular} of the Tendy it names: the person's Release press or the Gardener's answer.`,
        input: { tendy: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) => releaseForCall(tend, input.tendy),
      },
    },
    listens: [
      { id: `${id}-build`, every: BUILD_LOOK_MS, when: toBuild, then: work },
      {
        id: `${id}-take-back`,
        every: IDLE_LOOK_MS,
        when: toWatch,
        then: watch,
      },
      {
        id: `${id}-ask-for-room`,
        every: IDLE_LOOK_MS,
        when: toFree,
        then: askForRoom,
      },
      {
        id: `${id}-offer-room`,
        every: IDLE_LOOK_MS,
        when: toOffer,
        then: offerRoom,
      },
      { id: `${id}-sweep`, every: SWEEP_LOOK_MS, when: toSweep, then: sweep },
    ],
    words: {},
    publishes: {
      leases: { shape: "list", every: MINUTE, params: [], read: published },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended,
  });

  const guests = guestPool<Lease<Spec, Connect, Built>>({
    variants,
    read: leasesIn,
    inspect: (tend, owner) => heldAnswer(tend, owner, "read"),
    needs: (one) => variantOf?.(one.spec) ?? "",
    request: (tend, guest, needs) =>
      fromVariant
        ? request(tend, guest.owner, fromVariant(needs))
        : Promise.resolve(refused("invalid", "No external variants")),
    idle: (tend) => settingOf(tend, IDLE, whole),
    change,
    build,
    watch,
    remove: (tend, one) => removeNow(tend, one.tendy),
  });
  return { toolkit, guests };
};
