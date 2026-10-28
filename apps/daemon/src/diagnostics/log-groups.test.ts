import { expect, test } from "bun:test"
import { createLogGroups, type LogFile } from "./log-groups"

const memoryLog = () => {
  let bytes = Buffer.alloc(0)
  let ino = 1
  const file: LogFile = {
    stat: async () => ({ size: bytes.length, ino }),
    read: async (_path, start, end) => new Uint8Array(bytes.subarray(start, end)),
  }
  return {
    file,
    append: (lines: string | Uint8Array) => { bytes = Buffer.concat([bytes, typeof lines === "string" ? Buffer.from(lines) : lines]) },
    rotate: () => { bytes = Buffer.alloc(0); ino += 1 },
  }
}

const at = (second: number) => `2026-10-09T12:00:${String(second).padStart(2, "0")}.000Z`

test("keeps error lines, folding the same message whatever ids and counts it carries", async () => {
  const log = memoryLog()
  log.append([
    `${at(1)} info  Tend daemon starting: pid 4242`,
    `${at(2)} error [tend] machine brian@dev-brian request to /v1/rpc/sessions.agentInfo failed: The connection was closed.`,
    `    TypeError: The connection was closed.`,
    `        at async <anonymous> (/$bunfs/root/tend-daemon:433:10168)`,
    `${at(3)} error [tend] machine brian@dev-brian request to /v1/rpc/sessions.agentInfo failed: The connection was closed.`,
    `    TypeError: The connection was closed.`,
    `${at(4)} error [tend] session sess-bd53e245-a755 recovered after 3 failed pass(es)`,
    `${at(5)} error [tend] session sess-0aa11bb2-c3d4 recovered after 12 failed pass(es)`,
    `${at(6)} warn  [tend] actions.prs.choose answered: Not while the person is away.`,
    "",
  ].join("\n"))
  const groups = await createLogGroups({ path: "/state/daemon.log", file: log.file }).read()
  expect(groups.map((group) => [group.kind, group.count, group.message])).toEqual([
    ["error", 2, "[tend] machine brian@dev-brian request to /v1/rpc/sessions.agentInfo failed: The connection was closed."],
    ["error", 2, "[tend] session sess-0aa11bb2-c3d4 recovered after 12 failed pass(es)"],
  ])
  expect(groups[0]).toMatchObject({ firstAt: at(2), lastAt: at(3), detail: ["TypeError: The connection was closed."] })
})

test("names actions that threw, git exiting 128 and stalls, and leaves an action's own refusal out", async () => {
  const log = memoryLog()
  log.append([
    `${at(1)} error [tend] actions.prs.choose threw TypeError: Cannot read properties of undefined (reading 'head')`,
    `${at(2)} error [tend] actions.prs.pushPrepared failed: git push origin HEAD: fatal: not a git repository`,
    `${at(3)} error [tend] an answer to GET /v1/board/stream stalled for 30 s and was cut.`,
    `${at(4)} warn  [tend] actions.prs.choose answered: #3820 is an ADR: its Push is your own, from its desk.`,
    `${at(5)} warn  [tend] git fetch exited with code 128`,
    "",
  ].join("\n"))
  const groups = await createLogGroups({ path: "/state/daemon.log", file: log.file }).read()
  expect(groups.map((group) => group.kind)).toEqual(["threw", "git", "stall", "git"])
})

test("each read takes only the lines written since, holds a half-written line back, and keeps counting", async () => {
  const log = memoryLog()
  const groups = createLogGroups({ path: "/state/daemon.log", file: log.file })
  log.append(`${at(1)} error [tend] a source publication relay pass failed:\n`)
  expect((await groups.read()).map((group) => group.count)).toEqual([1])
  log.append(`${at(2)} error [tend] a source publication relay pass failed:\n${at(3)} error [tend] station reconcil`)
  expect((await groups.read()).map((group) => group.count)).toEqual([2])
  log.append(`iation failed:\n`)
  expect((await groups.read()).map((group) => [group.message, group.count])).toEqual([
    ["[tend] a source publication relay pass failed:", 2],
    ["[tend] station reconciliation failed:", 1],
  ])
})

test("a rotated log is read from its start, and the groups it already counted stay", async () => {
  const log = memoryLog()
  const groups = createLogGroups({ path: "/state/daemon.log", file: log.file })
  log.append(`${at(1)} error [tend] station reconciliation failed:\n`)
  await groups.read()
  log.rotate()
  log.append(`${at(2)} error [tend] station reconciliation failed:\n`)
  expect((await groups.read()).map((group) => group.count)).toEqual([2])
})

