import { RoleId } from "../../../../packages/protocol/src/index";

export const SETTINGS_ROLE = RoleId.spelled("settings");

export const TEND_PLANTS: readonly RoleId[] = [SETTINGS_ROLE];

export const TEND_GIVES_WORDS =
  "is the role of the gardens Tend keeps for Settings, and Tend alone gives it";
