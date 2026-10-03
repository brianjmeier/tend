export const REQUEST_BODY_BOUND = 64 * 1024
export const MACHINE_UPLOAD_REQUEST_BODY_BOUND = 16 * 1024 * 1024
export const requestBodyBound = (method: string, path: string): number =>
  method === "POST" && path === "/v1/rpc/machines.upload"
    ? MACHINE_UPLOAD_REQUEST_BODY_BOUND
    : REQUEST_BODY_BOUND

export const REQUEST_FRAME_BOUND = Math.ceil(MACHINE_UPLOAD_REQUEST_BODY_BOUND / 3) * 4 + REQUEST_BODY_BOUND + 1

export const UPLOAD_DEADLINE_FLOOR_MS = 60_000
export const UPLOAD_DEADLINE_MS_PER_MIB = 2_000
export const uploadDeadlineMs = (bytes: number): number =>
  UPLOAD_DEADLINE_FLOOR_MS + Math.ceil((Math.max(0, bytes) / (1024 * 1024)) * UPLOAD_DEADLINE_MS_PER_MIB)