test("an absent log has no groups", async () => {
  const file: LogFile = { stat: async () => null, read: async () => new Uint8Array() }
  expect(await createLogGroups({ path: "/state/daemon.log", file }).read()).toEqual([])
})

test("a byte that is not UTF-8 does not move where the next read starts", async () => {
  const log = memoryLog()
  const groups = createLogGroups({ path: "/state/daemon.log", file: log.file })
  log.append(Buffer.concat([Buffer.from(`${at(1)} error [tend] child said `), Buffer.from([0xff, 0xfe]), Buffer.from("\n")]))
  await groups.read()
  log.append(`${at(2)} error [tend] station reconciliation failed:\n`)
  expect((await groups.read()).map((group) => group.message)).toEqual(["[tend] child said \uFFFD\uFFFD", "[tend] station reconciliation failed:"])
})

const undelivered = (second: number, session: string, reason: string) =>
  `${at(second)} error [tend] mail could not be delivered to "${session}":\n    The session "${session}" ${reason}\n`

test("each reason of one message is its own group, and each group counts its subjects apart (R-267)", async () => {
  const log = memoryLog()
  log.append([
    undelivered(1, "sess-aaaa1111-0001", "is compacting."),
    undelivered(2, "sess-aaaa1111-0001", "is compacting."),
    undelivered(3, "sess-aaaa1111-0001", "is compacting."),
    undelivered(4, "sess-bbbb2222-0002", "is resting — revive it first."),
    undelivered(5, "sess-bbbb2222-0002", "is resting — revive it first."),
  ].join(""))
  const groups = await createLogGroups({ path: "/state/daemon.log", file: log.file }).read()
  expect(groups.map((group) => [group.count, group.detail[0], group.subjects, group.moreSubjects])).toEqual([
    [3, 'The session "sess-aaaa1111-0001" is compacting.', [{ id: "sess-aaaa1111-0001", count: 3, firstAt: at(1), lastAt: at(3) }], 0],
    [2, 'The session "sess-bbbb2222-0002" is resting — revive it first.', [{ id: "sess-bbbb2222-0002", count: 2, firstAt: at(4), lastAt: at(5) }], 0],
  ])
})

test("a group names its pull requests, reports and machines as subjects, newest first", async () => {
  const log = memoryLog()
  log.append([
    `${at(1)} error [tend] machine brian@dev-brian request to /v1/rpc/prs.view failed for #3820:`,
    `${at(2)} error [tend] machine brian@dev-brian request to /v1/rpc/prs.view failed for #3821:`,
    "",
  ].join("\n"))
  const [group] = await createLogGroups({ path: "/state/daemon.log", file: log.file }).read()
  expect(group!.subjects.map((subject) => [subject.id, subject.count])).toEqual([["brian@dev-brian", 2], ["#3821", 1], ["#3820", 1]])
})

test("a group keeps twenty subjects and counts the rest as more", async () => {
  const log = memoryLog()
  log.append(Array.from({ length: 25 }, (_, index) => undelivered(index, `sess-${String(index).padStart(4, "0")}aaaa`, "is resting — revive it first.")).join(""))
  log.append(undelivered(30, "sess-0024aaaa", "is resting — revive it first."))
  const [group] = await createLogGroups({ path: "/state/daemon.log", file: log.file }).read()
  expect(group!.count).toBe(26)
  expect(group!.subjects).toHaveLength(20)
  expect(group!.moreSubjects).toBe(5)
})

test("a shutdown's let-gos are not grouped as trouble, while a let-go mid-run still is (R-321)", async () => {
  const log = memoryLog()
  log.append([
    `${at(1)} error [tend] a call ignored the stop and was let go:`,
    `    ForeignWorkUnjoinedError: The actions.prs.find call did not end within 1000 ms of its cancellation.`,
    `${at(10)} info  SIGTERM received; draining services.`,
    `${at(11)} warn  [tend] shutdown let go of the actions.upkeep.writeSpec call after 1 s.`,
    `${at(11)} warn  [tend] shutdown let go of the upkeep loop pass after 1 s.`,
    `${at(12)} warn  [tend] shutdown let go of the mail collection from devbox after 1 s.`,
    `${at(13)} error Shutdown did not finish cleanly.`,
    `    AggregateError: Daemon cleanup did not finish cleanly in the services phase.`,
    `${at(16)} info  Tend daemon 0.0.1-alpha.183 starting: pid 4243, machine local`,
    "",
  ].join("\n"))
  const groups = await createLogGroups({ path: "/state/daemon.log", file: log.file }).read()
  expect(groups.filter((group) => group.message.includes("let go")).map((group) => [group.count, group.message])).toEqual([
    [1, "[tend] a call ignored the stop and was let go:"],
  ])
})
