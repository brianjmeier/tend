import type { ReactNode } from "react";

import { Sheet } from "../../../../../../packages/kit/src/parts/sheet/sheet";
import { Nothing, drawn, type PropsOf } from "../drawing";
import type { Acting } from "../../../kit/press-button";
import { Cover } from "../../place";
import { ClosePress } from "../overlay/overlay";

export function Sheeted({
  name,
  close,
  held,
}: Pick<PropsOf<typeof Sheet>, "name"> & {
  readonly close: Acting;
  readonly held: ReactNode;
}) {
  return (
    <Cover
      name={name}
      role="dialog"
      into="[role=dialog]"
      surface="m-auto w-full max-w-[800px] touch:pb-[var(--safe-area-inset-bottom)]"
      onClose={close.act}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 pb-0 pl-5 pr-3 pt-3 touch:flex-nowrap touch:pl-4 touch:pr-2 touch:pt-0 touch:shrink-0">
        <h2 className="m-0 min-w-0 text-balance text-meta font-normal text-muted [overflow-wrap:anywhere] touch:text-pane-title touch:font-semibold touch:text-ink">
          {name}
        </h2>
        <ClosePress close={close} />
      </div>
      <div className="flex min-w-0 flex-col items-start gap-3 px-5 pb-5 pt-3 touch:min-h-0 touch:overflow-y-auto touch:overscroll-contain touch:px-4 [&_:is(h1,h2,h3,h4)]:text-balance">
        {held}
      </div>
    </Cover>
  );
}

export const DrawnSheet = drawn(Sheet, ({ props, held, press }) => (
  <Sheeted
    name={props.name}
    close={press("closes")}
    held={held(props.children) ?? <Nothing />}
  />
));
