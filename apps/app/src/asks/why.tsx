import {
  hasActing,
  projectCardIn,
  type ProjectLine,
} from "../../../../packages/protocol/src/index";
import type { AskView } from "../../../../packages/view/src/index";
import { Fold } from "../kit/fold";
import { cx } from "../kit/icons";
import { FOCUS_RING } from "../kit/primitives";
import { useShowsMore } from "../kit/shows-more";
import { DrawnLive } from "../transcript/markdown";
import { INLINE_CODE } from "../transcript/markdown-inline";

const LINES = "overflow-y-auto overscroll-contain";

function CommandLines({
  lines,
  className,
  label,
}: {
  readonly lines: readonly ProjectLine[];
  readonly className: string;
  readonly label: string;
}) {
  const { ref } = useShowsMore<HTMLDivElement>();
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      tabIndex={0}
      className={cx("peer", LINES, className, FOCUS_RING)}
    >
      {lines.map(({ says, code }, at) => (
        <span key={at} className="block not-first:mt-1.5">
          {says}
          {code === null ? null : (
            <>
              {" "}
              <code className={cx(INLINE_CODE, "wrap-anywhere text-ink")}>
                {code}
              </code>
            </>
          )}
        </span>
      ))}
    </div>
  );
}

/** What a project's own settings do. It comes from the project's files, so nothing in it is a link, and the answers below it stay in sight. */
function ProjectCommands({ text }: { readonly text: string }) {
  const card = projectCardIn(text);
  const { lines, folds } = card;
  const acts = hasActing(card);
  return (
    <div className="contents whitespace-normal">
      <CommandLines
        lines={lines}
        label="What acts by itself"
        className={acts ? "max-h-[34dvh] min-h-16" : "shrink-0"}
      />
      <p className="m-0 mt-1 hidden shrink-0 text-meta touch:-my-1.5 font-semibold text-ink peer-data-[more-lines]:block">
        {`${lines.length} lines in all, scroll to read them`}
      </p>
      {folds.map((fold, at) => (
        <Fold
          key={fold.says}
          voice="meta"
          summary={fold.says}
          className="mt-1.5 min-w-0 shrink-0"
          marks={{ "data-project-fold": "" }}
          opens={!acts && at === 0}
        >
          <CommandLines
            lines={fold.lines}
            label={fold.says}
            className={cx(
              "mt-1.5",
              acts
                ? "max-h-[18dvh] touch:max-h-[14dvh]"
                : "max-h-[34dvh] touch:max-h-[20dvh]",
            )}
          />
        </Fold>
      ))}
    </div>
  );
}

/** Why something is asked, below its title. */
export function AskWhy({
  why,
  drawn,
  className,
}: {
  readonly why: string;
  readonly drawn: AskView["wordsDrawn"];
  readonly className: string;
}) {
  return drawn === "commands" ? (
    <div data-ask-why="" className={className}>
      <ProjectCommands text={why} />
    </div>
  ) : (
    <p data-ask-why="" className={cx("m-0", className)}>
      <DrawnLive text={why} drawn={drawn} />
    </p>
  );
}
