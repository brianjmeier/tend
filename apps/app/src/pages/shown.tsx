import type { ReactNode } from "react";

import type { PageBody } from "../../../../packages/protocol/src/index";
import type { Drawing } from "../../../../packages/view/src/index";
import { Loader } from "../kit/loader";
import { Press } from "../kit/primitives";
import { usePageWords } from "./context";

export type PageDrawing = Extract<Drawing, { readonly kind: "page" }>;

export type PageBar = (end: ReactNode, under: ReactNode) => ReactNode;

function RefusedLine({
  why,
  retry,
}: {
  readonly why: string;
  readonly retry: () => void;
}) {
  return (
    <div
      data-page-refused=""
      className="mb-2 flex flex-none flex-wrap items-center gap-2"
    >
      <span role="alert" className="min-w-0 text-meta text-red">
        {why}
      </span>
      <Press kind="quiet" icon="retry" onClick={retry}>
        Try again
      </Press>
    </div>
  );
}

export function PageFetched({
  drawing,
  bar,
  children,
}: {
  readonly drawing: PageDrawing;
  readonly bar: PageBar;
  readonly children: (body: PageBody, above: ReactNode) => ReactNode;
}) {
  const { shown, retry } = usePageWords(
    drawing.tendy,
    drawing.page,
    drawing.revision,
  );
  if (shown.kind === "shown")
    return children(
      shown.body,
      shown.refused === null ? null : (
        <RefusedLine why={shown.refused} retry={retry} />
      ),
    );
  if (shown.kind === "notCrossed")
    return (
      <div data-page-not-crossed={drawing.page}>
        {bar(null, <p className="m-0 text-ui text-muted">{shown.said}</p>)}
      </div>
    );
  return (
    <div
      data-page-fetching={drawing.page}
      className="flex min-h-0 flex-1 flex-col"
    >
      {bar(
        null,
        shown.kind === "refused" ? (
          <RefusedLine why={shown.why} retry={retry} />
        ) : (
          <div
            role="status"
            className="flex items-center gap-2 text-ui text-muted"
          >
            <Loader />
            Loading the page {drawing.page}
          </div>
        ),
      )}
    </div>
  );
}
