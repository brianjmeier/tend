import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

import { decodePullRequest as decodeBabysitter } from "./pr-babysitters/github-data"
import { decodePullRequest as decodeReviewer } from "./pr-reviewers/github-data"

const repository = "brianjmeier/michiadas"
const pullRequest = (statusCheckRollup: unknown[]) => ({
  number: 42,
  title: "Ship canvas",
  url: "https://github.com/brianjmeier/michiadas/pull/42",
  state: "OPEN",
  headRefName: "canvas",
  baseRefName: "main",
  isCrossRepository: false,
  statusCheckRollup,
})

describe("the copied GitHub decoders", () => {
  test("classifies the complete allow-listed CI matrix fail closed", () => {
    for (const decode of [decodeBabysitter, decodeReviewer]) {
      for (const status of [
        "EXPECTED",
        "IN_PROGRESS",
        "PENDING",
        "QUEUED",
        "REQUESTED",
        "WAITING",
      ]) {
        expect(
          decode(
            pullRequest([
              { __typename: "CheckRun", name: "test", status, conclusion: null },
            ]),
            repository,
          )?.checks.state,
        ).toBe("running")
      }
      for (const conclusion of ["NEUTRAL", "SKIPPED", "SUCCESS"]) {
        expect(
          decode(
            pullRequest([
              { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion },
            ]),
            repository,
          )?.checks.state,
        ).toBe("passing")
      }
      for (const conclusion of [
        "ACTION_REQUIRED",
        "CANCELLED",
        "FAILURE",
        "STARTUP_FAILURE",
        "STALE",
        "TIMED_OUT",
      ]) {
        expect(
          decode(
            pullRequest([
              { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion },
            ]),
            repository,
          )?.checks,
        ).toEqual({ state: "failing", failing: ["test"] })
      }
      for (const [state, expected] of [
        ["SUCCESS", "passing"],
        ["EXPECTED", "running"],
        ["PENDING", "running"],
        ["ERROR", "failing"],
        ["FAILURE", "failing"],
      ] as const) {
        expect(
          decode(
            pullRequest([{ __typename: "StatusContext", context: "deploy", state }]),
            repository,
          )?.checks.state,
        ).toBe(expected)
      }
      expect(
        decode(
          pullRequest([
            { __typename: "StatusContext", context: "deploy", state: "PENDING" },
            { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "FAILURE" },
          ]),
          repository,
        )?.checks.state,
      ).toBe("failing")
      expect(
        decode(
          pullRequest([
            { __typename: "CheckRun", name: "test", status: "FUTURE", conclusion: null },
          ]),
          repository,
        ),
      ).toBeUndefined()
    }
  })

  test("both independently copyable decoders stay identical", async () => {
    const sources = await Promise.all(
      ["pr-babysitters", "pr-reviewers"].map((name) =>
        readFile(join(import.meta.dir, name, "github-data.ts"), "utf8"),
      ),
    )
    expect(new Set(sources).size).toBe(1)
  })

  test("rejects Unicode line separators before they reach Tend names", () => {
    for (const decode of [decodeBabysitter, decodeReviewer]) {
      for (const separator of ["\u2028", "\u2029"]) {
        expect(
          decode(
            { ...pullRequest([]), title: `Ship${separator}canvas` },
            repository,
          ),
        ).toBeUndefined()
      }
    }
  })
})
