import type { Json } from "../../../../packages/protocol/src/index";
import type { ResourceClient } from "../../../../packages/tend/src/tend";

type Slot = {
  readonly id: string;
  readonly owner: string;
  readonly label: string;
  ready: boolean;
};

// Stands in for Leasehold's pool of slots: as many as there is room for hold one, and the rest wait in the order they asked.
export const lineOf = (atFirst: number) => {
  let most = atFirst;
  let limit = Infinity;
  let line: Slot[] = [];
  let made = 0;
  let failing = false;
  let hanging = false;
  let makesNone = false;
  let releasesFail = 0;
  let lacks: string | null = null;
  const handedOn = (): void => {
    const room = Math.min(most, limit);
    for (const one of line)
      if (line.filter((each) => each.ready).length < room) one.ready = true;
  };
  const rowOf = (one: Slot): Json => ({
    id: one.id,
    owner: one.owner,
    label: one.label,
    state: makesNone ? "failed" : one.ready ? "ready" : "queued",
    position: one.ready
      ? null
      : line.filter((each) => !each.ready).indexOf(one) + 1,
    ...(lacks === null || one.ready
      ? {}
      : {
          message: `Lease ${one.id}: your slot commands waits for the machine, which has ${lacks} free (you are number 1 in line). You will be told when it is ready; do not start one yourself.`,
        }),
  });
  const client: ResourceClient = async (name, args, context) => {
    if (hanging) await new Promise(() => {});
    if (failing) throw new Error("Connection closed");
    if (context.limit !== undefined) ({ limit } = context);
    if (name === "release") {
      if (releasesFail > 0) {
        releasesFail -= 1;
        throw new Error("Connection closed");
      }
      line = line.filter((one) => one.owner !== context.owner);
      handedOn();
      return [];
    }
    handedOn();
    if (name === "held") return line.map(rowOf);
    const own = line.find((one) => one.owner === context.owner);
    if (own !== undefined) return rowOf(own);
    made += 1;
    const slot = {
      id: `l-${made}`,
      owner: context.owner,
      label: String(context.launch?.label),
      ready: false,
    };
    line.push(slot);
    handedOn();
    return rowOf(slot);
  };
  return {
    client,
    hasRoomFor: (slots: number) => {
      most = slots;
    },
    /** The machine is full, whatever its limits say, and Leasehold says of what it has too little. */
    machineLacks: (
      what: "too little memory" | "too little of its processor",
    ) => {
      lacks = what;
      most = 0;
    },
    loses: (owner: string) => {
      line = line.filter((one) => one.owner !== owner);
    },
    fails: (now: boolean) => {
      failing = now;
    },
    /** It takes every call and answers none. */
    hangs: (now: boolean) => {
      hanging = now;
    },
    /** It answers, and can start no slot. */
    makesNone: () => {
      makesNone = true;
    },
    failsNextRelease: () => {
      releasesFail = 1;
    },
    stands: () => line.map((one) => `${one.label}${one.ready ? "" : " waits"}`),
  };
};
