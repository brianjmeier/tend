import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { useMemo } from "react"
import { act, cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import type { CommandCenterItem, CommandCenterMode } from "../../../kit/src/index"

import { TendApp } from "../app/App"
import { reloadBoardPreferences } from "../boards/board-preferences"
import { createFakeTendClient, inMemoryPageFilters, type TendBoardCommentsPort, type TendClientState, type TendPageFiltersPort, type TendSessionVerbsPort } from "../../../protocol/src/client"
import type { OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import type { SessionAsk } from "../../../protocol/src/session-ask"
import type { SessionAnswerAskInput } from "../../../tend/src/index"
import { DISMISSED_WORDS, QuestionsPage } from "./QuestionsPage"
import type { BoardPlace } from "./asker-standing"
import { blankDraftOf, openAskRowsOf, useOpenAsks } from "./use-open-asks"
import { installMachineFileLinkPort, type MachineFileLinkTarget } from "../platform/machine-file-links"

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  reloadBoardPreferences()
})

const ask = (id: string, overrides: Partial<SessionAsk> = {}): SessionAsk => ({
  id,
  askedAt: "2026-10-26T09:00:00.000Z",
  raisedBy: { kind: "agent" },
  context: "Fixing the build",
  questions: [{ question: "Which branch?", options: [{ label: "main", consequence: "lands today" }, { label: "next", consequence: "waits a week" }], answer: { kind: "words" } }],
  wait: { waits: true },
  answer: null,
  ...overrides,
})

const twoMachines = (): OpenAsksListing => ({
  hosts: [
    { machine: "local", local: true, sessions: [{ id: "sess-fixer", displayName: "Fixer", stationId: "workers", stationTitle: "Workers", asks: [ask("ask:fixer")], board: null }] },
    {
      machine: "brian@dev.internal",
      local: false,
      sessions: [{
        id: "sess-reviewer",
        displayName: "Reviewer",
        stationId: "prs",
        stationTitle: "Pull requests",
        asks: [
          ask("ask:reviewer", {
            askedAt: "2026-10-26T09:05:00.000Z",
            questions: [{ question: "Merge now?", options: [{ label: "Merge", consequence: "ships it" }], answer: { kind: "words" } }],
            wait: { waits: false, assumption: "it waits for review" },
          }),
          ask("ask:signin", { askedAt: "2026-10-26T09:10:00.000Z", raisedBy: { kind: "tend", purpose: { kind: "sign-in", machine: "brian@dev.internal", program: "codex", account: "work" } }, questions: [{ question: "Sign in to codex", options: [], answer: { kind: "secret" } }] }),
        ],
        board: null,
      }],
    },
  ],
  unreachable: [],
})

const placed = (id: string, callsign: string, overrides: Partial<BoardPlace["sessions"][number]> = {}): BoardPlace["sessions"][number] => ({ id, callsign, alive: true, refs: [], createdAt: "2026-10-20T00:00:00.000Z", ...overrides })

const BOTH_ON_BOARD: readonly BoardPlace[] = [
  { id: "workers", sessions: [placed("sess-fixer", "brave-fox")] },
  { id: "prs", sessions: [placed("sess-reviewer", "calm-owl")] },
]

const sessionsWith = (overrides: Partial<TendSessionVerbsPort>): TendSessionVerbsPort => ({
  revive: async () => {},
  restart: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, alreadyDeleting: 0, refused: [] }),
  desk: async () => {},
  pin: async () => {},
  unpin: async () => {},
  answerAsk: async () => {},
  reveal: async () => {},
  askOpen: async () => ({ url: "https://example.test/sign-in" }),
  openAsks: async () => twoMachines(),
  files: { list: async () => { throw new Error("no files here") }, read: async () => { throw new Error("no files here") } },
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  archivedSince: async () => ({ sessions: [] }),
  ...overrides,
})

type CommandCenterProbe = { registered: (() => CommandCenterMode) | null; opened: CommandCenterMode[] }

const ignoredCommandCenter = { register: () => () => {}, open: () => () => {} }

const probeOf = (): CommandCenterProbe => ({ registered: null, opened: [] })

