import "../../test-support/dom"

import { afterEach, expect, test } from "bun:test"
import { cleanup, render } from "@testing-library/react"

import { Status } from "./status"

afterEach(cleanup)

const dotOf = (status: HTMLElement): readonly string[] => status.querySelector("[aria-hidden]")!.className.split(" ").filter((one) => one.startsWith("bg-"))

test("a status reads as its words alone, with a dot whose colour its tone sets: accent when fine, amber when it needs you, the strong line when off", () => {
  const view = render(
    <>
      <Status tone="fine" words="signed in" />
      <Status tone="needs" words="signed out" />
      <Status tone="off" words="unknown" />
    </>,
  )
  const shown = [...view.container.querySelectorAll<HTMLElement>("[data-status]")]
  expect(shown.map((one) => [one.getAttribute("data-tone"), one.textContent, dotOf(one)])).toEqual([
    ["fine", "signed in", ["bg-accent"]],
    ["needs", "signed out", ["bg-amber"]],
    ["off", "unknown", ["bg-line-strong"]],
  ])
})
