import { refusesNothing, type SettingDeclaration } from "tend"

export const REVIEWERS_SETTING: SettingDeclaration = { id: "pr.reviewers", label: "Who is asked to review", default: [], control: { kind: "json" }, refuses: refusesNothing }
