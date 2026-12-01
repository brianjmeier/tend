import type { Client } from "../../../../packages/client/src/index"
import type { SignInCalls } from "../settings/sign-in"

export const machineSignInCalls = (call: Client["call"], machine: string): SignInCalls => ({
  begin: () => call("machines.signIn.begin", { machine }),
  finish: (key, code) => call("machines.signIn.complete", { machine, key, code }),
  status: (key) => call("machines.signIn.status", { machine, key }),
  cancel: (key) => call("machines.signIn.cancel", { machine, key }),
})
