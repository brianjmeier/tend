import type { ProcedureName } from "../../protocol/src/index"
import type { Act } from "./index"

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
  readHealth: ["daemon.report", "machines.links"],
  dropWaiting: ["waiting.drop"],
  arrangeBoards: ["boards.drop", "boards.discard", "boards.lock"],
} as const satisfies Readonly<Record<string, readonly ProcedureName[]>>

export type Offer = keyof typeof OFFERS

export type Offered = Readonly<Record<Offer, boolean>>

export type MayCall = (name: ProcedureName) => boolean

export const EVERY_CALL: MayCall = () => true

export const offeredBy = (may: MayCall): Offered => Object.fromEntries(Object.entries(OFFERS).map(([offer, needs]) => [offer, needs.every(may)])) as Offered

const ACT_NEEDS: Readonly<Record<Act["kind"], Offer | null>> = {
  open: null,
  close: null,
  answer: null,
  dismiss: null,
  jump: null,
  settings: null,
  rename: "tendTendies",
  keepName: "tendTendies",
  dropName: "tendTendies",
  forget: "tendTendies",
  dropDeletion: "tendTendies",
  move: "tendTendies",
  adopt: "tendTendies",
  restart: "tendTendies",
  archive: "tendTendies",
  spawn: "startTendies",
  drop: "arrangeBoards",
  discard: "arrangeBoards",
  lock: "arrangeBoards",
  dropWaiting: "dropWaiting",
}

export const actOffered = (act: Pick<Act, "kind">, offered: Offered): boolean => {
  const needs = ACT_NEEDS[act.kind]
  return needs === null || offered[needs]
}

export const DONE_ON_THE_MAC = "This is done on the Mac."

const REFUSED_AT_THE_DOOR = / is not one a phone may call$/

export const refusalShown = (kind: string, why: string): string => (kind === "unauthorized" && REFUSED_AT_THE_DOOR.test(why) ? DONE_ON_THE_MAC : why)
