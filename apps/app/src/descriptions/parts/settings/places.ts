import { refusal, type Call } from "../../../../../../packages/client/src/index"
import type { Picked, RoleId, TendyId } from "../../../../../../packages/protocol/src/index"
import { HOME_NAME, type Choice } from "../../../../../../packages/view/src/index"
import type { SecretWords } from "../../../../../../packages/view/src/machines"
import { REVIEWER_ROLE, reviewerLadders } from "../../../../../../packages/view/src/safety-setup"
import { foldersOfGarden, FOLDERS_NOWHERE, type FolderPlace } from "../../../kit/folder-picker"
import type { Picks, Recents } from "../../../kit/route-picker"
import { outcomeOf, picksOf, recentsOf } from "../../../outcome"
import type { ReadCarried } from "../../../settings/carrying"
import { SECRETS_HERE, type Place } from "../../../settings/declared"
import type { Garden } from "../../../settings/gardens"
import { MODELS_LADDERS } from "../../../settings/fallbacks"
import type { ReadMachinePicks } from "../../../settings/machine-picks"
import type { GardenAt, SettingsReaders } from "../../../settings/readers"
import type { StartsRead } from "../../../settings/safety-row"
import type { ReadStarts } from "../../../settings/starting"
import type { ReadHosts } from "../../../settings/use-hosts"
import type { ViewerClock } from "../../../transcript/turn-time"
import { hostsOf, programsOn } from "../../../use-set-up"
import type { ProgramsRead } from "../../../../../../packages/view/src/set-up"

export type PlaceCalls = {
  readonly recents: Recents
  readonly hosts: ReadHosts
  readonly programsOn: (machine: string) => Promise<ProgramsRead>
  readonly readCarried: ReadCarried
  readonly readStarts: ReadStarts
  readonly readPicks: (garden: TendyId) => ReadMachinePicks
  readonly served: (garden: TendyId) => Promise<Picks>
  readonly startsOn: (garden: TendyId, machine: string) => Promise<StartsRead>
  readonly folders: (garden: TendyId, machine: string) => FolderPlace
}

const NOT_HERE: Picks = { kind: "refused", why: "Whether a reviewer can start is read on the machine you sit at, and this window is not on one." }

export const placeCallsOn = (call: Call, here: string | null): PlaceCalls => {
  const picks = new Map<TendyId, ReadMachinePicks>()
  return {
    recents: recentsOf(call),
    hosts: () => hostsOf(call),
    programsOn: (machine) => programsOn(call, machine),
    readCarried: (garden) => call("tendies.carried", { tendy: garden }),
    readStarts: (garden) => call("tendies.starts", { tendy: garden }),
    readPicks: (garden) => {
      const made = picks.get(garden) ?? (async (machine: string) => picksOf(await call("tendies.picks", { kind: "garden", garden, machine })))
      picks.set(garden, made)
      return made
    },
    served: async (garden) => (here === null ? NOT_HERE : picksOf(await call("tendies.picks", { kind: "start", parent: garden, role: REVIEWER_ROLE, machine: here }))),
    startsOn: async (garden, machine) => {
      const outcome = outcomeOf(await call("models.startsOn", { parent: garden, role: REVIEWER_ROLE, machine }))
      if (outcome.kind === "answer") return { kind: "read", starts: outcome.answer }
      return outcome.kind === "refused" && outcome.cause !== "unreachable" ? { kind: "refused", why: outcome.why } : { kind: "unheard" }
    },
    folders: (garden, machine) => foldersOfGarden(call, garden, machine),
  }
}

const NOWHERE = "Settings drawn here read only the garden's own rows."

const PICKS_NOWHERE: Picks = { kind: "refused", why: NOWHERE }

const readNowhere: ReadMachinePicks = async () => PICKS_NOWHERE

export const PLACE_CALLS_NONE: PlaceCalls = {
  recents: { read: async () => [], note: () => {} },
  hosts: async () => ({ kind: "refused", why: NOWHERE }),
  programsOn: async () => ({ kind: "refused", why: NOWHERE }),
  readCarried: async () => refusal("invalid", NOWHERE),
  readStarts: async () => refusal("invalid", NOWHERE),
  readPicks: () => readNowhere,
  served: async () => PICKS_NOWHERE,
  startsOn: async () => ({ kind: "read", starts: { kind: "unserved" } }),
  folders: () => FOLDERS_NOWHERE,
}

export type PlaceFacts = {
  readonly home: TendyId
  readonly homeOn: string
  readonly gardens: readonly Garden[]
  readonly secrets: SecretWords
  readonly machines: readonly Choice<string>[]
  readonly roles: readonly Choice<RoleId>[]
  readonly mapRoles: readonly Choice<RoleId>[]
  readonly now: number
  readonly viewer: ViewerClock
}

export type GardenPlaces = { readonly home: TendyId; readonly atOf: (garden: TendyId) => GardenAt; readonly placeOf: (garden: TendyId) => Place }

export const gardenPlaces = (calls: PlaceCalls, facts: PlaceFacts, readers: SettingsReaders): GardenPlaces => {
  const nameOf = (at: TendyId): string => (at === facts.home ? HOME_NAME : (facts.gardens.find((garden) => garden.id === at)?.name ?? at))
  const atOf = (garden: TendyId): GardenAt => ({ id: garden, name: nameOf(garden), home: garden === facts.home })
  const keep = async (picked: Picked): Promise<void> => {
    const listing = readers.store.held(facts.home).listing
    const ladders = listing.kind === "read" ? listing.listed.find((one) => one.setting.id === MODELS_LADDERS) : undefined
    if (ladders !== undefined) await readers.store.save(readers.sourceOf(atOf(facts.home)), ladders.setting, reviewerLadders(ladders.setting.value, picked))
  }
  const choices = [{ value: facts.home, label: HOME_NAME }, ...facts.gardens.map((garden) => ({ value: garden.id, label: garden.name }))]
  const placeOf = (garden: TendyId): Place => {
    const home = garden === facts.home
    const machine = home ? facts.homeOn : (facts.gardens.find((one) => one.id === garden)?.machine ?? facts.homeOn)
    return {
      here: { kind: "chosen", at: garden },
      name: nameOf(garden),
      marks: home ? "home" : "garden",
      importsRules: home,
      nameOf,
      secrets: facts.secrets,
      secretsOn: SECRETS_HERE,
      machines: facts.machines,
      roles: facts.roles,
      mapRoles: facts.mapRoles,
      gardens: choices,
      now: facts.now,
      viewer: facts.viewer,
      recents: calls.recents,
      readPicks: calls.readPicks(garden),
      hosts: calls.hosts,
      linking: { kind: "none" },
      programsOn: calls.programsOn,
      readCarried: calls.readCarried,
      readStarts: calls.readStarts,
      reviewer: { served: calls.served, keep, startsOn: calls.startsOn },
      mcpProxy: { kind: "none" },
      yourFolder: { kind: "none" },
      folders: calls.folders(garden, machine),
    }
  }
  return { home: facts.home, atOf, placeOf }
}
