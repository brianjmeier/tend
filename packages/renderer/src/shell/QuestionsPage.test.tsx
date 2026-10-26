import "../../test-support/test-dom"

import { afterEach, expect, test } from "bun:test"
import { useMemo } from "react"
import { cleanup, fireEvent, render, waitFor, within } from "../../test-support/render"

import { createFakeTendClient, type TendSessionVerbsPort } from "../../../protocol/src/client"
import type { OpenAsksListing } from "../../../protocol/src/open-asks-wire"
import type { SessionAsk } from "../../../protocol/src/session-ask"
import type { SessionAnswerAskInput } from "../../../tend/src/index"
import { QuestionsPage } from "./QuestionsPage"
import { useOpenAsks } from "./use-open-asks"
import { installMachineFileLinkPort, type MachineFileLinkTarget } from "../platform/machine-file-links"

afterEach(cleanup)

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
    { machine: "local", local: true, sessions: [{ id: "sess-fixer", displayName: "Fixer", stationId: "workers", stationTitle: "Workers", asks: [ask("ask:fixer")] }] },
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
      }],
    },
  ],
  unreachable: [],
})

const sessionsWith = (overrides: Partial<TendSessionVerbsPort>): TendSessionVerbsPort => ({
  revive: async () => {},
  restart: async () => {},
  move: async () => {},
  archive: async () => {},
  restore: async () => {},
  delete: async () => {},
  deleteArchived: async () => ({ deleted: 0, alreadyDeleting: 0, refused: [] }),
  desk: async () => {},
  answerAsk: async () => {},
  reveal: async () => {},
  askOpen: async () => ({ url: "https://example.test/sign-in" }),
  openAsks: async () => twoMachines(),
  files: { list: async () => { throw new Error("no files here") }, read: async () => { throw new Error("no files here") } },
  rename: async () => {},
  send: async () => {},
  messages: async (_id, afterRevision) => ({ messages: [], nextRevision: afterRevision }),
  archived: async () => [],
  ...overrides,
})

function Harness({ port, opened }: { readonly port: TendSessionVerbsPort; readonly opened: string[] }) {
  const client = useMemo(
    () => createFakeTendClient({ status: "ready", settings: { appearance: "light", stationsDirectory: "/tmp" }, snapshot: { revision: 1, stations: [] } }, { sessions: port }),
    [port],
  )
  const questions = useOpenAsks(client, client.getState().snapshot)
  return (
    <QuestionsPage
      surface={questions.surface}
      refusals={questions.refusals}
      onAnswer={questions.answer}
      onRefuse={questions.refuse}
      onOpenPage={(row) => questions.openPage(row, (url) => opened.push(url))}
      onOpenText={questions.openText}
      onRetry={() => void questions.read()}
    />
  )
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
        openAsks: async () => ({ hosts: [{ machine: "local", local: true, sessions: [{ id: "sess-fixer", displayName: "Fixer", stationId: "workers", stationTitle: "Workers", asks: [long] }] }], unreachable: [] }),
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
