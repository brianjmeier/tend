import { isAbsolute } from "node:path"
import { Schema } from "effect"

export const TendAbsolutePathSchema = Schema.String.pipe(
  Schema.filter(
    (value) =>
      value.length > 0 &&
      value.trim() === value &&
      !value.includes("\0") &&
      isAbsolute(value),
    { message: () => "must be an absolute path" },
  ),
)

export const TendSettingsSchema = Schema.Struct({
  appearance: Schema.Literal("light", "dark"),
  contextsDirectory: TendAbsolutePathSchema,
  repositoryPath: TendAbsolutePathSchema,
})

export type TendSettings = typeof TendSettingsSchema.Type

export const decodeTendSettings = (input: unknown) =>
  Schema.decodeUnknown(TendSettingsSchema)(input, {
    onExcessProperty: "error",
  })
