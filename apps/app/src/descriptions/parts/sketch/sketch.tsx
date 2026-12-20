import { Comment } from "../../../../../../packages/kit/src/parts/comment/comment";
import { Sketch } from "../../../../../../packages/kit/src/parts/sketch/sketch";
import { cx, Icon } from "../../../kit/icons";
import { PIN, PinNumber } from "../comment/comment";
import { drawn } from "../drawing";

export const DrawnSketch = drawn(Sketch, ({ props, kept }) => {
  const comments = kept(props.children, Comment);
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2.5 rounded-card border border-line bg-card pb-2.5">
      <figcaption className="flex items-center gap-2 px-3 pt-2.5 text-ui font-semibold text-ink">
        <span className="text-muted">
          <Icon name="pencil" size={14} />
        </span>
        {props.name}
      </figcaption>
      <div
        role="img"
        aria-label={props.name}
        className="relative mx-2.5 aspect-video rounded-press bg-paper-deep"
      >
        <p
          aria-hidden="true"
          className="absolute bottom-2 left-3 m-0 text-meta text-muted"
        >
          The drawing is not shown here yet.
        </p>
        {comments.map((comment, at) => {
          const { x, y } = comment.props;
          return (
            <span
              key={at}
              data-pin=""
              aria-hidden="true"
              className={cx(
                PIN,
                "absolute -translate-x-1/2 -translate-y-1/2 ring-2 ring-paper",
              )}
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              {at + 1}
            </span>
          );
        })}
      </div>
      {comments.map((comment, at) => (
        <div key={at} className="mx-2.5 min-w-0">
          <PinNumber.Provider value={at + 1}>
            {comment.drawn}
          </PinNumber.Provider>
        </div>
      ))}
    </figure>
  );
});
