/** Red integration gate: the existing two-artifact Linux build cannot launch
 * the phone-only transient service. Keep this test separate from the green
 * probe custody primitives until the artifact and daemon-sidecar owners wire
 * the dedicated entry; never substitute the full daemon bundle. */
import { createHash } from "node:crypto"
import { expect, test } from "bun:test"

import { describeLinuxArtifact } from "./artifact-generation"

test("the active Linux artifact descriptor pins a distinct phone-only bundle before any transient probe may run", () => {
  const runtimeArchive = new TextEncoder().encode("runtime archive")
  const runtime = new TextEncoder().encode("runtime")
  const daemonBundle = new TextEncoder().encode("full daemon with hosting")
  const phoneProbeBundle = new TextEncoder().encode("phone-only process with no hosting or session children")
  const descriptor = describeLinuxArtifact({ runtimeArchive, runtime, daemonBundle, phoneProbeBundle } as Parameters<typeof describeLinuxArtifact>[0])
  expect(descriptor).toHaveProperty("phoneProbeBundle", {
    sha256: createHash("sha256").update(phoneProbeBundle).digest("hex"),
    bytes: phoneProbeBundle.byteLength,
  })
})
