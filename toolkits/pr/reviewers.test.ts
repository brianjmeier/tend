import { describe, expect, test } from "bun:test"

import pr from "./index"

const declared = () => pr.settings.find((one) => String(one.id) === "pr.reviewers")

describe("the person's list of reviewers", () => {
  test("is a pull request setting that starts empty, drawn as a list of GitHub logins with add and remove", () => {
    const setting = declared()
    expect([setting?.label, setting?.default, setting?.control]).toEqual([
      "Who is asked to review",
      [],
      { kind: "list", titledBy: "login", shows: [], starts: { login: "" }, fields: [{ path: ["login"], label: "GitHub login, or org/team for a team", control: { kind: "text", trims: true }, when: null }] },
    ] as never)
  })

  test("takes GitHub logins and org/team, and refuses anything else in words naming it", () => {
    const refuses = declared()!.refuses
    expect([
      refuses([{ login: "fern-dev" }, { login: "acme/kettles" }]),
      refuses([]),
      refuses([{ login: "fern dev" }]),
      refuses([{ login: "" }]),
      refuses([{ login: "acme/kettles/tea" }]),
      refuses("fern-dev"),
    ]).toEqual([
      null,
      null,
      '"fern dev" is not a GitHub login, nor org/team for a team',
      '"" is not a GitHub login, nor org/team for a team',
      '"acme/kettles/tea" is not a GitHub login, nor org/team for a team',
      "the reviewers are a list of GitHub logins",
    ])
  })
})
