import { cx, Icon } from "./icons";

export function LastHeard({
  words,
  className,
}: {
  readonly words: string | null;
  readonly className: string;
}) {
  if (words === null) return null;
  return (
    <span
      data-heard=""
      className={cx(
        "inline-flex flex-none items-center gap-[3px] whitespace-nowrap text-meta text-muted",
        className,
      )}
    >
      <span aria-hidden="true" className="flex text-faint">
        <Icon name="clock" size={12} />
      </span>
      {words}
    </span>
  );
}
