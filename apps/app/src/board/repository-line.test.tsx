import "../../test-support/dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react"

import { answered, failed, fakeClient, type Frame } from "../../../../packages/client/src/fake"
import { TendyId, type FoldersAsked, type Json, type SettingChoice } from "../../../../packages/protocol/src/index"
import type { Board } from "../../../../packages/view/src/index"
import type { RepositoryLine } from "../../../../packages/view/src/repository"
import { drawnWith, homeBoard, SAMPLE_HOME, SAMPLE_SCENE } from "../../test-support/boards"
import { PressCallContext } from "../regions/press"
import { GardenBoard } from "./board"

afterEach(cleanup)

const MOSS = TendyId.spelled("t-moss")
const ME = "/Users/you"
const TREE: { readonly [at: string]: readonly string[] } = { [ME]: ["code"], [`${ME}/code`]: ["shelf", "tend"], [`${ME}/code/shelf`]: [], [`${ME}/code/tend`]: [] }

const line = (shown: Partial<RepositoryLine>): RepositoryLine => ({ garden: MOSS, value: "", shown: "none chosen", from: null, press: "Choose", back: null, title: "The repository moss's Tendies work in", where: "moss's machine", ...shown })

const boardWith = (repository: RepositoryLine | null): Board => ({ ...homeBoard(SAMPLE_SCENE, SAMPLE_HOME), repository })

const drawn = (repository: RepositoryLine | null, refuses: string | null) => {
  const written: SettingChoice[] = []
  const asked: FoldersAsked[] = []
  const folders = (input: FoldersAsked): Frame => {
    asked.push(input)
    const at = input.at ?? ME
    const held = TREE[at]
    return held === undefined ? failed(400, "invalid", `${at} is not there`) : answered({ at, folders: held, known: [] })
  }
  const write = (choice: SettingChoice): Frame => {
    written.push(choice)
    return refuses === null ? answered({ kind: "done", done: { written: choice.id } }) : answered({ kind: "refused", refusal: { kind: { kind: "invalid" }, why: refuses } })
  }
  const client = fakeClient({ live: [], reachable: true, stream: [], script: { "folders.list": folders, "settings.write": write } })
  const { view } = drawnWith(
    <PressCallContext.Provider value={client.call}>
      <GardenBoard board={boardWith(repository)} onAct={() => {}} seat={null} onSeat={() => {}} arranged="grid" />
    </PressCallContext.Provider>,
  )
  return { view, written, asked }
}

const lineOn = (): HTMLElement => document.querySelector("[data-repository-line]") as HTMLElement

const values = (written: readonly SettingChoice[]): readonly (readonly [string, string, Json | null])[] => written.map((one) => [one.tendy, one.id, one.value])

describe("the repository line on a garden's board", () => {
  test("with none chosen it says so beside one glyphed Choose, above the regions; no line is drawn when the board holds none", () => {
    const first = drawn(line({}), null)
    const shown = lineOn()
    expect([shown.textContent, shown.closest("[data-region]"), shown.parentElement === document.querySelector("[data-board]")]).toEqual(["Repositorynone chosenChoose", null, true])
    expect(within(shown).getByRole("button", { name: "Choose" }).querySelector("svg") === null).toBe(false)
    first.view.unmount()
    drawn(null, null)
    expect(lineOn()).toBeNull()
  })

  test("Choose opens the repository picker on the garden's machine, and the folder taken is written for that garden", async () => {
    const { view, written, asked } = drawn(line({}), null)
    fireEvent.click(within(lineOn()).getByRole("button", { name: "Choose" }))
    const picker = await waitFor(() => view.getByRole("dialog", { name: "The repository moss's Tendies work in" }))
    await waitFor(() => within(picker).getByRole("option", { name: "code" }))
    fireEvent.click(within(picker).getByRole("option", { name: "code" }))
    await waitFor(() => within(picker).getByRole("option", { name: "tend" }))
    fireEvent.click(within(picker).getByRole("option", { name: "tend" }))
    await waitFor(() => within(picker).getByRole("button", { name: "Choose tend" }))
    await act(async () => fireEvent.click(within(picker).getByRole("button", { name: "Choose tend" })))
    expect([values(written), asked[0]?.on, view.queryByRole("dialog")]).toEqual([[[MOSS, "repository", `${ME}/code/tend`]], { kind: "garden", garden: MOSS }, null])
  })

  test("an address git fetches is taken as typed", async () => {
    const { view, written } = drawn(line({}), null)
    fireEvent.click(within(lineOn()).getByRole("button", { name: "Choose" }))
    const picker = await waitFor(() => view.getByRole("dialog", { name: "The repository moss's Tendies work in" }))
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "git@github.com:you/shelf.git" } })
    await act(async () => fireEvent.click(within(picker).getByRole("button", { name: "Choose git@github.com:you/shelf.git" })))
    expect(values(written)).toEqual([[MOSS, "repository", "git@github.com:you/shelf.git"]])
  })

  test("from a garden above it names that garden, and Change writes this garden's own, even the same repository", async () => {
    const { view, written } = drawn(line({ value: `${ME}/code/shelf`, shown: `${ME}/code/shelf`, from: "from Home", press: "Change" }), null)
    expect(lineOn().textContent).toBe(`Repository${ME}/code/shelffrom HomeChange`)
    fireEvent.click(within(lineOn()).getByRole("button", { name: "Change" }))
    const picker = await waitFor(() => view.getByRole("dialog"))
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: `${ME}/code/shelf` } })
    await act(async () => fireEvent.click(within(picker).getByRole("button", { name: "Choose shelf" })))
    expect(values(written)).toEqual([[MOSS, "repository", `${ME}/code/shelf`]])
  })

  test("chosen here it offers the way back the settings rows offer, which clears this garden's own", async () => {
    const { written } = drawn(line({ value: `${ME}/code/tend`, shown: `${ME}/code/tend`, press: "Change", back: "Use what is above" }), null)
    await act(async () => fireEvent.click(within(lineOn()).getByRole("button", { name: "Use what is above" })))
    expect(values(written)).toEqual([[MOSS, "repository", null]])
  })

  test("a write the daemon refuses is shown on the line in the daemon's words", async () => {
    const why = '"the shelf" is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from'
    const { view } = drawn(line({}), why)
    fireEvent.click(within(lineOn()).getByRole("button", { name: "Choose" }))
    const picker = await waitFor(() => view.getByRole("dialog"))
    fireEvent.change(within(picker).getByRole("searchbox"), { target: { value: "the shelf" } })
    await act(async () => fireEvent.click(within(picker).getByRole("button", { name: "Choose the shelf" })))
    expect(within(lineOn()).getByRole("alert").textContent).toBe(why)
  })
})
