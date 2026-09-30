/** Content identity for one complete station transfer.
 *
 * The source fingerprint answers which Tend version is being prepared. This
 * digest answers a narrower question: which exact logical paths and bytes
 * crossed the machine boundary. The length-prefixed stream is unambiguous and
 * sorted without locale-dependent collation, so both daemons derive the same
 * SHA-256 on every platform.
 */

export type StationTransferBytes = {
  readonly path: string
  readonly bytes: Uint8Array
}

const comparePaths = (
  left: StationTransferBytes,
  right: StationTransferBytes,
): number => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0)

export const digestStationTransferBytes = (
  files: readonly StationTransferBytes[],
): string => {
  const digest = new Bun.CryptoHasher("sha256")
  /* The format's name from before the station rename: every stored digest
     was taken under it, so it is a constant, not a word to update. */
  digest.update("tend-context-transfer-v1\0")
  for (const file of [...files].sort(comparePaths)) {
    const path = Buffer.from(file.path, "utf8")
    digest.update(String(path.byteLength) + ":")
    digest.update(path)
    digest.update(String(file.bytes.byteLength) + ":")
    digest.update(file.bytes)
  }
  return digest.digest("hex")
}

export const digestEncodedStationTransferFiles = (
  files: readonly { readonly path: string; readonly contents: string }[],
): string =>
  digestStationTransferBytes(
    files.map((file) => ({
      path: file.path,
      bytes: Buffer.from(file.contents, "base64"),
    })),
  )
