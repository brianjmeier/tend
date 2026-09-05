/** Content identity for one complete context transfer.
 *
 * The source fingerprint answers which Tend version is being prepared. This
 * digest answers a narrower question: which exact logical paths and bytes
 * crossed the machine boundary. The length-prefixed stream is unambiguous and
 * sorted without locale-dependent collation, so both daemons derive the same
 * SHA-256 on every platform.
 */

export type ContextTransferBytes = {
  readonly path: string
  readonly bytes: Uint8Array
}

const comparePaths = (
  left: ContextTransferBytes,
  right: ContextTransferBytes,
): number => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0)

export const digestContextTransferBytes = (
  files: readonly ContextTransferBytes[],
): string => {
  const digest = new Bun.CryptoHasher("sha256")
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

export const digestEncodedContextTransferFiles = (
  files: readonly { readonly path: string; readonly contents: string }[],
): string =>
  digestContextTransferBytes(
    files.map((file) => ({
      path: file.path,
      bytes: Buffer.from(file.contents, "base64"),
    })),
  )
