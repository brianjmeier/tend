// Toolkits import only from "tend". Keep host-only adapters together and leave
// the CLI, daemon and process runner out of both SDK distributions.
export * as chrome from "leasehold/chrome";
export * as managed from "leasehold/managed";
export { idleAction, LIVE_WAIT_MS } from "leasehold/policy";
export { leaseDecoderOf, durationWords, unremovedWords } from "./lease";
export {
  guestPool,
  isGuest,
  type Guest,
  type GuestAction,
  type GuestPool,
} from "./guests";
export { hostedLeasePool } from "./pool";

export {
  leaseStore,
  withLeaseLock,
  readSetting,
  settingOf,
  type Changed,
} from "./store";
export { orphanSweep } from "./orphans";
