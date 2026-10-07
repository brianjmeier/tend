export type CodemodeResult = {
  readonly failed: boolean
  readonly wallTime: string | null
  readonly output: string
}

const STATUS = /^Script (completed|failed|errored|error|timed out|aborted|cancelled)\b/i
const WALL_TIME = /^Wall time:?\s*(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|seconds?)\s*$/i
const OUTPUT = /^Output:[ \t]?/

export const readCodemodeResult = (text: string): CodemodeResult => {
  const lines = text.split("\n")
  const status = STATUS.exec(lines[0] ?? "")
  const afterStatus = status === null ? 0 : 1
  const wall = WALL_TIME.exec(lines[afterStatus] ?? "")
  const afterWall = wall === null ? afterStatus : afterStatus + 1
  const marked = OUTPUT.test(lines[afterWall] ?? "")
  const rest = lines.slice(afterWall)
  const inline = marked ? rest[0]!.replace(OUTPUT, "") : ""
  const output = marked ? [...(inline === "" ? [] : [inline]), ...rest.slice(1)].join("\n") : rest.join("\n")
  return {
    failed: status !== null && status[1]!.toLowerCase() !== "completed",
    wallTime: wall === null ? null : `${wall[1]}${wall[2]!.toLowerCase().startsWith("m") ? "ms" : "s"}`,
    output: output.trim() === "" ? "" : output,
  }
}
