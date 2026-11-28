import { describe, expect, test } from "bun:test"

import { STORED_WAIT_MS, type ProcedureName } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { MachineId } from "../../../../packages/world/src/index"
import { forPeers } from "../machines/route"
import { phoneWay } from "../phone/door"
import { reading, type Read } from "../serve/index"
import { openWriter } from "../state/index"
import { storedOn } from "./index"

const opened = async () => {
  const fake = fakeWorld(FAKE_START)
  const writing = await openWriter({ files: fake.files, clock: fake.clock }, "/bench/state", "the stored bench")
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing))
  return { clock: fake.clock, stored: storedOn(writing.writer, fake.clock) }
}

const STORED: readonly ProcedureName[] = ["stored.read", "stored.write", "stored.next"]

const whyOf = (read: Read<unknown>): string => {
  if (read.kind === "refused") return read.why
  if (read.kind === "waits") return read.kind
  return (read.answer as { readonly refusal: { readonly why: string } }).refusal.why
}

describe("following a stored fact", () => {
  test("with nothing changed, the follow is answered with the fact as held once the wait is over", async () => {
    const { clock, stored } = await opened()
    await stored.write("folded", false)
    const heard: Read<unknown>[] = []
    void stored.next("folded", false, new AbortController().signal).then((read) => heard.push(read))
    clock.advance(STORED_WAIT_MS - 1)
    await Promise.resolve()
    const early = [...heard]
    clock.advance(1)
    await Promise.resolve()
    expect([early, heard]).toEqual([[], [{ kind: "read", answer: { value: false } }]])
  })

  test("a follow whose caller goes away is answered at once and leaves no wait behind", async () => {
    const { clock, stored } = await opened()
    const leaving = new AbortController()
    const following = stored.next("folded", null, leaving.signal)
    leaving.abort()
    expect([await following, clock.pending()]).toEqual([{ kind: "read", answer: { value: null } }, []])
  })

  test("a change to another fact does not answer the follow", async () => {
    const { clock, stored } = await opened()
    const heard: Read<unknown>[] = []
    void stored.next("folded", null, new AbortController().signal).then((read) => heard.push(read))
    await stored.write("seen", ["a card"])
    const unmoved = [...heard]
    await stored.write("folded", true)
    await Promise.resolve()
    expect([unmoved, heard, clock.pending()]).toEqual([[], [{ kind: "read", answer: { value: true } }], []])
  })
})

describe("who reaches the stored facts", () => {
  test("a phone reaches them through its door, as the app", () => {
    expect(STORED.map((name) => phoneWay("POST", `/v1/rpc/${name}`).kind)).toEqual(["app", "app", "app"])
  })

  test("a linked machine's daemon asking in the person's hand is refused, and nothing runs", async () => {
    const ran: string[] = []
    const machine = "mac" as MachineId
    const handlers = forPeers(STORED.map((name) => reading(name, "app", async () => {
      ran.push(name)
      return { kind: "read", answer: { value: null } as never }
    })), { machine, hosts: () => true, root: () => null, keptFor: () => null })
    const read = await Promise.all(handlers.map((handler) => handler.run({ key: "seen", value: true, held: null }, { kind: "app" }, new AbortController().signal)))
    expect(ran).toEqual([])
    expect(read.map(whyOf)).toEqual(
      STORED.map((name) => `mac answers no ${name} from a peer: it is about the daemon, and a peer forwards only what is about a Tendy this machine hosts`),
    )
  })
})
