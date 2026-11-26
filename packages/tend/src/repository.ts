import { REPOSITORY } from "../../protocol/src/index"
import { refusesNothing, type SettingDecl } from "./declare"

export const REPOSITORY_SETTING: SettingDecl = {
  id: REPOSITORY,
  label: "The repository this garden's Tendies work in, each in a worktree of its own",
  default: "",
  control: { kind: "repository" },
  refuses: refusesNothing,
}
