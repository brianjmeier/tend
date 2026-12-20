import type { Decoder, Json } from "../../../protocol/src/index";
import type { World } from "../../../world/src/index";
import type { RosterEntry } from "../ports";
import type { Tend } from "../tend";
import type { Lease } from "./lease";

export type IdlePolicy = import("leasehold/policy").IdlePolicy;

export type ResourceLabel = {
  readonly singular: string;
  readonly plural: string;
  readonly group: string;
};

export type DriverContext = {
  readonly tend: Tend;
  readonly world: World;
  readonly signal: AbortSignal;
};

export type InspectResult =
  | { readonly kind: "ok"; readonly wanted: string }
  | { readonly kind: "refused"; readonly why: string };

export type BringUpResult<Connect extends Json, Built extends Json> =
  | {
      readonly kind: "ready";
      readonly connect: Connect;
      readonly built: Built;
      readonly envFile: string | null;
    }
  | { readonly kind: "port-busy"; readonly why: string }
  | { readonly kind: "failed"; readonly why: string; readonly resume: boolean };

export type VerifyResult =
  | { readonly kind: "serving" }
  | { readonly kind: "missing"; readonly why: string }
  | { readonly kind: "unknown"; readonly why: string };

export type ProbeResult = {
  readonly activeCount: number | null;
  readonly rssBytes: number | null;
};

export type ResourceDriver<
  Spec extends Json,
  Connect extends Json,
  Built extends Json,
> = {
  readonly label: ResourceLabel;
  readonly blocks: number;
  readonly idlePolicy: IdlePolicy;
  readonly defaultMaxRunning: number;
  readonly defaultIdleLimitMs: number;
  readonly sweepGraceMs: number;
  readonly specDecoder: Decoder<Spec>;
  readonly connectDecoder: Decoder<Connect>;
  readonly builtDecoder: Decoder<Built>;
  inspect(
    ctx: DriverContext,
    entry: RosterEntry | null,
    spec: Spec,
  ): Promise<InspectResult>;
  bringUp(
    ctx: DriverContext,
    lease: Lease<Spec, Connect, Built>,
    block: number,
  ): Promise<BringUpResult<Connect, Built>>;
  verify(
    ctx: DriverContext,
    lease: Lease<Spec, Connect, Built>,
    connect: Connect,
  ): Promise<VerifyResult>;
  probe(
    ctx: DriverContext,
    lease: Lease<Spec, Connect, Built>,
    connect: Connect,
  ): Promise<ProbeResult>;
  takeDown?(
    ctx: DriverContext,
    lease: Lease<Spec, Connect, Built>,
  ): Promise<void>;
  remove(ctx: DriverContext, lease: Lease<Spec, Connect, Built>): Promise<void>;
  listLive(ctx: DriverContext): Promise<readonly string[]>;
  ownerKeyOf(lease: Lease<Spec, Connect, Built>): string;
  sweepOrphan(ctx: DriverContext, orphanId: string): Promise<void>;
  describeSpec(spec: Spec): string;
  addressOf(connect: Connect): string | null;
  maxMemoryBytes?(ctx: DriverContext): number | null;
  readyWords?(lease: Lease<Spec, Connect, Built>, connect: Connect): string;
};
