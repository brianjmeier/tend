import { SettingId } from "../../../../packages/protocol/src/index"

export const MODELS_RELEASE = SettingId.spelled("models.release")

const NEVER = "never"

export const releaseWords = (option: string): string => (option === NEVER ? NEVER : `after ${option} minutes idle`)