function Harness({ port, opened, sessions = [], probe = probeOf(), filters = inMemoryPageFilters(), board = BOTH_ON_BOARD, comments }: { readonly port: TendSessionVerbsPort; readonly opened: string[]; readonly sessions?: string[]; readonly probe?: CommandCenterProbe; readonly filters?: TendPageFiltersPort; readonly board?: readonly BoardPlace[]; readonly comments?: TendBoardCommentsPort }) {
  const client = useMemo(
    () => createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [] } }, { sessions: port, ...(comments === undefined ? {} : { boardComments: comments }) }),
    [port, comments],
  )
  const questions = useOpenAsks(client, client.getState().snapshot)
  return (
    <QuestionsPage
      surface={questions.surface}
      board={board}
      refusals={questions.refusals}
      onAnswer={questions.answer}
      onRefuse={questions.refuse}
      onOpenPage={(row) => questions.openPage(row, (url) => opened.push(url))}
      onOpenText={questions.openText}
      onOpenSession={(id) => sessions.push(id)}
      onOpenBoard={(id) => sessions.push(`board:${id}`)}
      onRetry={() => void questions.read()}
      onSendFrom={questions.sendFrom}
      draftOf={questions.draftOf}
      onDraft={questions.setDraft}
      commandCenter={{
        register: (mode) => {
          probe.registered = mode
          return () => {
            if (probe.registered === mode) probe.registered = null
          }
        },
        open: (mode) => {
          probe.opened.push(mode)
          return () => {}
        },
      }}
      filters={filters}
    />
  )
}

function Reader({ port }: { readonly port: TendSessionVerbsPort }) {
  const client = useMemo(
    () => createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [] } }, { sessions: port }),
    [port],
  )
  const questions = useOpenAsks(client, client.getState().snapshot)
  return (
    <>
      <button type="button" onClick={() => void questions.read()}>
        read again
      </button>
      <QuestionsPage
        surface={questions.surface}
        board={BOTH_ON_BOARD}
        refusals={questions.refusals}
        onAnswer={questions.answer}
        onRefuse={questions.refuse}
        onOpenPage={(row) => questions.openPage(row, () => {})}
        onOpenText={questions.openText}
        onOpenSession={() => {}}
        onOpenBoard={() => {}}
        onRetry={() => void questions.read()}
        onSendFrom={() => {}}
        draftOf={questions.draftOf}
        onDraft={questions.setDraft}
        commandCenter={ignoredCommandCenter}
        filters={inMemoryPageFilters()}
      />
    </>
  )
}

const flaky = () => {
  const reads: Array<() => Promise<OpenAsksListing>> = []
  let fallback: () => Promise<OpenAsksListing> = async () => twoMachines()
  return {
    port: sessionsWith({ openAsks: () => (reads.shift() ?? fallback)() }),
    next: (read: () => Promise<OpenAsksListing>) => reads.push(read),
    always: (read: () => Promise<OpenAsksListing>) => {
      fallback = read
    },
  }
}

const dropped = async () => {
  throw new Error("Tend is not answering.")
}

test("every machine's open questions stand in one list, and answering one goes to its own session with the answer verb", async () => {
  const answered: Array<{ id: string; input: SessionAnswerAskInput }> = []
  let listing = twoMachines()
  const port = sessionsWith({
    openAsks: async () => listing,
    answerAsk: async (id, input) => {
      answered.push({ id, input })
      listing = { ...listing, hosts: listing.hosts.map((host) => ({ ...host, sessions: host.sessions.map((session) => ({ ...session, asks: session.asks.filter((held) => held.id !== input.ask) })) })) }
    },
  })
  const view = render(<Harness port={port} opened={[]} />)

  const fixer = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  const reviewer = view.getByRole("form", { name: "Reviewer: Merge now?" })
  expect(within(fixer).getByText("Workers")).toBeDefined()
  expect(within(fixer).getByText("waiting")).toBeDefined()
  expect(within(reviewer).getByText("Pull requests")).toBeDefined()
  expect(within(reviewer).getByText("going on assuming: it waits for review")).toBeDefined()

  fireEvent.click(within(reviewer).getByRole("radio", { name: /Merge/ }))
  fireEvent.click(within(reviewer).getByRole("button", { name: "Answer" }))

  expect(answered).toEqual([{ id: "sess-reviewer", input: { ask: "ask:reviewer", values: ["Merge"], source: { kind: "verb" } } }])
  await waitFor(() => expect(view.queryByRole("form", { name: "Reviewer: Merge now?" })).toBeNull())
  expect(view.getByRole("form", { name: "Fixer: Which branch?" })).toBeDefined()
})

