import { expect, test } from "bun:test"

import { PHONE_CALLS } from "../../protocol/src/phone"
import { AskId, TendyId } from "../../protocol/src/index"
import type { Act } from "./index"
import { actOffered, DONE_ON_THE_MAC, EVERY_CALL, offeredBy, OFFERS, refusalShown, type Offer } from "./offered"

const offers = Object.keys(OFFERS) as Offer[]

test("each offer names every call it makes, so one dropped from a list is seen", () => {
  expect(OFFERS).toEqual({
    startTendies: ["tendies.start", "tendies.picks", "models.recents", "models.recent"],
    tendTendies: ["tendies.rename", "tendies.end", "tendies.forget", "tendies.takeRole", "tendies.adopt", "tendies.startOver", "tendies.keepName", "tendies.dropName", "tendies.dropDeletion"],
    pickPrograms: ["tendies.picks", "models.recents", "models.recent", "tendies.pin", "tendies.unpin"],
    readHosting: ["tendies.hosting"],
    stopTurns: ["tendies.stop"],
    continueTurns: ["tendies.continue"],
    compactTurns: ["tendies.compact"],
    editSent: ["tendies.goBack", "tendies.withdraw"],
    attachFiles: ["files.begin", "files.append", "files.complete", "files.discard"],
    readDownloads: ["downloads.list", "downloads.again", "downloads.retry"],
    rememberJumps: ["palette.history", "palette.record"],
    readArchive: ["tendies.archived", "tendies.restore"],
    readSettings: [
      "settings.list",
      "settings.listHere",
      "settings.listOn",
      "settings.write",
      "settings.writeHere",
      "settings.writeOn",
      "settings.secret",
      "tendies.settings",
      "tendies.carried",
      "tendies.starts",
      "tendies.picks",
      "machines.links",
      "machines.press",
      "accounts.list",
      "accounts.add",
      "accounts.remove",
      "accounts.schedule",
      "code.yours",
      "folders.list",
      "mcpProxy.list",
      "mcpProxy.tools",
      "mcpProxy.signIn.begin",
      "mcpProxy.signIn.complete",
      "mcpProxy.signOut",
      "phone.state",
      "phone.pair",
      "phone.rekey",
      "phone.revoke",
    ],
    openFiles: ["machines.links"],
    reconnectMachines: ["machines.press"],
    openTerminals: ["terminals.open", "terminals.read", "terminals.write", "terminals.resize", "terminals.close"],
    setUpHome: ["tendies.startHome", "machines.hosts", "machines.programs", "machines.links", "machines.press", "settings.list", "settings.listHere", "settings.write", "settings.writeHere"],
    readHealth: ["daemon.report", "machines.links"],
    dropWaiting: ["waiting.drop"],
    arrangeBoards: ["boards.drop", "boards.discard", "boards.lock"],
    readPages: ["boards.page"],
    pressBoards: ["boards.fields", "boards.press"],
    commentPages: ["comments.send", "comments.reply", "comments.resolve"],
  })
})

test("a client that may make every call is offered everything", () => {
  expect(offers.filter((offer) => !offeredBy(EVERY_CALL)[offer])).toEqual([])
})

test("through the phone's door nothing beyond reading, sending and answering asks is offered", () => {
  const offered = offeredBy((name) => PHONE_CALLS.has(name))
  expect(offers.filter((offer) => offered[offer])).toEqual([])
})

test("an offer is made only when every call it needs may be made", () => {
  const offered = offeredBy((name) => name === "palette.history")
  const remembered = offeredBy((name) => name === "palette.history" || name === "palette.record")
  expect([offered.rememberJumps, remembered.rememberJumps, offers.filter((offer) => remembered[offer])]).toEqual([false, true, ["rememberJumps"]])
})

test("an act is let through only when what it needs is offered; opening, answering and jumping always are", () => {
  const phone = offeredBy((name) => PHONE_CALLS.has(name))
  const tendy = TendyId.spelled("t-moss")
  const acts: readonly Act[] = [
    { kind: "open", subject: { kind: "tendy", tendy } },
    { kind: "answer", ask: AskId.spelled("a-1"), replies: [] },
    { kind: "jump", tendy },
    { kind: "spawn", parent: tendy },
    { kind: "rename", tendy },
    { kind: "archive", tendy },
    { kind: "dropWaiting", waiting: "w-1" },
    { kind: "lock", tendy },
  ]
  expect([acts.map((act) => actOffered(act, phone)), acts.every((act) => actOffered(act, offeredBy(EVERY_CALL)))]).toEqual([[true, true, true, false, false, false, false, false], true])
})

test("a refusal from the phone's door reads as one plain sentence; any other refusal keeps its words", () => {
  expect([refusalShown("unauthorized", "palette.history is not one a phone may call"), refusalShown("unauthorized", "the credential is not the app's"), refusalShown("invalid", "is not one a phone may call")]).toEqual([DONE_ON_THE_MAC, "the credential is not the app's", "is not one a phone may call"])
})
