const ESC = 0x1b
const CSI = 0x5b
const SGR = 0x6d
const MAX_BUFFERED_CSI_BYTES = 4096
const BACKGROUND_RESET = [ESC, CSI, 0x34, 0x39, SGR] as const

const isColorComponent = (value: string) =>
  /^\d+$/.test(value) && Number(value) <= 255
const isStandardBackground = (code: number | undefined) =>
  code !== undefined &&
  ((code >= 40 && code <= 49) || (code >= 100 && code <= 107))
const isColonBackground = (value: string) => {
  const values = value.split(":")
  return (
    values[0] === "48" &&
    ((values[1] === "5" &&
      values.length === 3 &&
      isColorComponent(values[2])) ||
      (values[1] === "2" &&
        values.length === 5 &&
        values.slice(2).every(isColorComponent)))
  )
}

const createBackgroundDetector = () => {
  let current = ""
  let invalid = false
  let values: string[] = []
  let detected = false
  let validParameters = true
  const finishValue = () => {
    const value = invalid ? "!" : current
    const code = /^\d+$/.test(value) ? Number(value) : undefined
    if (
      (isStandardBackground(code) && code !== 48) ||
      isColonBackground(value)
    ) {
      detected = true
    }
    values = [...values.slice(-4), value]
    const previous = values.at(-2)
    if (previous === "48" && value !== "5" && value !== "2") detected = true
    if (
      (values.at(-3) === "48" &&
        values.at(-2) === "5" &&
        isColorComponent(values.at(-1) ?? "")) ||
      (values.at(-5) === "48" &&
        values.at(-4) === "2" &&
        values.slice(-3).every(isColorComponent))
    ) {
      detected = true
    }
    current = ""
    invalid = false
  }
  return {
    reset: () => {
      current = ""
      invalid = false
      values = []
      detected = false
      validParameters = true
    },
    write: (byte: number) => {
      if (
        (byte < 0x30 || byte > 0x39) &&
        byte !== 0x3a &&
        byte !== 0x3b
      ) {
        validParameters = false
      }
      if (byte === 0x3b) {
        finishValue()
      } else if (current.length < 32) {
        current += String.fromCharCode(byte)
      } else {
        invalid = true
      }
    },
    finish: () => {
      finishValue()
      if (values.at(-1) === "48") detected = true
      return validParameters && detected
    },
  }
}

const sanitizeSgr = (sequence: readonly number[]): readonly number[] => {
  const parameters = String.fromCharCode(...sequence.slice(2, -1))
  if (!/^[\d;:]*$/.test(parameters)) return sequence

  const values = parameters.split(";")
  const kept: string[] = []
  for (let index = 0; index < values.length; index++) {
    const value = values[index]
    const code = /^\d+$/.test(value) ? Number(value) : undefined
    if (code === 48) {
      const mode = values[index + 1]
      const componentCount = mode === "5" ? 1 : mode === "2" ? 3 : 0
      const components = values.slice(index + 2, index + 2 + componentCount)
      if (
        componentCount > 0 &&
        components.length === componentCount &&
        components.every(isColorComponent)
      ) {
        index += componentCount + 1
        continue
      }
      if (mode === "5" || mode === "2") kept.push(value)
      continue
    }
    if (isStandardBackground(code) || isColonBackground(value)) continue
    kept.push(value)
  }

  return kept.length === 0
    ? []
    : [ESC, CSI, ...kept.join(";").split("").map((value) => value.charCodeAt(0)), SGR]
}

export const createAnsiBackgroundSanitizer = ({
  preserveBackgroundColors = false,
}: { readonly preserveBackgroundColors?: boolean } = {}) => {
  let pending: number[] = []
  let streamingCsi = false
  let mustAbortStreamedCsi = false
  const backgroundDetector = createBackgroundDetector()
  return {
    reset: (): Uint8Array => {
      const abort = streamingCsi || mustAbortStreamedCsi
        ? Uint8Array.from(BACKGROUND_RESET)
        : new Uint8Array()
      pending = []
      streamingCsi = false
      mustAbortStreamedCsi = false
      backgroundDetector.reset()
      return abort
    },
    write: (bytes: readonly number[]): Uint8Array => {
      const output: number[] = []
      for (const byte of bytes) {
        if (streamingCsi) {
          if (byte === ESC) {
            streamingCsi = false
            mustAbortStreamedCsi = true
            pending = [byte]
            backgroundDetector.reset()
            continue
          }
          output.push(byte)
          if (byte >= 0x40 && byte <= 0x7e) {
            if (byte === SGR && backgroundDetector.finish() && !preserveBackgroundColors) {
              output.push(...BACKGROUND_RESET)
            }
            streamingCsi = false
            backgroundDetector.reset()
          } else {
            backgroundDetector.write(byte)
          }
          continue
        }
        if (pending.length === 0) {
          if (byte === ESC) pending.push(byte)
          else output.push(byte)
          continue
        }
        if (pending.length === 1) {
          pending.push(byte)
          if (byte !== CSI) {
            output.push(...pending)
            pending = []
            mustAbortStreamedCsi = false
          }
          continue
        }
        if (byte === ESC) {
          pending = [byte]
          continue
        }

        pending.push(byte)
        if (byte >= 0x40 && byte <= 0x7e) {
          const sanitized = byte === SGR && !preserveBackgroundColors ? sanitizeSgr(pending) : pending
          if (sanitized.length > 0) output.push(...sanitized)
          else if (mustAbortStreamedCsi) output.push(...BACKGROUND_RESET)
          pending = []
          mustAbortStreamedCsi = false
        } else if (byte < 0x20 || byte > 0x3f) {
          output.push(...pending)
          pending = []
          mustAbortStreamedCsi = false
        } else if (pending.length > MAX_BUFFERED_CSI_BYTES) {
          backgroundDetector.reset()
          for (const parameter of pending.slice(2)) {
            backgroundDetector.write(parameter)
          }
          output.push(...pending)
          pending = []
          streamingCsi = true
          mustAbortStreamedCsi = false
        }
      }
      return Uint8Array.from(output)
    },
  }
}
