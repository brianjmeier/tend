import type { TendUploadedFile } from "../../../protocol/src/client"

export type InFlightUpload = { readonly key: string; readonly file: File; readonly upload: Promise<TendUploadedFile> }

export type AttachingSlot =
  | { readonly kind: "attached"; readonly file: TendUploadedFile }
  | { readonly kind: "attaching"; readonly key: string; readonly file: File }
  | { readonly kind: "failed"; readonly key: string; readonly file: File; readonly reason: string }

export type AttachingSend = {
  readonly key: string
  readonly words: string
  readonly slots: readonly AttachingSlot[]
}

export const attachingSendOf = (
  key: string,
  words: string,
  attached: readonly TendUploadedFile[],
  inFlight: readonly InFlightUpload[],
): AttachingSend => ({
  key,
  words,
  slots: [
    ...attached.map((file): AttachingSlot => ({ kind: "attached", file })),
    ...inFlight.map((upload): AttachingSlot => ({ kind: "attaching", key: upload.key, file: upload.file })),
  ],
})

const replaceSlot = (send: AttachingSend, key: string, next: (slot: AttachingSlot & { readonly key: string }) => AttachingSlot): AttachingSend => ({
  ...send,
  slots: send.slots.map(slot => slot.kind !== "attached" && slot.key === key ? next(slot) : slot),
})

export const slotAttached = (send: AttachingSend, key: string, file: TendUploadedFile): AttachingSend =>
  replaceSlot(send, key, slot => slot.kind === "attaching" ? { kind: "attached", file } : slot)

export const slotFailed = (send: AttachingSend, key: string, reason: string): AttachingSend =>
  replaceSlot(send, key, slot => slot.kind === "attaching" ? { kind: "failed", key, file: slot.file, reason } : slot)

export const slotRetried = (send: AttachingSend, key: string, retryKey: string): AttachingSend =>
  replaceSlot(send, key, slot => slot.kind === "failed" ? { kind: "attaching", key: retryKey, file: slot.file } : slot)

export const withoutFailed = (send: AttachingSend): AttachingSend => ({
  ...send,
  slots: send.slots.filter(slot => slot.kind !== "failed"),
})

export const failedSlots = (send: AttachingSend): readonly (AttachingSlot & { readonly kind: "failed" })[] =>
  send.slots.filter((slot): slot is AttachingSlot & { readonly kind: "failed" } => slot.kind === "failed")

export const readyFiles = (send: AttachingSend): readonly TendUploadedFile[] | null => {
  const files = send.slots.flatMap(slot => slot.kind === "attached" ? [slot.file] : [])
  return files.length === send.slots.length ? files : null
}

export const failureWords = (send: AttachingSend): string =>
  failedSlots(send).map(slot => `“${slot.file.name}” did not attach: ${slot.reason}`).join("\n")
