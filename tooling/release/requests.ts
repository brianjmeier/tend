import type { InputOf, Json, ProcedureName, RoleId, SayId, SettingId, TendyId } from "../../packages/protocol/src/index"

export type HomeRequest = { readonly procedure: string; readonly input: unknown }

export type HomeRequests = {
  readonly tendies: () => HomeRequest
  readonly links: () => HomeRequest
  readonly write: (tendy: string, id: string, value: unknown) => HomeRequest
  readonly writeHere: (id: string, value: unknown) => HomeRequest
  readonly yours: (machine: string) => HomeRequest
  readonly start: (parent: string, machine: string) => HomeRequest
  readonly say: (tendy: string, words: string, id: string) => HomeRequest
  readonly transcript: (tendy: string) => HomeRequest
}

const asked = <N extends ProcedureName>(procedure: N, input: InputOf<N>): HomeRequest => ({ procedure, input })

export const HOME_REQUESTS: HomeRequests = {
  tendies: () => asked("tendies.list", {}),
  links: () => asked("machines.links", {}),
  write: (tendy, id, value) => asked("settings.write", { tendy: tendy as TendyId, id: id as SettingId, path: [], value: value as Json }),
  writeHere: (id, value) => asked("settings.writeHere", { id: id as SettingId, path: [], value: value as Json }),
  yours: (machine) => asked("code.yours", { machine }),
  start: (parent, machine) => asked("tendies.start", { name: null, role: "builder" as RoleId, parent: parent as TendyId, brief: "", machine, route: null, works: { kind: "garden" }, once: null, reads: { kind: "tip" }, tells: "nobody" }),
  say: (tendy, words, id) => asked("tendies.say", { tendy: tendy as TendyId, words, id: id as SayId, goes: "now", files: [], pointed: [] }),
  transcript: (tendy) => asked("tendies.transcript", { tendy: tendy as TendyId, at: null }),
}
