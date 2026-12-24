import {
  tendJobId,
  type ListedSetting,
} from "../../../../packages/protocol/src/index";

const SAFETY = tendJobId("safety");

export const isSafetys = (listed: ListedSetting): boolean =>
  listed.job.id === SAFETY;
