import { WAITS } from "./waits";
export const COUNT_VOICE = {
  quiet: "font-mono text-fact text-faint",
  loud: `rounded-full px-[7px] py-px font-mono text-fact font-medium ${WAITS.count}`,
} as const;