test("a question on this machine's board drafts into that board, shows it is drafted, and sends with the board's Send", async () => {
  const answered: string[] = []
  const calls: unknown[] = []
  let drafted: string[] = []
  const listing = (): OpenAsksListing => ({
    hosts: [{ machine: "local", local: true, sessions: [{ id: "sess-fixer", displayName: "Fixer", stationId: "workers", stationTitle: "Workers", asks: [ask("ask:fixer")], board: { id: "plan", name: "Plan", drafted } }] }],
    unreachable: [],
  })
  const comments: TendBoardCommentsPort = {
    draft: async (input) => { calls.push(input); drafted = ["ask:fixer"]; return { comment: "ask-answer-ask-fixer" } },
    send: async (input) => { calls.push(input); drafted = []; return { sent: ["ask-answer-ask-fixer"], kept: [] } },
    reply: async () => {},
    resolve: async () => {},
    delete: async () => {},
  }
  const port = sessionsWith({ openAsks: async () => listing(), answerAsk: async (_id, input) => { answered.push(input.ask) } })
  const view = render(<Harness port={port} opened={[]} comments={comments} />)
  const fixer = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  fireEvent.click(within(fixer).getByRole("radio", { name: /main/ }))
  fireEvent.click(within(fixer).getByRole("button", { name: "Answer" }))
  await waitFor(() => expect(within(view.getByRole("form", { name: "Fixer: Which branch?" })).getByRole("status").textContent).toBe("Drafted, send from Plan"))
  expect(calls).toEqual([{ session: "sess-fixer", board: "plan", answer: { ask: "ask:fixer", values: ["main"] } }])
  expect(answered).toEqual([])
  fireEvent.click(within(view.getByRole("form", { name: "Fixer: Which branch?" })).getByRole("button", { name: "Send from Plan" }))
  await waitFor(() => expect(calls[1]).toEqual({ session: "sess-fixer", board: "plan", to: "sess-fixer" }))
  expect(answered).toEqual([])
})

test("own words win over a chosen option, and a question left blank is refused before anything is sent", async () => {
  const answered: Array<{ id: string; input: SessionAnswerAskInput }> = []
  const view = render(<Harness port={sessionsWith({ answerAsk: async (id, input) => { answered.push({ id, input }) } })} opened={[]} />)
  const fixer = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))

  fireEvent.click(within(fixer).getByRole("button", { name: "Answer" }))
  expect(within(fixer).getByRole("alert").textContent).toBe("Answer every question.")
  expect(answered).toEqual([])

  fireEvent.click(within(fixer).getByRole("radio", { name: /main/ }))
  fireEvent.input(within(fixer).getByRole("textbox"), { target: { value: "release-7" } })
  fireEvent.click(within(fixer).getByRole("button", { name: "Answer" }))
  expect(answered).toEqual([{ id: "sess-fixer", input: { ask: "ask:fixer", values: ["release-7"], source: { kind: "verb" } } }])
  await waitFor(() => expect(view.getAllByRole("form")).toHaveLength(3))
})

test("a refused answer brings the question back with the refusal", async () => {
  const view = render(<Harness port={sessionsWith({ answerAsk: async () => { throw new Error("That question is no longer open.") } })} opened={[]} />)
  const fixer = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  fireEvent.click(within(fixer).getByRole("radio", { name: /next/ }))
  fireEvent.click(within(fixer).getByRole("button", { name: "Answer" }))
  await waitFor(() => expect(within(view.getByRole("form", { name: "Fixer: Which branch?" })).getByRole("alert").textContent).toBe("That question is no longer open."))
})

test("a sign-in question takes its code in a masked field and opens its sign-in page from the list", async () => {
  const answered: Array<{ id: string; input: SessionAnswerAskInput }> = []
  const pages: Array<{ id: string; ask: string }> = []
  const opened: string[] = []
  const view = render(
    <Harness
      port={sessionsWith({
        answerAsk: async (id, input) => { answered.push({ id, input }) },
        askOpen: async (id, ask) => {
          pages.push({ id, ask })
          return { url: "https://example.test/sign-in" }
        },
      })}
      opened={opened}
    />,
  )
  const signIn = await waitFor(() => view.getByRole("form", { name: "Reviewer: Sign in to codex" }))
  fireEvent.click(within(signIn).getByRole("button", { name: "Open the sign-in page" }))
  await waitFor(() => expect(opened).toEqual(["https://example.test/sign-in"]))
  expect(pages).toEqual([{ id: "sess-reviewer", ask: "ask:signin" }])

  fireEvent.input(within(signIn).getByLabelText("Sign in to codex"), { target: { value: "code-123" } })
  fireEvent.click(within(signIn).getByRole("button", { name: "Answer" }))
  expect(answered).toEqual([{ id: "sess-reviewer", input: { ask: "ask:signin", values: ["code-123"], source: { kind: "verb" } } }])
  await waitFor(() => expect(view.getAllByRole("form")).toHaveLength(3))
})

