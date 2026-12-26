import { linksByName } from "../../../../packages/protocol/src/index";
import type { QuestionBranch } from "../../../../packages/view/src/asks";
import { ModalLayer, ModalPanel } from "../kit/modal-layer";
import { labelledPress } from "../kit/primitives";
import { useCover } from "../kit/use-overlay-focus";
import { cx } from "../kit/icons";

function Alternatives({
  node,
  depth,
}: {
  readonly node: QuestionBranch;
  readonly depth: number;
}) {
  const { question, at, children } = node;
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col gap-2",
        depth > 0 && "border-l border-line-strong pl-2",
        depth > 0 && depth < 4 && "ml-2",
      )}
    >
      <span className="text-meta text-muted">
        {[
          String(at + 1),
          question.author,
          question.topic && linksByName(question.topic),
        ]
          .filter(Boolean)
          .join(" · ")}
      </span>
      <p className="m-0 text-ui font-semibold text-ink">
        {linksByName(question.words)}
      </p>
      {question.options.map((option) => (
        <div key={option.key} className="flex flex-col gap-1.5">
          <div className="text-ui">
            <span className="font-medium text-ink">{option.label}</span>
            {option.consequence && (
              <p className="m-0 text-muted">
                {linksByName(option.consequence)}
              </p>
            )}
          </div>
          {children
            .filter((child) => child.question.when?.option === option.label)
            .map((child) => (
              <Alternatives
                key={child.question.key}
                node={child}
                depth={depth + 1}
              />
            ))}
        </div>
      ))}
    </div>
  );
}

export function BranchPreview({
  path,
  close,
}: {
  readonly path: readonly QuestionBranch[];
  readonly close: () => void;
}) {
  const cover = useCover("button", close);
  return (
    <ModalLayer
      over="window"
      dismiss={close}
      {...cover}
      onKeyDown={(event) => {
        event.stopPropagation();
        cover.onKeyDown(event);
      }}
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
    >
      <ModalPanel
        role="dialog"
        aria-modal="true"
        aria-label="Branch preview"
        className="flex max-h-[85dvh] w-[min(92vw,530px)] min-w-0 flex-col rounded-card border border-line bg-surface text-ink shadow-pop touch:w-full"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <span className="text-pane-title font-semibold">Branch preview</span>
          <button
            type="button"
            className={labelledPress("quiet")}
            onClick={close}
          >
            Done
          </button>
        </div>
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 wrap-anywhere">
          <div className="flex flex-col gap-2 rounded-press bg-paper p-3 text-ui">
            {path.slice(0, -1).map(({ question, answer, at }, i) => (
              <div key={question.key}>
                <span>
                  {at + 1} · {linksByName(question.topic ?? question.words)}{" "}
                  →{" "}
                </span>
                <strong>{path[i + 1]!.question.when!.option}</strong>
                {answer !== null && (
                  <p className="m-0 text-meta text-muted">
                    You selected “{answer}”
                  </p>
                )}
              </div>
            ))}
            <span className="text-meta text-muted">
              Read only · Your answers stay as they are.
            </span>
          </div>
          <Alternatives node={path[path.length - 1]!} depth={0} />
        </div>
      </ModalPanel>
    </ModalLayer>
  );
}
