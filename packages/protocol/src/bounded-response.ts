import { readBoundedBody } from "./bounded-body"

/** Bound encoded bytes before parsing or decompression, independently of Content-Length. */
export const readBoundedResponseBytes = async (response: Response, limit: number): Promise<Uint8Array> => {
  const answer = await readBoundedBody(response, limit)
  if (answer.kind === "too-large") throw new Error("The response exceeds its encoded byte budget.")
  if (answer.kind === "unreadable") throw new Error("The response body could not be read.")
  return answer.bytes
}
export const readBoundedResponseText = async (response: Response, limit: number): Promise<string> =>
  new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedResponseBytes(response, limit))
