
import type { TendMachineFileUpload, TendUploadedFile } from "../../../protocol/src/client"

export const MAX_ATTACHED_IMAGES = 4
export const MAX_ATTACHED_FILES = 8
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

export const isImage = (file: { readonly type?: string; readonly mimeType?: string }): boolean =>
  (file.type ?? file.mimeType ?? "").startsWith("image/")

export const uploadFromFile = (
  file: File,
  note: string | null,
): { readonly upload: TendMachineFileUpload } | { readonly refusal: string } => {
  if (file.size <= 0) return { refusal: `“${file.name}” is empty.` }
  if (isImage(file) && file.size > MAX_IMAGE_BYTES) return { refusal: `“${file.name}” must be an image under 8 MiB.` }
  return {
    upload: {
      name: file.name || "file",
      mimeType: file.type || "application/octet-stream",
      content: file,
      note,
    },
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
