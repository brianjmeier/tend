import type { Full } from "../../../../packages/tend/src/leases/full";
import type { ResourceClient } from "../../../../packages/tend/src/tend";

/** What Tend's own pipe to Leasehold takes: every call says whether a full machine holds anything back. */
export type HostClient = (
  name: Parameters<ResourceClient>[0],
  args: Parameters<ResourceClient>[1],
  context: Parameters<ResourceClient>[2] & { readonly full: Full | null },
) => ReturnType<ResourceClient>;

export const FULL: Full = { loadPerCore: 1.5, memoryFreeMb: 1024 };

/** Tells Leasehold with each call when this machine is full. It keeps the last word it got, so it hears that the queue is off too. */
export const sayWhenFull =
  (
    port: (toolkit: string) => HostClient | undefined,
    queues: () => boolean,
  ): ((toolkit: string) => ResourceClient | undefined) =>
  (toolkit) => {
    const client = port(toolkit);
    return (
      client &&
      ((name, args, context) =>
        client(name, args, { ...context, full: queues() ? FULL : null }))
    );
  };
