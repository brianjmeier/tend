import type { TendMachineFileUpload } from "./client"
import { MACHINE_UPLOAD_CHUNK_BYTES } from "./request-limits"

export type MachineFileUploadStart = {
  readonly machine: string
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly note: string | null
}

export type MachineFileUploadPiece = {
  readonly machine: string
  readonly upload: string
  readonly offset: number
  readonly bytes: Uint8Array
}

export type MachineFileUploadEnd = { readonly machine: string; readonly upload: string }

export type MachineFileUploadPort<Stored> = {
  readonly begin: (start: MachineFileUploadStart) => Promise<string>
  readonly append: (piece: MachineFileUploadPiece) => Promise<void>
  readonly complete: (end: MachineFileUploadEnd) => Promise<Stored>
}

export const uploadMachineFile = async <Stored>(
  port: MachineFileUploadPort<Stored>,
  machine: string,
  { name, mimeType, note, content }: TendMachineFileUpload,
): Promise<Stored> => {
  const upload = await port.begin({ machine, name, mimeType, sizeBytes: content.size, note })
  for (let offset = 0; offset < content.size; offset += MACHINE_UPLOAD_CHUNK_BYTES) {
    const bytes = new Uint8Array(await content.slice(offset, offset + MACHINE_UPLOAD_CHUNK_BYTES).arrayBuffer())
    await port.append({ machine, upload, offset, bytes })
  }
  return port.complete({ machine, upload })
}
