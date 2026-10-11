import { uploadMachineFile } from "../../../../packages/protocol/src/machine-file-upload"
import type { UploadedFile } from "../../../../packages/tend/src/index"
import type { MachineFileStore } from "../machines/machine-files"

export const uploadTestFile = (
  files: Pick<MachineFileStore, "begin" | "append" | "complete">,
  file: { machine: string; name: string; mimeType: string; sizeBytes: number; data: string; note: string | null },
): Promise<UploadedFile> => {
  const bytes = Buffer.from(file.data, "base64")
  if (bytes.byteLength !== file.sizeBytes) throw new Error(`${file.name} holds ${String(bytes.byteLength)} bytes, not ${String(file.sizeBytes)}.`)
  return uploadMachineFile(files, file.machine, { name: file.name, mimeType: file.mimeType, note: file.note, content: new Blob([bytes]) })
}
