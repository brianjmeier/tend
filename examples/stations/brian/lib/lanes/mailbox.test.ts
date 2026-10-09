import { describe, expect, test } from "bun:test"
import { mailboxOf, type MailboxFile } from "./mailbox"

const fixture = () => {
  let saved: string | null = null
  let next = 0
  let failure: Error | null = null
  const file: MailboxFile = {
    read: async () => { if (failure !== null) throw failure; return saved },
    write: async (_path, text) => { if (failure !== null) throw failure; saved = text },
  }
  const io = { file, next: () => `report-${++next}` }
  return { mailbox: () => mailboxOf<{ head: string }>("reports.json", io), corrupt: (text: string) => { saved = text }, fail: (error: Error | null) => { failure = error } }
}

describe("durable report mailbox", () => {
  test("an unacknowledged report replays after restart and a known acknowledgement removes only its envelope", async () => {
    const setup = fixture()
    await setup.mailbox().file("one", { head: "a" })
    await setup.mailbox().file("two", { head: "b" })
    const reloaded = setup.mailbox()
    const pending = await reloaded.peek("one")
    expect(pending).toEqual({ id: "report-1", report: { head: "a" } })
    await reloaded.ack(pending!.id)
    expect(await setup.mailbox().peek("one")).toBeNull()
    expect(await setup.mailbox().take("two")).toEqual({ head: "b" })
  })

  test("malformed JSON cannot become an empty queue or consume a report", async () => {
    const setup = fixture()
    setup.corrupt("not-json")
    await expect(setup.mailbox().peek("worker")).rejects.toThrow()
    await expect(setup.mailbox().file("worker", { head: "a" })).rejects.toThrow()
    await expect(setup.mailbox().ack("report-1")).rejects.toThrow()
    await expect(setup.mailbox().take("worker")).rejects.toThrow()
  })

  test("a failed read leaves the report available on retry", async () => {
    const setup = fixture()
    await setup.mailbox().file("worker", { head: "a" })
    setup.fail(new Error("read refused"))
    await expect(setup.mailbox().peek("worker")).rejects.toThrow("read refused")
    setup.fail(null)
    expect(await setup.mailbox().peek("worker")).toEqual({ id: "report-1", report: { head: "a" } })
  })

  test("a repeated injected ID refuses a second file without losing the first", async () => {
    let saved: string | null = null
    const file: MailboxFile = { read: async () => saved, write: async (_path, text) => { saved = text } }
    const mailbox = mailboxOf<{ head: string }>("reports.json", { file, next: () => "same" })
    await mailbox.file("worker", { head: "a" })
    await expect(mailbox.file("worker", { head: "b" })).rejects.toThrow("unique ID")
    expect(await mailbox.peek("worker")).toEqual({ id: "same", report: { head: "a" } })
  })

  test("a migrated envelope receives an injected durable ID before it can be acknowledged", async () => {
    const setup = fixture()
    setup.corrupt(JSON.stringify([{ session: "worker", report: { head: "old" } }]))
    const reloaded = setup.mailbox()
    const pending = await reloaded.peek("worker")
    expect(pending).toEqual({ id: "report-1", report: { head: "old" } })
    expect(await setup.mailbox().peek("worker")).toEqual(pending)
    await setup.mailbox().ack(pending!.id)
    expect(await setup.mailbox().peek("worker")).toBeNull()
  })
})
