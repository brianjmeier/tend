import { speakably } from "../refusals"

/** The checks every shipped program's options get: an object with only
 *  the keys it knows, a non-empty executable, args as strings. */
export const expectOptions = (name: string, options: unknown, keys: readonly string[]): void => {
  if (options !== undefined && (typeof options !== "object" || options === null)) speakably(`${name}(...) takes an options object.`)
  for (const key of Object.keys(options ?? {})) {
    if (!keys.includes(key)) speakably(`${name}(...) does not know the key "${key}".`)
  }
}
export const expectExecutable = (name: string, executable: unknown): string => {
  if (typeof executable !== "string" || executable.length === 0) speakably(`${name}(...) needs a non-empty executable.`)
  return executable as string
}
export const expectArgs = (name: string, args: unknown): string[] => {
  if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) speakably(`${name}(...) args must be an array of strings.`)
  return args as string[]
}
