/** Authenticated SSH reads used by the later phone cutover. The probe is a
 * distinct descriptor-pinned artifact, never the normal daemon bundle. */

import { LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES } from "./artifact-generation"

const DIGEST = /^[0-9a-f]{64}$/
const UID = /^(0|[1-9][0-9]{0,9})$/

export const PHONE_PROBE_ARTIFACT_PROVED = "tend-phone-probe-artifact-v1\n"

export const phoneProbeArtifactProofCommand = (input: {
  readonly runtimePath: string
  readonly activeDirectory: string
  readonly ownerUid: string
  readonly digest: string
  readonly bytes: number
}): readonly string[] => {
  if (!input.runtimePath.startsWith("/") || input.runtimePath.includes("\0") ||
      !input.activeDirectory.startsWith("/") || !input.activeDirectory.endsWith("/active") ||
      /[\r\n\0]/.test(input.activeDirectory) || !UID.test(input.ownerUid) ||
      !DIGEST.test(input.digest) || !Number.isSafeInteger(input.bytes) ||
      input.bytes <= 0 || input.bytes > LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES) {
    throw new Error("The phone-only probe artifact proof was refused.")
  }
  return [input.runtimePath, "--eval", String.raw`
const { createHash } = await import("node:crypto");
const { lstat, open } = await import("node:fs/promises");
const [active, uidText, digest, bytesText] = process.argv.slice(-4);
const refuse = () => { throw new Error("The phone-only probe artifact proof was refused.") };
if (!active.startsWith("/") || !active.endsWith("/active") || /[\r\n\0]/.test(active) ||
    !/^(0|[1-9][0-9]{0,9})$/.test(uidText) || !/^[0-9a-f]{64}$/.test(digest) ||
    !/^[1-9][0-9]*$/.test(bytesText)) refuse();
const uid = Number(uidText), bytes = Number(bytesText);
if (!Number.isSafeInteger(bytes) || bytes > 8388608) refuse();
const directory = await lstat(active);
if (!directory.isDirectory() || directory.isSymbolicLink() || directory.uid !== uid ||
    (directory.mode & 511) !== 448) refuse();
const path = active + "/phone-probe.mjs";
const stat = await lstat(path);
if (!stat.isFile() || stat.isSymbolicLink() || stat.uid !== uid ||
    (stat.mode & 511) !== 384 || stat.nlink !== 1 || stat.size !== bytes) refuse();
const handle = await open(path, "r"); let source;
try {
  const opened = await handle.stat();
  if (opened.dev !== stat.dev || opened.ino !== stat.ino || opened.size !== stat.size ||
      opened.mtimeMs !== stat.mtimeMs || opened.ctimeMs !== stat.ctimeMs) refuse();
  source = await handle.readFile();
  const after = await handle.stat();
  if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) refuse();
} finally { await handle.close() }
if (source.byteLength !== bytes || createHash("sha256").update(source).digest("hex") !== digest) refuse();
process.stdout.write("tend-phone-probe-artifact-v1\n");
`, input.activeDirectory, input.ownerUid, input.digest, String(input.bytes)]
}
