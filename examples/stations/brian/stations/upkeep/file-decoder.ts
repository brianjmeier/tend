import { isInstant, isRecord, isString, isStringArray } from "./lib/decode"

export const decoderRefusing = (refusal: string) => {
  const refused = (): never => { throw new Error(refusal) }
  const text = (value: unknown): string => isString(value) ? value : refused()
  const instant = (value: unknown): number => isInstant(value) ? value : refused()
  return {
    refused,
    text,
    instant,
    record: (value: unknown): Record<string, unknown> => isRecord(value) ? value : refused(),
    textOrNull: (value: unknown): string | null => value === null ? null : text(value),
    instantOrNull: (value: unknown): number | null => value === null ? null : instant(value),
    list: (value: unknown): readonly unknown[] => Array.isArray(value) ? value : refused(),
    texts: (value: unknown): readonly string[] => isStringArray(value) ? value : refused(),
    flag: (value: unknown): boolean => typeof value === "boolean" ? value : refused(),
    oneOf: <K extends string>(value: unknown, allowed: readonly K[]): K => (allowed as readonly unknown[]).includes(value) ? value as K : refused(),
  }
}
