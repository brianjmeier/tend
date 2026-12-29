import { useTalksHeld } from "./held";

export function NoticeOver() {
  const { notice } = useTalksHeld();
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-[4] px-3">
      {notice()}
    </div>
  );
}
