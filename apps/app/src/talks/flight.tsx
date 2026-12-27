import { Component, createRef, type ReactNode } from "react";

import { millisecondsOf } from "../browser-window";
import type { Box, Scroll } from "../transcript/scroll";

const FACES = "[data-talks] [data-talk], [data-faces] [data-face]";

type Stood = { readonly face: HTMLElement; readonly box: Box };

type Standing = ReadonlyMap<string, Stood>;

type Props = {
  readonly at: string;
  readonly scroll: Scroll;
  readonly still: () => boolean;
  readonly writing: boolean;
  readonly children: ReactNode;
};

const standingIn = (app: HTMLElement, scroll: Scroll): Standing => {
  const page = app.ownerDocument.documentElement;
  return new Map(
    [...app.querySelectorAll<HTMLElement>(FACES)].flatMap((one) => {
      const face = one.querySelector<HTMLElement>("[data-sprite]");
      const id = one.dataset.talk ?? one.dataset.face;
      return face === null || id === undefined
        ? []
        : [[id, { face, box: scroll.box(face, page) }] as const];
    }),
  );
};

const seenOn = (page: Box, one: Box): boolean =>
  one.width > 0 &&
  one.x < page.width &&
  one.x + one.width > 0 &&
  one.y < page.height &&
  one.y + one.height > 0;

const poseAt = (at: Box, own: Box): string =>
  `translate(${at.x}px, ${at.y}px) scale(${at.height / own.height})`;

const flies = (id: string, { face, box }: Stood, from: Box): void => {
  const copy = face.cloneNode(true) as HTMLElement;
  copy.dataset.flies = id;
  copy.setAttribute("aria-hidden", "true");
  copy.classList.add("flies");
  face.ownerDocument.body.append(copy);
  const { visibility } = face.style;
  face.style.visibility = "hidden";
  const landed = (): void => {
    copy.remove();
    face.style.visibility = visibility;
  };
  const motion = getComputedStyle(face.ownerDocument.documentElement);
  copy
    .animate(
      [{ transform: poseAt(from, box) }, { transform: poseAt(box, box) }],
      {
        duration: millisecondsOf(motion.getPropertyValue("--duration-sheet")),
        easing: motion.getPropertyValue("--ease-drawer") || "linear",
        fill: "forwards",
      },
    )
    .finished.then(landed, landed);
};

/** The faces on the list are the faces over a page: going from one to the other, each flies between its two places. A page dragged off by hand has moved already, and a page opened to write in slides in under a rising keyboard that hides where the faces would land. */
export class Flights extends Component<Props> {
  private readonly within = createRef<HTMLDivElement>();

  private app(): HTMLElement | null {
    return this.within.current?.closest<HTMLElement>("[data-app]") ?? null;
  }

  override getSnapshotBeforeUpdate(was: Props): Standing | null {
    const app = this.app();
    return was.at === this.props.at ||
      app === null ||
      this.props.still() ||
      this.props.writing ||
      app.querySelector("[data-dragged-off]") !== null
      ? null
      : standingIn(app, this.props.scroll);
  }

  override componentDidUpdate(
    _was: Props,
    _state: unknown,
    from: Standing | null,
  ): void {
    const app = this.app();
    if (from === null || app === null || typeof app.animate !== "function")
      return;
    const { scroll } = this.props;
    const page = scroll.box(app, app.ownerDocument.documentElement);
    for (const [id, to] of standingIn(app, scroll)) {
      const stood = from.get(id)?.box;
      if (stood !== undefined && seenOn(page, stood) && seenOn(page, to.box))
        flies(id, to, stood);
    }
  }

  override render(): ReactNode {
    return (
      <div ref={this.within} className="contents">
        {this.props.children}
      </div>
    );
  }
}
