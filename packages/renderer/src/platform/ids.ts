export { IdsContext, useMintId } from "../../../kit/src/ids"

/** A fresh id for this renderer's own use. `crypto.randomUUID` is only
 *  there in a secure context, and the phone harness on a LAN address is
 *  not one. */
export const mintId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)
