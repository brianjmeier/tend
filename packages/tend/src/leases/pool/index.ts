import { guestPool, type GuestPool } from "../guests";
import { whole, type Json } from "../../../../protocol/src/index";
import { refused } from "../../answers";
import { refusesNothing, type SettingDeclaration } from "../../declare";
import type { InferToolInput, ToolInputSchema } from "../../tool-schema";
import { defineToolkit, type Toolkit } from "../../toolkit";
import type { ResourceDriver } from "../driver";
import { MINUTE, type Lease } from "../lease";
import { SWEEP_LOOK_MS } from "../sweep";

import { settingOf } from "../store";
import { orphanSweep } from "../orphans";
import { poolContext } from "./context";
import { leaseWork } from "./work";
import { leaseCommands } from "./commands";
import { watchLeases } from "./watch";
import { roomForLeases } from "./contention";
import { leaseBoard } from "./board";

export const BUILD_LOOK_MS = 5_000;
export const IDLE_LOOK_MS = MINUTE;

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
  const context = poolContext(id, driver);
  const { MOST, IDLE, label, leasesIn, change, callerTendy, ctxOf } = context;
  const { toBuild, work, build, removeNow, ended } = leaseWork(context);
  const {
    leaseCall,
    heldAnswer,
    keepCall,
    usingCall,
    releaseForCall,
    releaseCall,
    request,
  } = leaseCommands(context);
  const { toWatch, watch } = watchLeases(context);
  const { toFree, askForRoom, toOffer, offerRoom } = roomForLeases(context);
  const { published } = leaseBoard(context);

  const { toSweep, sweep } = orphanSweep({
    graceMs: driver.sweepGraceMs,
    list: (tend) => driver.listLive(ctxOf(tend)),
    owners: async (tend) =>
      Object.values(await leasesIn(tend)).map((one) => driver.ownerKeyOf(one)),
    remove: (tend, orphan) => driver.sweepOrphan(ctxOf(tend), orphan),
    listFailed: (place, error) =>
      "the " +
      label.plural +
      " on " +
      place +
      " could not be listed to sweep orphans: " +
      error,
    removeFailed: (id, error) => id + " could not be swept: " + error,
  });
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