test("a long field shows its preview and opens its full text on the session's machine", async () => {
  const files: MachineFileLinkTarget[] = []
  const asked: Array<{ ask: string; field: string | null }> = []
  installMachineFileLinkPort({ open: async (target) => { files.push(target) } })
  const file = { type: "file" as const, machine: "local", id: "f1.txt", name: "ask-context-1.txt", mimeType: "text/plain", sizeBytes: 3000 }
  const long = ask("ask:long", { context: "Fixing the build…", files: { context: file } })
  const view = render(
    <Harness
      port={sessionsWith({
        openAsks: async () => ({ hosts: [{ machine: "local", local: true, sessions: [{ id: "sess-fixer", displayName: "Fixer", stationId: "workers", stationTitle: "Workers", asks: [long], board: null }] }], unreachable: [] }),
        askOpen: async (_id, ask, field) => {
          asked.push({ ask, field })
          return { file: { machine: "local", path: "/state/files/f1.txt" } }
        },
      })}
      opened={[]}
    />,
  )
  const card = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  expect(within(card).getAllByRole("button", { name: "Open the full text" })).toHaveLength(1)
  fireEvent.click(within(card).getByRole("button", { name: "Open the full text" }))
  await waitFor(() => expect(files).toEqual([{ machine: "local", path: "/state/files/f1.txt" }]))
  expect(asked).toEqual([{ ask: "ask:long", field: "context" }])
  installMachineFileLinkPort(undefined)
})

