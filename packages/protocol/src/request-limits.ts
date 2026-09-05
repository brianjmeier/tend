/** Body limits shared by the daemon's desktop, phone, and relay transports.
 * Upload JSON holds a base64 file of up to 10 MiB; other RPCs stay small. */
export const REQUEST_BODY_BOUND = 64 * 1024
export const MACHINE_UPLOAD_REQUEST_BODY_BOUND = 16 * 1024 * 1024
export const requestBodyBound = (method: string, path: string): number =>
  method === "POST" && path === "/v1/rpc/machines.upload"
    ? MACHINE_UPLOAD_REQUEST_BODY_BOUND
    : REQUEST_BODY_BOUND

/** Upload JSON is itself base64 inside a sealed request control. Reserve
 * 64 KiB for the envelope and headers, plus its one-byte frame discriminator. */
export const REQUEST_FRAME_BOUND = Math.ceil(MACHINE_UPLOAD_REQUEST_BODY_BOUND / 3) * 4 + REQUEST_BODY_BOUND + 1
