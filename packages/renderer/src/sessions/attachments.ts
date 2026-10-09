
import type { TendMachineFileUpload, TendUploadedFile } from "../../../protocol/src/client"

export const MAX_ATTACHED_IMAGES = 4
export const MAX_ATTACHED_FILES = 8
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_FILE_BYTES = 10 * 1024 * 1024

const fileData = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let binary = ""
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

export const isImage = (file: { readonly type?: string; readonly mimeType?: string }): boolean =>
  (file.type ?? file.mimeType ?? "").startsWith("image/")

export const uploadFromFile = async (
  file: File,
  note: string | null,
): Promise<{ readonly upload: TendMachineFileUpload } | { readonly refusal: string }> => {
  const limit = isImage(file) ? MAX_IMAGE_BYTES : MAX_FILE_BYTES
  if (file.size <= 0 || file.size > limit) {
    return {
      refusal: isImage(file)
        ? `“${file.name}” must be a readable image under 8 MiB.`
        : `“${file.name}” must be a readable file between 1 byte and 10 MiB.`,
    }
  }
  try {
    return {
      upload: {
        name: file.name || "file",
        mimeType: file.type || "application/octet-stream",
        sizeBytes: file.size,
        data: await fileData(file),
        note,
      },
    }
  } catch {
    return { refusal: `“${file.name}” could not be read.` }
  }
}

export const admit = (
  files: Iterable<File>,
  held: { readonly files: number; readonly images: number },
): { readonly chosen: File[]; readonly refusedImages: number; readonly refusedFiles: number } => {
  let room = Math.max(0, MAX_ATTACHED_FILES - held.files)
  let imageRoom = Math.max(0, MAX_ATTACHED_IMAGES - held.images)
  const chosen: File[] = []
  let refusedImages = 0
  let refusedFiles = 0
  for (const file of files) {
    if (room === 0) {
      refusedFiles += 1
      continue
    }
    if (isImage(file)) {
      if (imageRoom === 0) {
        refusedImages += 1
        continue
      }
      imageRoom -= 1
    }
    room -= 1
    chosen.push(file)
  }
  return { chosen, refusedImages, refusedFiles }
}

export const pastedFiles = (data: DataTransfer): File[] =>
  [...data.items]
    .filter((item) => item.kind === "file")
    .map((item) => item.getAsFile())
    .filter((file): file is File => file !== null)

export const attachmentLabel = (file: TendUploadedFile): string =>
  `${file.name} · ${Math.max(1, Math.round(file.sizeBytes / 1024))}kb`