test("a failed read after a good one keeps every question on screen under a stale banner, and the next good read clears it", async () => {
  const reads = flaky()
  const view = render(<Reader port={reads.port} />)
  await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))

  reads.next(dropped)
  fireEvent.click(view.getByRole("button", { name: "read again" }))
  const banner = await waitFor(() => view.getByText(/^Can't reach Tend right now; these are the questions as of /))
  expect(banner.closest("[role=status]")!.textContent).toContain("Tend is not answering.")
  expect(view.getAllByRole("form")).toHaveLength(3)

  reads.next(async () => ({ hosts: [twoMachines().hosts[0]!], unreachable: [] }))
  fireEvent.click(view.getByRole("button", { name: "Retry" }))
  await waitFor(() => expect(view.getAllByRole("form")).toHaveLength(1))
  expect(view.queryByText(/^Can't reach Tend right now/)).toBeNull()
})

test("a machine the listing names as unreachable keeps its earlier questions under a note", async () => {
  const reads = flaky()
  const view = render(<Reader port={reads.port} />)
  await waitFor(() => view.getByRole("form", { name: "Reviewer: Merge now?" }))

  reads.always(async () => ({ hosts: [twoMachines().hosts[0]!], unreachable: [{ machineId: "brian@dev.internal", detail: "connection reset" }] }))
  fireEvent.click(view.getByRole("button", { name: "read again" }))
  await waitFor(() => view.getByText("brian@dev.internal is not reachable right now; answers go through when it's back."))
  expect(view.getByRole("form", { name: "Reviewer: Merge now?" })).toBeDefined()
  expect(view.getByRole("form", { name: "Fixer: Which branch?" })).toBeDefined()
})

test("a half-typed answer survives a failed read, a good read and a refused send, and is cleared once sent", async () => {
  const reads = flaky()
  let refuse = true
  const port = { ...reads.port, answerAsk: async () => {
    if (refuse) throw new Error("brian@dev.internal is out of reach.")
  } }
  const view = render(<Reader port={port} />)
  const fixer = () => view.getByRole("form", { name: "Fixer: Which branch?" })
  await waitFor(fixer)
  fireEvent.input(within(fixer()).getByRole("textbox"), { target: { value: "release-7" } })

  reads.next(dropped)
  fireEvent.click(view.getByRole("button", { name: "read again" }))
  await waitFor(() => view.getByText(/^Can't reach Tend right now/))
  fireEvent.click(view.getByRole("button", { name: "Retry" }))
  await waitFor(() => expect(view.queryByText(/^Can't reach Tend right now/)).toBeNull())
  expect((within(fixer()).getByRole("textbox") as HTMLInputElement).value).toBe("release-7")

  fireEvent.click(within(fixer()).getByRole("button", { name: "Answer" }))
  await waitFor(() => expect(within(fixer()).getByRole("alert").textContent).toBe("brian@dev.internal is out of reach."))
  expect((within(fixer()).getByRole("textbox") as HTMLInputElement).value).toBe("release-7")

  refuse = false
  fireEvent.click(within(fixer()).getByRole("button", { name: "Answer" }))
  await waitFor(() => expect(within(fixer()).queryByRole("alert")).toBeNull())
  await waitFor(() => expect((within(fixer()).getByRole("textbox") as HTMLInputElement).value).toBe(""))
})

test("the first read failing with nothing read yet shows only the failure", async () => {
  const reads = flaky()
  reads.next(dropped)
  const view = render(<Reader port={reads.port} />)
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("Tend is not answering."))
  expect(view.queryByText(/^Can't reach Tend right now/)).toBeNull()
  expect(view.queryAllByRole("form")).toHaveLength(0)
})

test("a stale surface renders its banner above the same cards", () => {
  const rows = openAskRowsOf(twoMachines())
  const view = render(
    <QuestionsPage
      surface={{ phase: "ready", rows, unreachable: [], stale: { message: "Tend is not answering.", readAt: Date.parse("2026-10-26T09:30:00.000Z") } }}
      board={BOTH_ON_BOARD}
      refusals={{}}
      onAnswer={() => {}}
      onRefuse={() => {}}
      onOpenPage={() => {}}
      onOpenText={() => {}}
      onOpenSession={() => {}}
      onOpenBoard={() => {}}
      onRetry={() => {}}
      onSendFrom={() => {}}
      draftOf={(row) => blankDraftOf(row.ask)}
      onDraft={() => {}}
      commandCenter={ignoredCommandCenter}
        filters={inMemoryPageFilters()}
    />,
  )
  expect(view.getByText(/^Can't reach Tend right now; these are the questions as of /)).toBeDefined()
  expect(view.getByRole("button", { name: "Retry" })).toBeDefined()
  expect(view.getAllByRole("form")).toHaveLength(3)
})

const cardNames = (view: ReturnType<typeof render>) => view.getAllByRole("form").map((form) => form.getAttribute("aria-label"))

test("pressing a card's session name opens that session's desk, and Open board opens it with the board in front", async () => {
  const sessions: string[] = []
  const view = render(<Harness port={sessionsWith({})} opened={[]} sessions={sessions} />)
  const reviewer = await waitFor(() => view.getByRole("form", { name: "Reviewer: Merge now?" }))
  fireEvent.click(within(reviewer).getByRole("button", { name: "Reviewer" }))
  expect(sessions).toEqual(["sess-reviewer"])
  fireEvent.click(within(reviewer).getByRole("button", { name: "Open board" }))
  expect(sessions).toEqual(["sess-reviewer", "board:sess-reviewer"])
})

const DEV_BRIAN = "brian_theoai_ai@dev-brian"

const LEAD_REF = [{ kind: "backlog-lead", id: "lead" }]

const brianListing = (): OpenAsksListing => ({
  hosts: [{
    machine: DEV_BRIAN,
    local: false,
    sessions: [{
      id: "sess-83d26bb8-d953",
      displayName: "Backlog lead",
      stationId: "backlog",
      stationTitle: "Backlog",
      asks: [ask("ask:69a37f5b-e44f-4ac3-acbd-5cbbdfe99b3e", {
        askedAt: "2026-10-22T19:00:00.000Z",
        context: "Backlog's spec worker on THE-6301 gave up after 4 tries: it was waiting on a question you never answered.",
        questions: [{ question: "What should happen to the epic?", options: [{ label: "Restore the epic", consequence: "recommended" }, { label: "Leave the epic Done", consequence: "counts as finished" }], answer: { kind: "words" } }],
      })],
      board: null,
    }],
  }],
  unreachable: [],
})

const brianBoard = (merryTernAlive: boolean): readonly BoardPlace[] => [{
  id: "backlog",
  sessions: [
    placed("sess-3fa96774-ee58", "merry-tern", { alive: merryTernAlive, refs: LEAD_REF, createdAt: "2026-10-22T18:16:08.841Z" }),
    placed("sess-83d26bb8-d953", "amber-hawk", { alive: false, refs: LEAD_REF, createdAt: "2026-10-22T18:16:21.708Z" }),
    placed("sess-f785d823-42e0", "grand-pelican", { alive: false, refs: LEAD_REF, createdAt: "2026-10-22T18:16:35.345Z" }),
  ],
}]

const BRIAN_CARD = "Backlog lead: What should happen to the epic?"

test("Brian's Backlog lead card, its asker stopped and merry-tern now leading under the same ref: the press names merry-tern and opens it, board too", async () => {
  const sessions: string[] = []
  const view = render(<Harness port={sessionsWith({ openAsks: async () => brianListing() })} opened={[]} sessions={sessions} board={brianBoard(true)} />)
  const card = await waitFor(() => view.getByRole("form", { name: BRIAN_CARD }))
  fireEvent.click(within(card).getByRole("button", { name: "Backlog lead (now merry-tern)" }))
  fireEvent.click(within(card).getByRole("button", { name: "Open board" }))
  expect(sessions).toEqual(["sess-3fa96774-ee58", "board:sess-3fa96774-ee58"])
  expect(within(card).getByText("waiting")).toBeDefined()
})

test("Brian's Backlog lead card when no lead works on: the press opens the asker itself", async () => {
  const sessions: string[] = []
  const view = render(<Harness port={sessionsWith({ openAsks: async () => brianListing() })} opened={[]} sessions={sessions} board={brianBoard(false)} />)
  const card = await waitFor(() => view.getByRole("form", { name: BRIAN_CARD }))
  fireEvent.click(within(card).getByRole("button", { name: "Backlog lead" }))
  expect(sessions).toEqual(["sess-83d26bb8-d953"])
})

test("Brian's Backlog lead card while dev-brian is out of reach names the machine in plain words and offers no press but Answer", () => {
  const answered: string[] = []
  const rows = openAskRowsOf(brianListing())
  const page = render(
    <QuestionsPage
      surface={{ phase: "ready", rows: [], unreachable: [{ machineId: DEV_BRIAN, detail: "SSH failed", rows }], stale: null }}
      board={brianBoard(true)}
      refusals={{}}
      onAnswer={(row) => answered.push(row.sessionId)}
      onRefuse={() => {}}
      onOpenPage={() => {}}
      onOpenText={() => {}}
      onOpenSession={() => {}}
      onOpenBoard={() => {}}
      onRetry={() => {}}
      onSendFrom={() => {}}
      draftOf={(row) => ({ ...blankDraftOf(row.ask), chosen: ["Restore the epic"] })}
      onDraft={() => {}}
      commandCenter={ignoredCommandCenter}
      filters={inMemoryPageFilters()}
    />,
  )
  const card = page.getByRole("form", { name: BRIAN_CARD })
  expect(within(card).getByText("Backlog lead · on dev-brian, out of reach")).toBeDefined()
  expect(within(card).getAllByRole("button").map((button) => button.textContent)).toEqual(["Answer"])
  fireEvent.click(within(card).getByRole("button", { name: "Answer" }))
  expect(answered).toEqual(["sess-83d26bb8-d953"])
})

test("an ask another session closed leaves the list", async () => {
  const closed = twoMachines()
  const listing: OpenAsksListing = { ...closed, hosts: closed.hosts.map((host) => ({ ...host, sessions: host.sessions.map((session) => ({ ...session, asks: session.asks.map((held) => held.id === "ask:fixer" ? { ...held, answer: { at: "2026-10-26T09:20:00.000Z", by: { kind: "closed" as const, closedBy: { sessionId: "sess-lead", callsign: "calm-heron" }, why: "answered in chat", elsewhere: true }, values: ["main"], delivery: { kind: "delivered" as const, at: "2026-10-26T09:20:00.000Z" } } } : held) })) })) }
  const view = render(<Harness port={sessionsWith({ openAsks: async () => listing })} opened={[]} />)
  await waitFor(() => view.getByRole("form", { name: "Reviewer: Merge now?" }))
  expect(view.queryByRole("form", { name: "Fixer: Which branch?" })).toBeNull()
})

test("a card whose asker is on no station of the board says it is gone, does not read waiting, and answering or dismissing closes it", async () => {
  const answered: Array<{ id: string; input: SessionAnswerAskInput }> = []
  let listing = twoMachines()
  const port = sessionsWith({
    openAsks: async () => listing,
    answerAsk: async (id, input) => {
      answered.push({ id, input })
      listing = { ...listing, hosts: listing.hosts.map((host) => ({ ...host, sessions: host.sessions.map((session) => ({ ...session, asks: session.asks.filter((held) => held.id !== input.ask) })) })) }
    },
  })
  const view = render(<Harness port={port} opened={[]} board={[{ id: "prs", sessions: [placed("sess-reviewer", "calm-owl")] }]} />)
  const fixer = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  expect(within(fixer).getByText("asked by Fixer, which is gone")).toBeDefined()
  expect(within(fixer).queryByText("waiting")).toBeNull()
  expect(within(fixer).queryByRole("button", { name: "Open board" })).toBeNull()
  expect(view.getByText("3 open · 1 waiting")).toBeDefined()

  fireEvent.click(within(fixer).getByRole("button", { name: "Dismiss" }))
  expect(answered).toEqual([{ id: "sess-fixer", input: { ask: "ask:fixer", values: [DISMISSED_WORDS], source: { kind: "verb" } } }])
  await waitFor(() => expect(view.queryByRole("form", { name: "Fixer: Which branch?" })).toBeNull())
})

test("a gone asker's card still takes an answer", async () => {
  const answered: string[] = []
  const view = render(<Harness port={sessionsWith({ answerAsk: async (id) => { answered.push(id) } })} opened={[]} board={[]} />)
  const fixer = await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  fireEvent.click(within(fixer).getByRole("radio", { name: /main/ }))
  fireEvent.click(within(fixer).getByRole("button", { name: "Answer" }))
  expect(answered).toEqual(["sess-fixer"])
})

test("a secret question whose asker is gone offers no Dismiss, so no words go out as its secret", async () => {
  const view = render(<Harness port={sessionsWith({})} opened={[]} board={[]} />)
  const signIn = await waitFor(() => view.getByRole("form", { name: "Reviewer: Sign in to codex" }))
  expect(within(signIn).queryByRole("button", { name: "Dismiss" })).toBeNull()
})

const rowsOf = (mode: CommandCenterMode, query = ""): CommandCenterItem[] => mode.search(query).flatMap((section) => section.rows)

const pick = (mode: CommandCenterMode, title: string, subtitle?: string): CommandCenterMode | void => {
  const row = rowsOf(mode).find((held) => held.title === title && (subtitle === undefined || held.subtitle === subtitle))
  if (row === undefined) throw new Error(`No row "${title}" in ${mode.title}`)
  let next: CommandCenterMode | void = undefined
  act(() => {
    next = row.onSelect()
  })
  return next
}

const commandModeOf = async (probe: CommandCenterProbe): Promise<CommandCenterMode> => waitFor(() => {
  if (probe.registered === null) throw new Error("The Questions page has not registered its command mode yet.")
  return probe.registered()
})

test("the page draws no switch or segmented controls; its filters live in its command mode", async () => {
  const view = render(<Harness port={sessionsWith({})} opened={[]} />)
  await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  expect(view.queryByRole("switch")).toBeNull()
  expect(view.queryByRole("radiogroup", { name: "Sort" })).toBeNull()
  expect(view.queryByRole("radiogroup", { name: "Session" })).toBeNull()
})

test("grouping by session from the command mode heads each session with its count and its questions under it", async () => {
  const probe = probeOf()
  const view = render(<Harness port={sessionsWith({})} opened={[]} probe={probe} />)
  await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  const mode = await commandModeOf(probe)
  expect(mode.search("").map((section) => section.label)).toContain("Filters")
  pick(pick(mode, "Group") as CommandCenterMode, "By session")
  await waitFor(() => expect(view.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Fixer · 1", "Reviewer · 2"]))
  const reviewerGroup = view.getByRole("group", { name: "Reviewer" })
  expect(within(reviewerGroup).getAllByRole("form")).toHaveLength(2)
  pick(pick(await commandModeOf(probe), "Group") as CommandCenterMode, "One list")
  await waitFor(() => expect(view.queryAllByRole("heading", { level: 3 })).toHaveLength(0))
})

test("a session chosen in the command mode hides other sessions' questions, All sessions brings them back, and the header keeps the full counts", async () => {
  const probe = probeOf()
  const view = render(<Harness port={sessionsWith({})} opened={[]} probe={probe} />)
  await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  expect(view.getByText("3 open · 2 waiting")).toBeDefined()
  const sessions = pick(await commandModeOf(probe), "Session") as CommandCenterMode
  pick(sessions, "Reviewer", "Pull requests · brian@dev.internal")
  await waitFor(() => expect(cardNames(view)).toEqual(["Reviewer: Merge now?", "Reviewer: Sign in to codex"]))
  expect(view.getByText("3 open · 2 waiting")).toBeDefined()
  expect(view.getByLabelText("Applied filters").textContent).toBe("Session · Reviewer (brian@dev.internal)")
  pick(pick(await commandModeOf(probe), "Session") as CommandCenterMode, "All sessions")
  await waitFor(() => expect(cardNames(view)).toHaveLength(3))
})

test("the sort chosen in the command mode reorders the list, oldest first by default, and Clear filters goes back", async () => {
  const probe = probeOf()
  const view = render(<Harness port={sessionsWith({})} opened={[]} probe={probe} />)
  await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  expect(cardNames(view)).toEqual(["Fixer: Which branch?", "Reviewer: Merge now?", "Reviewer: Sign in to codex"])
  pick(pick(await commandModeOf(probe), "Sort") as CommandCenterMode, "Newest first")
  await waitFor(() => expect(cardNames(view)).toEqual(["Reviewer: Sign in to codex", "Reviewer: Merge now?", "Fixer: Which branch?"]))
  pick(pick(await commandModeOf(probe), "Sort") as CommandCenterMode, "Waiting first")
  await waitFor(() => expect(cardNames(view)).toEqual(["Fixer: Which branch?", "Reviewer: Sign in to codex", "Reviewer: Merge now?"]))
  pick(await commandModeOf(probe), "Clear filters")
  await waitFor(() => expect(cardNames(view)).toEqual(["Fixer: Which branch?", "Reviewer: Merge now?", "Reviewer: Sign in to codex"]))
})

test("a filter set on Questions is still set after leaving the page and coming back", async () => {
  const filters = inMemoryPageFilters()
  const probe = probeOf()
  const first = render(<Harness port={sessionsWith({})} opened={[]} probe={probe} filters={filters} />)
  await waitFor(() => first.getByRole("form", { name: "Fixer: Which branch?" }))
  pick(pick(await commandModeOf(probe), "Session") as CommandCenterMode, "Reviewer", "Pull requests · brian@dev.internal")
  pick(pick(await commandModeOf(probe), "Sort") as CommandCenterMode, "Newest first")
  await waitFor(() => expect(cardNames(first)).toEqual(["Reviewer: Sign in to codex", "Reviewer: Merge now?"]))
  first.unmount()
  const again = render(<Harness port={sessionsWith({})} opened={[]} filters={filters} />)
  await waitFor(() => expect(cardNames(again)).toEqual(["Reviewer: Sign in to codex", "Reviewer: Merge now?"]))
})

const twinLeads = (): OpenAsksListing => ({
  hosts: [
    { machine: "local", local: true, sessions: [{ id: "sess-mac-lead", displayName: "backlog lead", stationId: "backlog", stationTitle: "Backlog", asks: [ask("ask:mac", { questions: [{ question: "Spec on the Mac?", options: [], answer: { kind: "words" } }] })], board: null }] },
    { machine: "devbox", local: false, sessions: [{ id: "sess-devbox-lead", displayName: "backlog lead", stationId: "backlog", stationTitle: "Backlog", asks: [ask("ask:devbox", { questions: [{ question: "Spec on the devbox?", options: [], answer: { kind: "words" } }] })], board: null }] },
  ],
  unreachable: [],
})

test("two sessions named alike on different machines are two choices with their station and machine, and choosing one shows only its questions", async () => {
  const probe = probeOf()
  const view = render(<Harness port={sessionsWith({ openAsks: async () => twinLeads() })} opened={[]} probe={probe} />)
  await waitFor(() => expect(cardNames(view)).toHaveLength(2))
  const sessions = pick(await commandModeOf(probe), "Session") as CommandCenterMode
  const leads = rowsOf(sessions).filter((row) => row.title === "backlog lead")
  expect(leads.map((row) => row.subtitle).sort()).toEqual(["Backlog · devbox", "Backlog · this machine"])
  pick(sessions, "backlog lead", "Backlog · devbox")
  await waitFor(() => expect(cardNames(view)).toEqual(["backlog lead: Spec on the devbox?"]))
})

test("the Filters button opens the same filter mode Cmd K registers", async () => {
  const probe = probeOf()
  const view = render(<Harness port={sessionsWith({})} opened={[]} probe={probe} />)
  await waitFor(() => view.getByRole("form", { name: "Fixer: Which branch?" }))
  fireEvent.click(view.getByRole("button", { name: "Filters" }))
  expect(probe.opened).toHaveLength(1)
  const shape = (mode: CommandCenterMode) => mode.search("").map((section) => [section.label, section.rows.map((row) => `${row.title}: ${row.subtitle ?? ""}`)])
  expect(shape(probe.opened[0]!)).toEqual(shape(await commandModeOf(probe)))
  expect(probe.opened[0]!.search("")[0]!.label).toBe("Filters")
})

test("Cmd K on the Questions tab shows its filters beside the usual commands, and a session chosen there filters the list", async () => {
  const state: TendClientState = { status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp/stations" }, snapshot: { revision: 1, stations: [], machinePins: [] } }
  const pageFilters = inMemoryPageFilters()
  const client = createFakeTendClient(state, { sessions: sessionsWith({ openAsks: async () => twinLeads() }), pageFilters })
  window.localStorage.setItem("tend.board", JSON.stringify({ workspace: { active: "p:questions", tree: { kind: "tile", tabs: ["p:questions"], active: "p:questions" } } }))
  reloadBoardPreferences()
  const view = render(<TendApp client={client} />)
  await view.findByRole("form", { name: "backlog lead: Spec on the devbox?" })
  fireEvent.keyDown(window, { key: "k", metaKey: true })
  const center = view.getByRole("combobox", { name: "Questions" })
  expect(view.getByText("Filters", { selector: "div" })).toBeDefined()
  expect(view.getByRole("option", { name: /^Answer open questions/ })).toBeDefined()
  fireEvent.input(center, { target: { value: "session" } })
  const leads = view.getAllByRole("option").filter((option) => option.textContent?.startsWith("backlog lead"))
  expect(leads.map((option) => option.textContent)).toEqual(["backlog leadBacklog · devbox", "backlog leadBacklog · this machine"])
  fireEvent.click(leads[0]!)
  await waitFor(() => expect(view.queryByRole("form", { name: "backlog lead: Spec on the Mac?" })).toBeNull())
  expect(view.getByRole("form", { name: "backlog lead: Spec on the devbox?" })).toBeDefined()
  expect((await pageFilters.read("questions"))?.current.clauses).toEqual([{ session: ["sess-devbox-lead"] }])
})
