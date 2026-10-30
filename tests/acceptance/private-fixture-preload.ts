import { closeSync, fstatSync, fsyncSync, ftruncateSync, lstatSync, openSync, realpathSync, writeSync } from "node:fs"
import { join } from "node:path"
import { createFixtureLeaseClient, type FixtureLeaseAck, type FixtureLeaseIdentity, type FixtureLeaseTiming } from "./private-fixture-lease"
import { signedFixtureRelease } from "./private-fixture-lease-owner"

const home = process.env.TEND_FIXTURE_LEASE_HOME!
const socket = process.env.TEND_FIXTURE_LEASE_SOCKET!
const identity: FixtureLeaseIdentity = {
  home, sessionId: process.env.TEND_FIXTURE_LEASE_SESSION!, receipt: process.env.TEND_FIXTURE_LEASE_RECEIPT!, token: process.env.TEND_FIXTURE_LEASE_TOKEN!,
  participant: process.env.TEND_FIXTURE_LEASE_PARTICIPANT!, incarnation: process.env.TEND_FIXTURE_LEASE_INCARNATION!,
}
const releaseFile = process.env.TEND_FIXTURE_LEASE_RELEASE!
const timing = JSON.parse(process.env.TEND_FIXTURE_LEASE_TIMING!) as FixtureLeaseTiming
if ([timing.grantMs, timing.renewEveryMs, timing.requestMs, timing.releaseProofMs].some((value) => !Number.isSafeInteger(value) || value <= 0)) throw new Error("Private fixture lease timing is invalid.")
const releases = join(home, "lease-releases")
const directory = lstatSync(releases)
const file = lstatSync(releaseFile)
if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== process.getuid?.() || (directory.mode & 0o777) !== 0o700 || realpathSync(releases) !== releases ||
  releaseFile !== join(releases, `${identity.sessionId}.${identity.participant}.${identity.incarnation}.json`) || !file.isFile() || file.isSymbolicLink() || file.uid !== process.getuid?.() || file.nlink !== 1 || (file.mode & 0o777) !== 0o600) throw new Error("Private fixture release file lost its owner.")
process.on("exit", () => {
  const fd = openSync(releaseFile, "r+")
  try {
    const current = fstatSync(fd)
    if (!current.isFile() || current.ino !== file.ino || current.dev !== file.dev || current.uid !== file.uid || current.nlink !== 1 || (current.mode & 0o777) !== 0o600) throw new Error("Private fixture release file changed ownership.")
    ftruncateSync(fd, 0)
    writeSync(fd, JSON.stringify(signedFixtureRelease(identity)))
    fsyncSync(fd)
  } finally { closeSync(fd) }
})
const lease = createFixtureLeaseClient(identity, timing, {
  now: () => performance.now(),
  timers: { setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) },
  request: async (input, signal): Promise<FixtureLeaseAck> => {
    const response = await fetch("http://tend.local/lease", { unix: socket, method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${identity.token}` }, body: JSON.stringify(input), signal })
    const result = await response.json() as FixtureLeaseAck & { error?: string }
    if (!response.ok) throw new Error(result.error ?? "Private fixture lease was refused.")
    return result
  },
  selfStop: () => process.exit(0),
})
await lease.start()
