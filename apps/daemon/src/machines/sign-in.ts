import type { SignInStanding, SignInStarted, SignInUnderWay } from "../../../../packages/protocol/src/index"
import type { Vars } from "../../../../packages/programs/src/environment"
import { parseMachineId, type MachineId } from "../../../../packages/world/src/index"
import type { SignInCure } from "../../../../packages/pipe/src/index"
import type { Link } from "../link/index"
import type { SignIns, Signing } from "../models/sign-in"

export type SignInOpen = Pick<SignInUnderWay, "started" | "standing">

export type MachineSignIns = {
  begin(machine: string): Promise<Signing<SignInStarted>>
  complete(key: string, code: string): Promise<Signing<SignInStanding>>
  status(key: string): Signing<SignInStanding>
  cancel(key: string): Promise<Signing<SignInStanding>>
  underWay(machine: string): SignInOpen | null
}

export type MachineSignInsOptions = {
  readonly signing: SignIns
  readonly link: (machine: MachineId) => Pick<Link, "state" | "redial"> | null
  readonly reaches: () => readonly MachineId[]
  readonly env: () => Vars
}

export const machineSignIns = (options: MachineSignInsOptions): MachineSignIns => {
  const redialSignedOut = async (executable: string): Promise<void> => {
    for (const machine of options.reaches()) {
      const linked = options.link(machine)
      const state = linked?.state() ?? null
      if (linked !== null && state !== null && state.kind === "signed-out" && state.cure.executable === executable) linked.redial()
    }
  }

  const linkOf = (named: string): Pick<Link, "state" | "redial"> | null => {
    const machine = parseMachineId(named)
    return typeof machine === "string" ? options.link(machine) : null
  }

  const cureOf = (named: string): SignInCure | null => {
    const state = linkOf(named)?.state() ?? null
    return state !== null && state.kind === "signed-out" ? state.cure : null
  }

  const open = (cure: SignInCure): SignInOpen | null => {
    const found = options.signing.underWay(cure.executable).find((one) => one.standing.status.kind === "waiting")
    return found === undefined ? null : { started: found.started, standing: found.standing }
  }

  const begin = async (named: string): Promise<Signing<SignInStarted>> => {
    const machine = parseMachineId(named)
    if (typeof machine !== "string") return { kind: "refused", why: "That is not a machine Tend knows." }
    const state = options.link(machine)?.state() ?? null
    if (state === null) return { kind: "refused", why: `This machine has no link to ${machine}.` }
    if (state.kind !== "signed-out") return { kind: "refused", why: `${machine} is not signed out, so there is nothing to sign in to.` }
    const { cure } = state
    const joined = open(cure)
    if (joined !== null) return { kind: "answered", value: joined.started }
    return options.signing.begin({ program: cure.executable, shown: cure.shown, account: { kind: "own" }, executable: cure.executable, signIn: cure.signIn, env: options.env(), slot: cure.executable, pages: { kind: "on", hosts: cure.pages }, signedIn: () => redialSignedOut(cure.executable) })
  }

  return { begin, complete: options.signing.complete, status: options.signing.status, cancel: options.signing.cancel, underWay: (machine) => {
    const cure = cureOf(machine)
    return cure === null ? null : open(cure)
  } }
}
