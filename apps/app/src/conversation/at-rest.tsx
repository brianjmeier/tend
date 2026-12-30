import type { TendyId } from "../../../../packages/protocol/src/index";
import type { Acts, Rest } from "../../../../packages/view/src/index";
import { Icon } from "../kit/icons";
import { PressButton } from "../kit/press-button";

const HOUR_MS = 3_600_000;

const capital = (words: string): string =>
  words.charAt(0).toUpperCase() + words.slice(1);

export function AtRest({
  tendy,
  rest,
  archives,
  act,
}: {
  readonly tendy: TendyId;
  readonly rest: Rest;
  readonly archives: boolean;
  readonly act: Acts;
}) {
  if (rest.kind === "nothing" && rest.quietFor < HOUR_MS) return null;
  return (
    <div
      data-at-rest={rest.kind}
      className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-meta text-muted"
    >
      <span className="flex min-w-0 items-center gap-[6px]">
        <span className="flex flex-none text-faint">
          <Icon name={rest.kind === "reason" ? "clock" : "leaf"} size={14} />
        </span>
        <span className="min-w-0 wrap-anywhere">
          {rest.kind === "reason"
            ? capital(rest.words)
            : `${capital(rest.words)}, with nothing to wait for`}
        </span>
      </span>
      {rest.kind === "nothing" && archives ? (
        <PressButton
          look="plain"
          glyph="archive"
          word="Archive"
          onPress={() => void act({ kind: "archive", tendy })}
        />
      ) : null}
    </div>
  );
}
