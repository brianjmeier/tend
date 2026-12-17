import type { HomeRequests } from "./requests"

export const HOME_REQUESTS: HomeRequests = {
  tendies: () => ({ procedure: "tendies.list", input: {} }),
  links: () => ({ procedure: "machines.links", input: {} }),
  write: (tendy, id, value) => ({ procedure: "settings.write", input: { tendy, id, path: [], value } }),
  writeHere: (id, value) => ({ procedure: "settings.writeHere", input: { id, path: [], value } }),
  yours: (machine) => ({ procedure: "code.yours", input: { machine } }),
  start: (parent, machine) => ({ procedure: "tendies.start", input: { name: null, role: "builder", parent, brief: "", machine, route: null, repository: null, once: null, reads: { kind: "tip" }, tells: "nobody" } }),
  say: (tendy, words, id) => ({ procedure: "tendies.say", input: { tendy, words, id, goes: "now", files: [], pointed: [] } }),
  transcript: (tendy) => ({ procedure: "tendies.transcript", input: { tendy, at: null } }),
}
