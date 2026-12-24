import type {
  SignInOpen,
  SignInStanding,
  SignInStarted,
} from "../../../../packages/protocol/src/index";
import type { SignInCure } from "../../../../packages/pipe/src/index";
import type { Vars } from "../../../../packages/programs/src/environment";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import type { Link, LinkState } from "../link/index";
import type { SignIns, Signing } from "../models/sign-in";
import { singleFlight } from "../scope/serial";

export type MachineSignIns = {
  begin(machine: string): Promise<Signing<SignInStarted>>;
  complete(key: string, code: string): Promise<Signing<SignInStanding>>;
  status(key: string): Signing<SignInStanding>;
  cancel(key: string): Promise<Signing<SignInStanding>>;
  underWay(machine: string): SignInOpen | null;
};

type Linked = Pick<Link, "state" | "redial">;

type SignedOut = Extract<LinkState, { readonly kind: "signed-out" }>;

export type MachineSignInsOptions = {
  readonly signing: SignIns;
  readonly link: (machine: MachineId) => Linked | null;
  readonly reaches: () => readonly MachineId[];
  readonly env: () => Vars;
};

type Kept = { readonly started: SignInStarted; ended: SignInStanding | null };

const signedOutOf = (linked: Linked | null): SignedOut | null => {
  const state = linked?.state() ?? null;
  return state !== null && state.kind === "signed-out" ? state : null;
};

export const machineSignIns = (
  options: MachineSignInsOptions,
): MachineSignIns => {
  const kept = new Map<string, Kept>();
  const starting = singleFlight<string, Signing<SignInStarted>>();
  const awaiting = new Map<MachineId, string>();

  const keptFor = (key: string): Kept | null =>
    [...kept.values()].find((one) => one.started.key === key) ?? null;

  const redialSignedOut = async (executable: string): Promise<void> => {
    for (const machine of options.reaches()) {
      const linked = options.link(machine);
      const out = signedOutOf(linked);
      if (
        linked !== null &&
        out !== null &&
        out.cure.executable === executable
      ) {
        awaiting.set(machine, out.since);
        linked.redial();
      }
    }
  };

  const noted = (
    key: string,
    read: Signing<SignInStanding>,
  ): Signing<SignInStanding> => {
    const one = keptFor(key);
    if (
      read.kind === "answered" &&
      one !== null &&
      (read.value.status.kind === "signedIn" ||
        read.value.status.kind === "failed")
    )
      one.ended = read.value;
    if (read.kind === "refused" && one !== null && one.ended !== null)
      return { kind: "answered", value: one.ended };
    return read;
  };

  const status = (key: string): Signing<SignInStanding> =>
    noted(key, options.signing.status(key));

  const waitingFor = (cure: SignInCure): SignInStarted | null =>
    options.signing
      .underWay({ kind: "slot", slot: cure.executable })
      .find((one) => one.standing.status.kind === "waiting")?.started ?? null;

  const started = async (cure: SignInCure): Promise<Signing<SignInStarted>> => {
    const begun = await options.signing.begin({
      program: cure.executable,
      shown: cure.shown,
      account: { kind: "own" },
      executable: cure.executable,
      signIn: cure.signIn,
      env: options.env(),
      slot: cure.executable,
      pages: { kind: "on", hosts: cure.pages },
      signedIn: () => redialSignedOut(cure.executable),
    });
    if (begun.kind === "answered")
      kept.set(cure.executable, { started: begun.value, ended: null });
    return begun;
  };

  const begin = async (named: string): Promise<Signing<SignInStarted>> => {
    const machine = parseMachineId(named);
    if (typeof machine !== "string")
      return { kind: "refused", why: "That is not a machine Tend knows." };
    const linked = options.link(machine);
    if (linked === null)
      return {
        kind: "refused",
        why: `This machine has no link to ${machine}.`,
      };
    const out = signedOutOf(linked);
    if (out === null)
      return {
        kind: "refused",
        why: `${machine} is not signed out, so there is nothing to sign in to.`,
      };
    const { cure } = out;
    const joined =
      waitingFor(cure) ?? heldSignedIn(machine, out)?.started ?? null;
    if (joined !== null) return { kind: "answered", value: joined };
    return starting.run(cure.executable, () => started(cure));
  };

  const heldSignedIn = (
    machine: MachineId,
    out: SignedOut,
  ): SignInOpen | null => {
    const one = kept.get(out.cure.executable);
    if (one === undefined || awaiting.get(machine) !== out.since) return null;
    const read = status(one.started.key);
    return read.kind === "answered" && read.value.status.kind === "signedIn"
      ? { started: one.started, standing: read.value }
      : null;
  };

  const underWay = (named: string): SignInOpen | null => {
    const machine = parseMachineId(named);
    if (typeof machine !== "string") return null;
    const out = signedOutOf(options.link(machine));
    if (out === null) return null;
    const live = options.signing
      .underWay({ kind: "slot", slot: out.cure.executable })
      .at(0);
    return live === undefined
      ? heldSignedIn(machine, out)
      : { started: live.started, standing: live.standing };
  };

  return {
    begin,
    complete: async (key, code) =>
      noted(key, await options.signing.complete(key, code)),
    status,
    cancel: async (key) => noted(key, await options.signing.cancel(key)),
    underWay,
  };
};
