import { CONVERSATION_DRAFT_MAX_BYTES } from "./wire-vocabulary"

export const REQUEST_BODY_BOUND = 64 * 1024
export const MACHINE_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024
export const MACHINE_UPLOAD_REQUEST_BODY_BOUND = Math.ceil(MACHINE_UPLOAD_CHUNK_BYTES / 3) * 4 + REQUEST_BODY_BOUND
const JSON_STRING_MAX_EXPANSION = 6
export const CONVERSATION_DRAFT_REQUEST_BODY_BOUND = REQUEST_BODY_BOUND + CONVERSATION_DRAFT_MAX_BYTES * JSON_STRING_MAX_EXPANSION
export const PAGE_CAPTURE_MAX_BYTES = 768 * 1024
export const PAGE_CAPTURE_REQUEST_BODY_BOUND = Math.ceil(PAGE_CAPTURE_MAX_BYTES / 3) * 4 + REQUEST_BODY_BOUND
export const requestBodyBound = (method: string, path: string): number => {
  if (method !== "POST") return REQUEST_BODY_BOUND
  if (path === "/v1/rpc/machines.upload.append") return MACHINE_UPLOAD_REQUEST_BODY_BOUND
  if (path === "/v1/rpc/sessions.draft") return CONVERSATION_DRAFT_REQUEST_BODY_BOUND
  if (path === "/v1/rpc/boards.capture.answer") return PAGE_CAPTURE_REQUEST_BODY_BOUND
  return REQUEST_BODY_BOUND
}

export const REQUEST_FRAME_BOUND = Math.ceil(MACHINE_UPLOAD_REQUEST_BODY_BOUND / 3) * 4 + REQUEST_BODY_BOUND + 1
export const SEALED_FRAME_PAYLOAD_BOUND = REQUEST_FRAME_BOUND + 16 + 4

export const UPLOAD_DEADLINE_FLOOR_MS = 60_000
export const UPLOAD_DEADLINE_MS_PER_MIB = 2_000
export const uploadDeadlineMs = (bytes: number): number =>
  UPLOAD_DEADLINE_FLOOR_MS + Math.ceil((Math.max(0, bytes) / (1024 * 1024)) * UPLOAD_DEADLINE_MS_PER_MIB)
