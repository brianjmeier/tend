import type { ProcedureName } from "../../protocol/src/index"

export const OFFERS = {
  startTendies: ["tendies.start"],
  tendTendies: ["tendies.rename", "tendies.end", "tendies.forget", "tendies.takeRole", "tendies.adopt", "tendies.startOver", "tendies.keepName", "tendies.dropName", "tendies.dropDeletion"],
  pickPrograms: ["tendies.picks", "models.recents", "models.recent"],
  readHosting: ["tendies.hosting"],
  stopTurns: ["tendies.stop"],
  attachFiles: ["files.begin", "files.append", "files.complete", "files.discard"],
  readDownloads: ["downloads.list", "downloads.again", "downloads.retry"],
  rememberJumps: ["palette.history", "palette.record"],
  readArchive: ["tendies.archived", "tendies.restore"],
  readSettings: ["settings.list", "settings.listHere", "settings.write", "settings.writeHere"],
  linkMachines: ["machines.links", "machines.press"],
  openTerminals: ["terminals.open"],
  setUpHome: ["tendies.startHome", "machines.hosts", "machines.programs"],
} as const satisfies Readonly<Record<string, readonly ProcedureName[]>>

export type Offer = keyof typeof OFFERS

export type Offered = Readonly<Record<Offer, boolean>>

export type MayCall = (name: ProcedureName) => boolean

export const EVERY_CALL: MayCall = () => true

export const offeredBy = (may: MayCall): Offered => Object.fromEntries(Object.entries(OFFERS).map(([offer, needs]) => [offer, needs.every(may)])) as Offered
