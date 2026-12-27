import { Component, type RefObject } from "react";

import { useRedrawnByWords } from "./live-words";
import { useScroll, type Scroll } from "./scroll";

type Props = {
  readonly scroll: Scroll;
  readonly log: RefObject<HTMLElement | null>;
};

// WebKit can lower a scroll position while it lays out a redraw, though the end
// has not moved. After the redraw that looks the same as a reader scrolling up,
// so the position is read before it and put back.
class PutBack extends Component<Props> {
  override getSnapshotBeforeUpdate(): number | null {
    const log = this.props.log.current;
    return log === null ? null : this.props.scroll.position(log);
  }

  override componentDidUpdate(
    _props: Props,
    _state: unknown,
    stood: number | null,
  ): void {
    const { log, scroll } = this.props;
    if (log.current === null || stood === null) return;
    if (scroll.position(log.current) < stood) scroll.move(log.current, stood);
  }

  override render(): null {
    return null;
  }
}

export function Steady({ log }: Pick<Props, "log">) {
  const scroll = useScroll();
  useRedrawnByWords();
  return <PutBack scroll={scroll} log={log} />;
}
