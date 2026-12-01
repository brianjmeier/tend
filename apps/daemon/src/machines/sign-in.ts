import type { SignInStanding, SignInStarted } from "../../../../packages/protocol/src/index"
import type { Vars } from "../../../../packages/programs/src/environment"
import type { MachineId } from "../../../../packages/world/src/index"
import type { Link } from "../link/index"
import type { SignIns, Signing } from "../models/sign-in"

export type MachineSignIns = {
  begin(machine: MachineId): Promise<Signing<SignInStarted>>
  complete(key: string, code: string): Promise<Signing<SignInStanding>>
  status(key: string): Signing<SignInStanding>
  cancel(key: string): Promise<Signing<SignInStanding>>
}

export type MachineSignInsOptions = {
  readonly signing: SignIns
  readonly link: (machine: MachineId) => Link | null
  readonly reaches: () => readonly MachineId[]
  readonly env: () => Vars
}

export const machineSignIns = (options: MachineSignInsOptions): MachineSignIns => ({
  begin: async () => ({ kind: "refused", why: "not yet" }),
  complete: options.signing.complete,
  status: options.signing.status,
  cancel: options.signing.cancel,
})
