import { describe, expect, test } from "bun:test"

import { SettingId } from "./ids"
import type { ListedSetting } from "./settings"
import { findableSetting, finds, findsExactly } from "./settings-find"

const listed = (id: string, label: string, heading: string, control: ListedSetting["setting"]["control"]): ListedSetting => ({
  setting: { id: SettingId.spelled(id), path: [], label, value: null, control },
  heading,
  chosen: false,
  from: { kind: "default" },
  above: { kind: "default" },
  aboveValue: null,
  default: null,
  items: null,
  critical: null,
})

const SPENT = listed("programs.spentErrors", "Errors that mean a key is spent", "Programs", { kind: "list", titledBy: "status", shows: [], starts: { status: 0, words: "" }, fields: [{ path: ["status"], label: "Status", control: { kind: "count", least: 100, most: 599 }, when: null }, { path: ["words"], label: "Words in the error", control: { kind: "text", trims: true }, when: null }] })

const GATE = listed("gate.safety", "Safety", "Safety", { kind: "gate", options: [{ value: "reviewing", words: "Reviews each call" }, { value: "yolo", words: "Lets every call through" }] })

describe("a search over settings, the same for a Tendy's settings.read and the person's search", () => {
  test("finds a setting by a word of its label, its id, its section, an option's words or a list field's label, in any case and without accents", () => {
    const found = (find: string): readonly string[] => [SPENT, GATE].filter((one) => finds(find, findableSetting(one))).map((one) => one.setting.id)
    expect([found("spent"), found("SPENT key"), found("gate.saf"), found("programs"), found("every call"), found("status"), found("Sàfety")]).toEqual([
      ["programs.spentErrors"],
      ["programs.spentErrors"],
      ["gate.safety"],
      ["programs.spentErrors"],
      ["gate.safety"],
      ["programs.spentErrors"],
      ["gate.safety"],
    ])
  })

  test("every word must be found somewhere in the setting, and a word found nowhere finds nothing", () => {
    expect([finds("spent safety", findableSetting(SPENT)), finds("budget", findableSetting(SPENT)), finds("", findableSetting(SPENT))]).toEqual([false, false, true])
  })

  test("names a setting exactly only by its whole id", () => {
    expect([findsExactly(" programs.spentErrors ", findableSetting(SPENT)), findsExactly("programs", findableSetting(SPENT))]).toEqual([true, false])
  })
})
