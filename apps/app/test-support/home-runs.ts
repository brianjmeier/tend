import { SettingId, type Json, type ListedSetting } from "../../../packages/protocol/src/index"

const kept = (id: string, label: string, value: Json): ListedSetting => ({ setting: { id: SettingId.spelled(id), path: [], label, value, control: { kind: "json" } }, heading: "Tend", chosen: true, from: { kind: "default" }, above: { kind: "default" }, aboveValue: value, default: value, items: null })

export const HOME_RUNS: readonly ListedSetting[] = [
  kept("programs", "Programs", [{ name: "pi", kind: "pi", machine: "local", executable: "/opt/pi", on: true }]),
  kept("models.ladders", "Models", [{ name: "main", rungs: [{ program: "pi", credential: { kind: "own" }, model: null, effort: null }], onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ["rest"] }]),
]
