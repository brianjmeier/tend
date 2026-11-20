const ESC = 0x1b

const CSI = 0x5b

const MOST_HELD_CSI_BYTES = 4096

const BACKGROUND_RESET = [ESC, CSI, 0x34, 0x39, 0x6d] as const

const NOTHING = new Uint8Array()

export type Sanitizer = {
  readonly reset: () => Uint8Array
  readonly write: (bytes: Uint8Array) => Uint8Array
}

const isFinal = (byte: number): boolean => byte >= 0x40 && byte <= 0x7e

const isParameter = (byte: number): boolean => byte >= 0x20 && byte <= 0x3f

export const colourKeepingSanitizer = (): Sanitizer => {
  let held: number[] = []
  let streaming = false
  let streamedUnfinished = false
  return {
    reset: () => {
      const abort = streaming || streamedUnfinished ? Uint8Array.from(BACKGROUND_RESET) : NOTHING
      held = []
      streaming = false
      streamedUnfinished = false
      return abort
    },
    write: (bytes) => {
      const output: number[] = []
      for (const byte of bytes) {
        if (streaming) {
          if (byte === ESC) {
            streaming = false
            streamedUnfinished = true
            held = [byte]
          } else {
            output.push(byte)
            if (isFinal(byte)) streaming = false
          }
        } else if (held.length === 0) {
          if (byte === ESC) held.push(byte)
          else output.push(byte)
        } else if (held.length === 1) {
          held.push(byte)
          if (byte !== CSI) {
            output.push(...held)
            held = []
            streamedUnfinished = false
          }
        } else if (byte === ESC) {
          held = [byte]
        } else {
          held.push(byte)
          if (isFinal(byte) || !isParameter(byte)) {
            output.push(...held)
            held = []
            streamedUnfinished = false
          } else if (held.length > MOST_HELD_CSI_BYTES) {
            output.push(...held)
            held = []
            streaming = true
            streamedUnfinished = false
          }
        }
      }
      return Uint8Array.from(output)
    },
  }
}
