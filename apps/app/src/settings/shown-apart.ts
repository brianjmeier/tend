import {
  OVERLAY_KEYS_SETTING,
  OVERLAY_ON_SETTING,
} from "../../../../packages/protocol/src/overlay";
import type { ListedSetting } from "../../../../packages/protocol/src/index";
import { APPEARANCE_SETTING } from "./appearance";
import { PHONE_SETTINGS } from "./phone-section";

const KEYBOARDS_OWN: ReadonlySet<string> = new Set([
  OVERLAY_ON_SETTING,
  OVERLAY_KEYS_SETTING,
]);

export const shownApart = (one: ListedSetting): boolean =>
  one.setting.id === APPEARANCE_SETTING ||
  PHONE_SETTINGS.has(one.setting.id) ||
  KEYBOARDS_OWN.has(one.setting.id);
