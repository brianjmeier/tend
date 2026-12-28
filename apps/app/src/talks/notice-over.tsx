import { useTalksHeld } from "./held";

/** What Tend says about a press, over the sheet that covers where it is said. */
export function NoticeOver() {
  const { notice } = useTalksHeld();
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-[4] px-3">
      {notice()}
    </div>
  );
}
