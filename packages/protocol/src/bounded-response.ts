import { readBoundedBody } from "./bounded-body"

/** Bound encoded bytes before parsing or decompression, independently of Content-Length. */
export const readBoundedResponseBytes = async (response: Response, limit: number, signal?: AbortSignal): Promise<Uint8Array> => {
  const answer = await readBoundedBody(response, limit, signal)
  signal?.throwIfAborted()
  if (answer.kind === "too-large") throw new Error("The response exceeds its encoded byte budget.")
  if (answer.kind === "unreadable") throw new Error("The response body could not be read.")
  return answer.bytes
}
export const readBoundedResponseText = async (response: Response, limit: number, signal?: AbortSignal): Promise<string> =>
  new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedResponseBytes(response, limit, signal))
