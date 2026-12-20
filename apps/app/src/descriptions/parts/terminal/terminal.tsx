import { Terminal } from "../../../../../../packages/kit/src/parts/terminal/terminal";
import { cx, Icon } from "../../../kit/icons";
import { TERMINAL_FOCUS_RING } from "../../../kit/primitives";
import { useBoardScrollX } from "../../../kit/shows-more";
import { drawn } from "../drawing";

const NOTHING_PRINTED = "Nothing printed yet.";

export const DrawnTerminal = drawn(Terminal, ({ props }) => (
  <figure className="m-0 flex min-w-0 flex-col overflow-hidden rounded-card border border-line bg-card">
    <figcaption className="flex items-center gap-2 px-3 pb-2 pt-2.5 text-ui font-semibold text-ink">
      <span className="text-muted">
        <Icon name="terminal" size={14} />
      </span>
      {props.name}
    </figcaption>
    <pre
      {...useBoardScrollX<HTMLPreElement>()}
      aria-label={`${props.name}, its output`}
      tabIndex={0}
      className={cx(
        "mx-1.5 mb-1.5 mt-0 min-h-10 overflow-auto rounded-press bg-terminal px-3 py-2.5 font-mono text-meta leading-relaxed text-terminal-ink",
        TERMINAL_FOCUS_RING,
      )}
    >
      {props.lines.length > 0 ? (
        props.lines.join("\n")
      ) : (
        <span className="text-terminal-muted">{NOTHING_PRINTED}</span>
      )}
    </pre>
  </figure>
));
