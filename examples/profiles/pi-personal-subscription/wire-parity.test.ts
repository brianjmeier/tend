import { expect, test } from "bun:test"

import { ARTIFACT_ERROR_WIRE_MESSAGES } from "../../../src/wire-vocabulary"
import { SAFE_FAILURES } from "./wire-client"

/* The pi profile cannot import the tend package — profiles are self-contained
   files copied into ~/.config — so its wire client carries its own copy of the
   failure sentences it insists on. This is the parity ratchet for the rows that
   overlap the core wire vocabulary: the profile refuses an artifact failure
   whose message does not match byte for byte, so rewording one core-side has to
   fail here rather than in the field.

   Only the artifact rows overlap. The profile also names agent and
   context-command failures, which travel the agent routes the renderer never
   calls, and its `context-unavailable` is the agent orchestrator's sentence
   ("The context is unavailable."), not the session service's ("The destination
   context is unavailable.") — same code, two different routes, deliberately
   two different sentences. */

test("the profile's artifact failures match the core wire vocabulary", () => {
  const artifactRows = Object.fromEntries(
    Object.entries(SAFE_FAILURES).filter(([code]) =>
      code.startsWith("artifact-"),
    ),
  )
  expect(artifactRows).toEqual({ ...ARTIFACT_ERROR_WIRE_MESSAGES })
})

test("the profile names every artifact failure the core can raise", () => {
  for (const code of Object.keys(ARTIFACT_ERROR_WIRE_MESSAGES)) {
    expect(Object.hasOwn(SAFE_FAILURES, code)).toBe(true)
  }
})
